const STOCK_SHEET_ID = 'stockListSpreadsheetId';
const STOCK_RECEIPT_ID = 'stockListReceiptSheetId';
const STOCK_TOKEN_HASH = 'stockListTokenHash';
const RECEIPT_TAB = '_stock_list_sync_receipts';
const RECEIPT_FORMAT = 'Stock list sync receipts v1';
const PURCHASE_TAB = 'Purchase History';
const PURCHASE_METADATA_KEY = 'stockListPurchaseHistory';
const PURCHASE_FORMAT = '1';
const PURCHASE_COLUMNS = ['Purchase ID', 'Purchased at (UTC)', 'Category', 'Item', 'Unit',
  'Quantity', 'Total paid', 'Place', 'Category tab ID', 'Item row', 'Link status'];
const PURCHASE_DATE_COLUMN = 1;
const PURCHASE_CATEGORY_COLUMN = 2;
const PURCHASE_UNIT_COLUMN = 4;
const PURCHASE_QUANTITY_COLUMN = 5;
const PURCHASE_TAB_ID_COLUMN = 8;
const PURCHASE_ITEM_ROW_COLUMN = 9;
const PURCHASE_STATUS_COLUMN = 10;
const PURCHASE_ACTIVE = 'Active';
const PURCHASE_ARCHIVED = 'Archived';
const RESTOCK_TAB = '_stock_list_restock_plan';
const RESTOCK_METADATA_KEY = 'stockListRestockPlan';
const RESTOCK_FORMAT = '1';
const RESTOCK_COLUMNS = ['Record type', 'Group ID', 'Group name', 'Category tab ID', 'Item row', 'Item name', 'Restock priority'];
const RESTOCK_PRIORITIES = ['emergency', 'normal', 'notRequired'];
const RESTOCK_GROUP_ID_PATTERN = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{16,100}$/;
const REVISION_PATTERN = /^[a-f0-9]{64}$/;
const DEPLOYMENT_URL_PATTERN = /^https:\/\/script\.google\.com\/(?:a\/macros\/[A-Za-z0-9.-]+|macros)\/s\/([A-Za-z0-9_-]{20,300})\/exec$/;
const FIRST_CATEGORY_ROW = 10;
const CATEGORY_COUNT = 10;
const FIRST_ITEM_ROW = 7;
const TEMPLATE_ITEM_COUNT = 12;
const ITEM_COUNT = 100;
const ITEM_COUNT_METADATA_KEY = 'stockListItemCount';
const MAX_BATCH_OPERATIONS = 120;
const GRID_FIELDS = 'sheets(properties(sheetId),data(rowData(values(userEnteredValue,effectiveValue))))';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Kitchen Inventory')
    .addItem('Manage connection', 'showStockConnectionManager').addToUi();
}

function showStockConnectionManager() {
  stockOwnerSpreadsheet_();
  const dialog = HtmlService.createHtmlOutputFromFile('Connection').setWidth(480).setHeight(350);
  SpreadsheetApp.getUi().showModalDialog(dialog, 'Kitchen Inventory connection');
}

function saveStockConnection(deploymentUrl, token) {
  const spreadsheetId = stockOwnerSpreadsheet_().getId();
  const url = typeof deploymentUrl === 'string' && DEPLOYMENT_URL_PATTERN.exec(deploymentUrl.trim());
  if (!url || typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
    throw new Error('Enter the deployed Google Apps Script web app URL ending in /exec.');
  }

  return stockLock_(() => {
    const properties = PropertiesService.getScriptProperties();
    validateBoundSpreadsheet_(properties, spreadsheetId);
    const layout = readStockLayout_(spreadsheetId);
    const receipts = layout.sheets.get(RECEIPT_TAB);
    const receiptId = receipts?.sheetId ?? nextStockSheetId_(layout);
    if (receipts) {
      readReceiptMarker_(readStockGrids_(spreadsheetId, [sheetRange_(RECEIPT_TAB, 'A1:B1')]), receiptId);
    } else {
      Sheets.Spreadsheets.batchUpdate({ requests: [
        { addSheet: { properties: {
          sheetId: receiptId,
          title: RECEIPT_TAB,
          hidden: true,
          gridProperties: { rowCount: 100, columnCount: 3 },
        } } },
        writeStockRow_(receiptId, 1, 0, [RECEIPT_FORMAT]),
        writeStockRow_(receiptId, 2, 0, ['Request ID', 'Request fingerprint', 'Result revision']),
        { addProtectedRange: { protectedRange: {
          range: { sheetId: receiptId },
          description: 'Kitchen Inventory sync receipts',
          warningOnly: false,
          editors: { users: [Session.getEffectiveUser().getEmail()] },
        } } },
      ] }, spreadsheetId);
    }

    properties.setProperties({
      [STOCK_SHEET_ID]: spreadsheetId,
      [STOCK_RECEIPT_ID]: String(receiptId),
      [STOCK_TOKEN_HASH]: stockHash_(token),
    });
    return `https://script.google.com/macros/s/${url[1]}/exec`;
  });
}

function revokeStockConnection() {
  const spreadsheetId = stockOwnerSpreadsheet_().getId();
  stockLock_(() => {
    const properties = PropertiesService.getScriptProperties();
    validateBoundSpreadsheet_(properties, spreadsheetId);
    properties.deleteProperty(STOCK_TOKEN_HASH);
  });
}

function stockOwnerSpreadsheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const owner = spreadsheet && spreadsheet.getOwner();
  const caller = Session.getActiveUser().getEmail().toLowerCase();
  if (!owner || !caller || owner.getEmail().toLowerCase() !== caller) {
    throw new Error('Open the spreadsheet as its owner to manage the connection.');
  }
  return spreadsheet;
}

function validateBoundSpreadsheet_(properties, spreadsheetId) {
  const configuredId = properties.getProperty(STOCK_SHEET_ID);
  if (configuredId && configuredId !== spreadsheetId) {
    throw new Error('This script is already bound to another spreadsheet.');
  }
}

function doGet() {
  return stockJson_({ ok: false, code: 'invalid_request', message: 'Send a POST from the Kitchen Inventory app.' });
}

function doPost(event) {
  try {
    const content = event?.postData?.contents;
    if (typeof content !== 'string' || !content || content.length > 200000) {
      stockFail_('invalid_request', 'Send a valid Kitchen Inventory request.');
    }
    let request;
    try {
      request = JSON.parse(content);
    } catch (_) {
      stockFail_('invalid_request', 'The request body must be JSON.');
    }
    if (!stockObject_(request) || typeof request.token !== 'string' || !TOKEN_PATTERN.test(request.token)) {
      stockFail_('unauthorized', 'The connection link is invalid or has been revoked.');
    }

    const digest = stockHash_(request.token);
    authenticateStock_(digest);
    const response = stockLock_(() => {
      const connection = authenticateStock_(digest);
      if (request.action === 'read') return readStockResponse_(connection);
      if (request.action === 'commit') return commitStock_(connection, request);
      stockFail_('invalid_request', 'The Kitchen Inventory action is unknown.');
    });
    return stockJson_(response);
  } catch (error) {
    if (error instanceof StockError) {
      return stockJson_({ ok: false, code: error.code, message: error.message });
    }
    return stockJson_({ ok: false, code: 'unavailable', message: 'Could not reach the stock spreadsheet. Try again.' });
  }
}

class StockError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function stockFail_(code, message) {
  throw new StockError(code, message);
}

function stockJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function stockHash_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)
    .map(byte => ((byte + 256) % 256).toString(16).padStart(2, '0')).join('');
}

function stockLock_(operation) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) stockFail_('unavailable', 'Another sync is running. Try again.');
  try {
    return operation();
  } finally {
    lock.releaseLock();
  }
}

function authenticateStock_(digest) {
  const properties = PropertiesService.getScriptProperties().getProperties();
  const expected = properties[STOCK_TOKEN_HASH];
  let difference = 0;
  if (expected?.length === digest.length) {
    for (let index = 0; index < digest.length; index++) {
      difference |= expected.charCodeAt(index) ^ digest.charCodeAt(index);
    }
    if (!difference && properties[STOCK_SHEET_ID] && properties[STOCK_RECEIPT_ID]) {
      return { spreadsheetId: properties[STOCK_SHEET_ID], receiptId: Number(properties[STOCK_RECEIPT_ID]) };
    }
  }
  stockFail_('unauthorized', 'The connection link is invalid or has been revoked.');
}

function stockObject_(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function readStockLayout_(spreadsheetId) {
  const metadata = Sheets.Spreadsheets.get(spreadsheetId, {
    fields: 'properties(title),sheets(properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount)),' +
      'developerMetadata(metadataKey,metadataValue))',
  });
  const entries = metadata.sheets || [];
  const sheets = new Map(entries.map(sheet => [sheet.properties.title, sheet.properties]));
  const expandedSheetIds = new Set(entries.filter(sheet => (sheet.developerMetadata || []).some(entry =>
    entry.metadataKey === ITEM_COUNT_METADATA_KEY && entry.metadataValue === String(ITEM_COUNT)))
    .map(sheet => sheet.properties.sheetId));
  const purchaseSheets = entries.filter(sheet => (sheet.developerMetadata || []).some(entry =>
    entry.metadataKey === PURCHASE_METADATA_KEY && entry.metadataValue === PURCHASE_FORMAT));
  if (purchaseSheets.length > 1) {
    stockFail_('unavailable', 'The spreadsheet has more than one managed purchase history tab.');
  }
  const restockSheets = entries.filter(sheet => (sheet.developerMetadata || []).some(entry =>
    entry.metadataKey === RESTOCK_METADATA_KEY && entry.metadataValue === RESTOCK_FORMAT));
  if (restockSheets.length > 1) {
    stockFail_('unavailable', 'The spreadsheet has more than one managed restock plan tab.');
  }
  const dashboard = sheets.get('Dashboard');
  if (!stockGridFits_(dashboard, 56, 8)) {
    stockFail_('unavailable', 'The Dashboard tab is missing or does not match the kitchen spreadsheet layout.');
  }
  return {
    title: metadata.properties?.title || 'Kitchen Inventory',
    sheets,
    expandedSheetIds,
    dashboardId: dashboard.sheetId,
    purchaseSheet: purchaseSheets[0]?.properties,
    restockSheet: restockSheets[0]?.properties,
    titleKeys: new Set(Array.from(sheets.keys(), name => name.toLowerCase())),
    sheetIds: new Set(Array.from(sheets.values(), sheet => sheet.sheetId)),
  };
}

function stockGridFits_(sheet, rowCount, columnCount) {
  return sheet?.sheetType === 'GRID' && sheet.gridProperties?.rowCount >= rowCount &&
    sheet.gridProperties?.columnCount >= columnCount;
}

function sheetRange_(name, range) {
  return `'${name.replace(/'/g, "''")}'!${range}`;
}

function readStockGrids_(spreadsheetId, ranges) {
  const data = Sheets.Spreadsheets.get(spreadsheetId, { ranges, fields: GRID_FIELDS });
  return new Map((data.sheets || []).map(sheet => [sheet.properties.sheetId, sheet.data?.[0]?.rowData || []]));
}

function stockCell_(grid, row, column) {
  return grid?.[row]?.values?.[column];
}

function stockScalar_(value) {
  return value?.stringValue ?? value?.numberValue ?? value?.boolValue ?? null;
}

function effectiveStockRow_(grid, row, columns) {
  return Array.from({ length: columns }, (_, column) => stockScalar_(stockCell_(grid, row, column)?.effectiveValue));
}

function enteredStockCell_(grid, row, column) {
  const value = stockCell_(grid, row, column)?.userEnteredValue;
  return value?.formulaValue === undefined ? stockScalar_(value) : ['formula', value.formulaValue];
}

function readReceiptMarker_(grids, receiptId) {
  const header = effectiveStockRow_(grids.get(receiptId), 0, 2);
  const [format, marker] = header;
  if (format !== RECEIPT_FORMAT || (marker !== null &&
      (typeof marker !== 'string' || !REQUEST_ID_PATTERN.test(marker)))) {
    stockFail_('unavailable', 'The sync receipts tab is missing or invalid.');
  }
  return marker;
}

function stockLabel_(value) {
  return String(value ?? '').trim();
}

function reservedStockCategory_(name) {
  const lower = name.toLowerCase();
  return lower.startsWith('total') || ['dashboard', 'category template', 'template', RECEIPT_TAB, RESTOCK_TAB].includes(lower);
}

function readStockState_(connection) {
  const { spreadsheetId, receiptId } = connection;
  const layout = readStockLayout_(spreadsheetId);
  if (layout.sheets.get(RECEIPT_TAB)?.sheetId !== receiptId) {
    stockFail_('unavailable', 'The sync receipts tab is missing or invalid.');
  }
  const grids = readStockGrids_(spreadsheetId, ["'Dashboard'!A10:H56", sheetRange_(RECEIPT_TAB, 'A1:B1')]);
  const dashboard = grids.get(layout.dashboardId);
  const marker = readReceiptMarker_(grids, receiptId);
  const categories = Array.from({ length: CATEGORY_COUNT }, (_, row) => effectiveStockRow_(dashboard, row, 8));
  const dashboardNames = categories.map(row => stockLabel_(row[0]));
  const dashboardEditable = dashboardNames.map((_, row) => enteredStockCell_(dashboard, row, 0));
  const categoryStates = new Map();
  for (const name of dashboardNames) {
    if (!name || name.toLowerCase().startsWith('total')) continue;
    const sheet = layout.sheets.get(name);
    const itemCount = layout.expandedSheetIds.has(sheet?.sheetId) ? ITEM_COUNT : TEMPLATE_ITEM_COUNT;
    if (reservedStockCategory_(name) || categoryStates.has(name) || !stockGridFits_(sheet, FIRST_ITEM_ROW + itemCount, 9) ||
        sheet.sheetId === layout.purchaseSheet?.sheetId || sheet.sheetId === layout.restockSheet?.sheetId) {
      stockFail_('unavailable', 'A Dashboard category is missing a matching inventory tab or has an invalid layout.');
    }
    categoryStates.set(name, { sheetId: sheet.sheetId, itemCount });
  }

  const ranges = Array.from(categoryStates, ([name, category]) =>
    sheetRange_(name, `A${FIRST_ITEM_ROW}:I${FIRST_ITEM_ROW + category.itemCount - 1}`));
  if (ranges.length) {
    const items = readStockGrids_(spreadsheetId, ranges);
    for (const category of categoryStates.values()) {
      const grid = items.get(category.sheetId);
      category.rows = Array.from({ length: category.itemCount }, (_, row) => effectiveStockRow_(grid, row, 9));
      category.editable = category.rows.map((_, row) =>
        Array.from({ length: 5 }, (_, column) => enteredStockCell_(grid, row, column)));
    }
  }

  return { layout, dashboardNames, dashboardEditable, categoryStates, marker,
    history: readPurchaseHistory_(spreadsheetId, layout),
    restockPlan: readRestockPlan_(spreadsheetId, layout),
    kpis: effectiveStockRow_(dashboard, 20 - FIRST_CATEGORY_ROW, 5).slice(1),
    categories,
    lowStock: Array.from({ length: 12 }, (_, row) => effectiveStockRow_(dashboard, 45 - FIRST_CATEGORY_ROW + row, 8)),
  };
}

function readPurchaseHistory_(spreadsheetId, layout) {
  const sheet = layout.purchaseSheet;
  if (!sheet) return { sheetId: null, rowCount: 0, rows: [] };
  if (!stockGridFits_(sheet, 1, PURCHASE_COLUMNS.length)) {
    stockFail_('unavailable', 'The Purchase History tab has an invalid layout.');
  }

  const rowCount = sheet.gridProperties.rowCount;
  const range = sheetRange_(sheet.title, `A1:K${rowCount}`);
  const grid = readStockGrids_(spreadsheetId, [range]).get(sheet.sheetId) || [];
  if (PURCHASE_COLUMNS.some((label, index) => enteredStockCell_(grid, 0, index) !== label)) {
    stockFail_('unavailable', 'The Purchase History tab has an invalid header.');
  }

  const rows = grid.slice(1).map((_, index) =>
    PURCHASE_COLUMNS.map((__, column) => enteredStockCell_(grid, index + 1, column)));
  trimBlankPurchaseRows_(rows);
  return { sheetId: sheet.sheetId, rowCount, rows };
}

function trimBlankPurchaseRows_(rows) {
  while (rows.length && rows[rows.length - 1].every(value => value === null)) rows.pop();
}

function stockPurchases_(state) {
  const categoriesById = new Map(Array.from(state.categoryStates, ([name, category]) => [
    category.sheetId, { name, rows: category.rows },
  ]));
  const purchases = [];
  const foundIds = new Set();
  for (const row of state.history.rows) {
    const [id, date, category, name, unit, quantity, price, place, sheetId, itemRow, status] = row;
    if (typeof id !== 'string' || !REQUEST_ID_PATTERN.test(id) || foundIds.has(id) ||
        typeof category !== 'string' || typeof name !== 'string' || typeof unit !== 'string' ||
        typeof place !== 'string' || !Number.isFinite(quantity) || quantity <= 0 ||
        !Number.isFinite(price) || price < 0 || !Number.isInteger(sheetId) || !stockItemRow_(itemRow) ||
        (status !== PURCHASE_ACTIVE && status !== PURCHASE_ARCHIVED)) continue;
    const purchasedAt = normalizedPurchaseDate_(date);
    if (!purchasedAt) continue;
    const target = categoriesById.get(sheetId);
    const linked = stockPurchaseLinked_(itemRow, status, target);
    foundIds.add(id);
    purchases.push({ id, category: linked ? target.name : category, rowIndex: linked ? itemRow : 0,
      name, unit, purchasedAt, quantity, price, place });
  }
  return purchases;
}

function stockRevision_(state, marker) {
  const categories = state.dashboardNames.map(name => {
    const category = state.categoryStates.get(name);
    return category ? [name, category.sheetId, category.editable] : null;
  });
  const revision = [marker, state.layout.dashboardId, state.dashboardEditable, categories];
  if (state.history.sheetId !== null) revision.push([state.history.sheetId, state.history.rows]);
  if (state.restockPlan.sheetId !== null) revision.push([state.restockPlan.sheetId, state.restockPlan.records]);
  return stockHash_(JSON.stringify(revision));
}

function readStockResponse_(connection) {
  const state = readStockState_(connection);
  return {
    ok: true,
    title: state.layout.title,
    spreadsheetId: connection.spreadsheetId,
    revision: stockRevision_(state, state.marker),
    kpis: state.kpis,
    categories: state.categories,
    lowStock: state.lowStock,
    itemsByCategory: Object.fromEntries(Array.from(state.categoryStates, ([name, category]) => [name,
      category.rows.map((row, index) => {
        const settings = stockRestockSettings_(state, category, index + FIRST_ITEM_ROW);
        return settings ? [...row, settings.priority, settings.groupId] : row;
      }),
    ])),
    purchases: stockPurchases_(state),
    purchaseEditingSupported: true,
    purchaseUnitAndDeleteSupported: true,
    itemMoveSupported: true,
    categoryItemLimit: ITEM_COUNT,
    substituteGroups: state.restockPlan.records.flatMap(record => record?.kind === 'Group'
      ? [{ id: record.id, name: record.name }] : []),
    restockPlanningSupported: true,
  };
}

function readStockReceipt_(connection, requestId) {
  const receipts = SpreadsheetApp.openById(connection.spreadsheetId).getSheetByName(RECEIPT_TAB);
  if (!receipts || receipts.getSheetId() !== connection.receiptId) {
    stockFail_('unavailable', 'The sync receipts tab is missing or invalid.');
  }
  const receiptCount = receipts.getLastRow() - 2;
  if (receiptCount <= 0) return null;
  const found = receipts.getRange(3, 1, receiptCount, 1).createTextFinder(requestId)
    .matchEntireCell(true).matchCase(true).useRegularExpression(false).findNext();
  return found ? receipts.getRange(found.getRow(), 2, 1, 2).getValues()[0] : null;
}

function commitStock_(connection, request) {
  const { requestId, revision, operations } = request;
  if (typeof requestId !== 'string' || !REQUEST_ID_PATTERN.test(requestId) ||
      typeof revision !== 'string' || !REVISION_PATTERN.test(revision) ||
      !Array.isArray(operations) || !operations.length || operations.length > MAX_BATCH_OPERATIONS) {
    stockFail_('invalid_request', 'The update must include a request ID, a revision, and stock operations.');
  }

  const fingerprint = stockHash_(JSON.stringify([revision, operations]));
  const receipt = readStockReceipt_(connection, requestId);
  if (receipt) {
    if (receipt[0] !== fingerprint || !REVISION_PATTERN.test(receipt[1])) {
      stockFail_('invalid_request', 'This request ID has already been used for another update.');
    }
    return { ok: true, revision: receipt[1] };
  }

  const state = readStockState_(connection);
  if (stockRevision_(state, state.marker) !== revision) {
    stockFail_('conflict', 'The stock spreadsheet changed. Refresh before saving again.');
  }

  const requests = [];
  for (const operation of operations) planStockOperation_(state, operation, requests);
  const nextRevision = stockRevision_(state, requestId);
  requests.push(writeStockRow_(connection.receiptId, 1, 1, [requestId]), {
    appendCells: { sheetId: connection.receiptId, fields: 'userEnteredValue',
      rows: [{ values: [requestId, fingerprint, nextRevision].map(stockValueCell_) }] },
  });
  Sheets.Spreadsheets.batchUpdate({ requests }, connection.spreadsheetId);
  return { ok: true, revision: nextRevision };
}

function planStockOperation_(state, operation, requests) {
  if (!stockObject_(operation)) stockFail_('invalid_request', 'Each stock operation must be an object.');
  if (operation.type === 'category') {
    planStockCategory_(state, operation, requests);
    return;
  }
  if (operation.type === 'purchase') {
    planStockPurchase_(state, operation.purchase, requests);
    return;
  }
  if (operation.type === 'editPurchase') {
    planStockPurchaseEdit_(state, operation, requests);
    return;
  }
  if (operation.type === 'deletePurchase') {
    planStockPurchaseDelete_(state, operation, requests);
    return;
  }
  if (operation.type === 'moveItem') {
    planStockItemMove_(state, operation, requests);
    return;
  }
  if (operation.type === 'saveGroup' || operation.type === 'deleteGroup') {
    planRestockGroup_(state, operation, requests);
    return;
  }

  const { type, category, rowIndex } = operation;
  const target = state.categoryStates.get(category);
  if (!target || !stockItemRow_(rowIndex)) {
    stockFail_('invalid_request', `Choose an inventory category and a row from ${FIRST_ITEM_ROW} to ${FIRST_ITEM_ROW + ITEM_COUNT - 1}.`);
  }
  const row = rowIndex - FIRST_ITEM_ROW;
  if (type === 'item') ensureStockItemRow_(target, rowIndex, requests);
  const itemName = stockLabel_(target.rows[row]?.[0]);
  if ((type === 'stock' || type === 'delete' || type === 'setRestockSettings') && !itemName) {
    stockFail_('invalid_request', 'The selected inventory row is empty.');
  }
  if (type === 'stock') {
    const newStock = stockNumber_(operation.newStock);
    target.editable[row][4] = newStock;
    requests.push(writeStockRow_(target.sheetId, rowIndex, 4, [newStock]));
    return;
  }
  if (type === 'delete') {
    archiveStockPurchases_(state.history, target.sheetId, rowIndex, requests);
    clearRestockItem_(state, target.sheetId, rowIndex, requests);
    clearStockItem_(target, rowIndex, requests);
    return;
  }
  if (type === 'setRestockSettings') {
    const settings = restockItemFields_(state, operation, stockRestockSettings_(state, target, rowIndex));
    writeRestockItem_(state, target.sheetId, rowIndex, itemName, settings, requests);
    return;
  }
  if (type === 'item') {
    const values = stockItemFields_(operation);
    const settings = restockItemFields_(state, operation, stockRestockSettings_(state, target, rowIndex));
    if (!itemName) {
      archiveStockPurchases_(state.history, target.sheetId, rowIndex, requests);
    }
    writeStockItem_(target, rowIndex, values, requests);
    writeRestockItem_(state, target.sheetId, rowIndex, values[0], settings, requests);
    return;
  }
  stockFail_('invalid_request', 'The stock operation is unknown.');
}

function planStockCategory_(state, operation, requests) {
  const { layout, dashboardNames, dashboardEditable, categoryStates } = state;
  const name = stockText_(operation.categoryName, 100, 'Category name');
  const { dashboardRow } = operation;
  if (!Number.isInteger(dashboardRow) || dashboardRow < FIRST_CATEGORY_ROW ||
      dashboardRow >= FIRST_CATEGORY_ROW + CATEGORY_COUNT) {
    stockFail_('invalid_request', 'Choose a category slot in Dashboard rows 10 to 19.');
  }
  const row = dashboardRow - FIRST_CATEGORY_ROW;
  if (dashboardNames[row] || dashboardEditable[row] !== null) {
    stockFail_('invalid_request', 'Choose an empty category slot in Dashboard rows 10 to 19.');
  }
  if (/[:\\/?*\[\]]/.test(name) || reservedStockCategory_(name) || name.toLowerCase() === PURCHASE_TAB.toLowerCase() ||
      layout.titleKeys.has(name.toLowerCase())) {
    stockFail_('invalid_request', 'Choose a valid category name that is not already used by a tab.');
  }
  const template = layout.sheets.get('Category Template') || layout.sheets.get('Template');
  if (!stockGridFits_(template, FIRST_ITEM_ROW + TEMPLATE_ITEM_COUNT, 9)) {
    stockFail_('invalid_request', 'A Category Template tab with the required layout is needed to add a category.');
  }

  const sheetId = nextStockSheetId_(layout);
  layout.titleKeys.add(name.toLowerCase());
  dashboardNames[row] = name;
  dashboardEditable[row] = name;
  categoryStates.set(name, {
    sheetId,
    rows: Array.from({ length: TEMPLATE_ITEM_COUNT }, () => Array(9).fill(null)),
    editable: Array.from({ length: TEMPLATE_ITEM_COUNT }, () => Array(5).fill(null)),
  });

  requests.push(
    { duplicateSheet: { sourceSheetId: template.sheetId, newSheetId: sheetId, newSheetName: name } },
    { updateSheetProperties: { properties: { sheetId, hidden: false }, fields: 'hidden' } },
    clearStockRows_(sheetId, FIRST_ITEM_ROW, TEMPLATE_ITEM_COUNT),
    writeStockRow_(layout.dashboardId, dashboardRow, 0, [name]),
  );
}

function stockItemRow_(rowIndex) {
  return Number.isInteger(rowIndex) && rowIndex >= FIRST_ITEM_ROW && rowIndex < FIRST_ITEM_ROW + ITEM_COUNT;
}

// Expand once, in the same atomic batch as the first write beyond the template.
// Insert inside the item range so range formulas grow, then put the original
// last row back at its old index to preserve purchase and restock links.
function ensureStockItemRow_(category, rowIndex, requests) {
  if (rowIndex < FIRST_ITEM_ROW + category.rows.length) return;
  const { sheetId } = category;
  const oldLast = FIRST_ITEM_ROW + category.rows.length - 1;
  const newLast = FIRST_ITEM_ROW + ITEM_COUNT - 1;
  const formulaColumns = { sheetId, startColumnIndex: 5, endColumnIndex: 9 };
  requests.push(
    { insertDimension: {
      range: { sheetId, dimension: 'ROWS', startIndex: oldLast - 1, endIndex: newLast - 1 },
      inheritFromBefore: true,
    } },
    { moveDimension: {
      source: { sheetId, dimension: 'ROWS', startIndex: newLast - 1, endIndex: newLast },
      destinationIndex: oldLast - 1,
    } },
    { copyPaste: {
      source: { ...formulaColumns, startRowIndex: oldLast - 1, endRowIndex: oldLast },
      destination: { ...formulaColumns, startRowIndex: oldLast, endRowIndex: newLast },
      pasteType: 'PASTE_FORMULA',
    } },
    { createDeveloperMetadata: { developerMetadata: {
      metadataKey: ITEM_COUNT_METADATA_KEY, metadataValue: String(ITEM_COUNT),
      location: { sheetId }, visibility: 'DOCUMENT',
    } } },
  );
  while (category.rows.length < ITEM_COUNT) {
    category.rows.push(Array(9).fill(null));
    category.editable.push(Array(5).fill(null));
  }
}

function stockItemFields_(operation) {
  const name = stockText_(operation.name, 200, 'Item name');
  const unit = stockText_(operation.unit, 80, 'Unit');
  const max = stockNumber_(operation.maxLimit);
  const min = stockNumber_(operation.minLimit);
  const current = stockNumber_(operation.currentStock);
  if (max <= 0 || min > max) {
    stockFail_('invalid_request', 'Maximum stock must be positive and at least the minimum stock.');
  }
  return [name, unit, max, min, current];
}

function writeStockItem_(category, rowIndex, values, requests) {
  const row = rowIndex - FIRST_ITEM_ROW;
  category.editable[row] = values;
  category.rows[row].splice(0, values.length, ...values);
  requests.push(writeStockRow_(category.sheetId, rowIndex, 0, values));
}

function clearStockItem_(category, rowIndex, requests) {
  const row = rowIndex - FIRST_ITEM_ROW;
  category.editable[row] = Array(5).fill(null);
  category.rows[row].fill(null, 0, 5);
  requests.push(clearStockRows_(category.sheetId, rowIndex, 1));
}

function planStockItemMove_(state, operation, requests) {
  const { category, rowIndex, destinationCategory, destinationRowIndex } = operation;
  const source = state.categoryStates.get(category);
  const destination = state.categoryStates.get(destinationCategory);
  if (!source || !destination || source.sheetId === destination.sheetId ||
      !stockItemRow_(rowIndex) || !stockItemRow_(destinationRowIndex)) {
    stockFail_('invalid_request', 'Choose two different inventory categories with valid item rows.');
  }
  if (!stockLabel_(source.rows[rowIndex - FIRST_ITEM_ROW]?.[0])) {
    stockFail_('invalid_request', 'The source inventory row is empty.');
  }
  const row = destinationRowIndex - FIRST_ITEM_ROW;
  ensureStockItemRow_(destination, destinationRowIndex, requests);
  const occupied = value => value !== null && value !== '';
  if (destination.editable[row].some(occupied) || destination.rows[row].slice(0, 5).some(occupied)) {
    stockFail_('invalid_request', 'The destination inventory row already contains data.');
  }

  const values = stockItemFields_(operation);
  const settings = restockItemFields_(state, operation, stockRestockSettings_(state, source, rowIndex));
  archiveStockPurchases_(state.history, destination.sheetId, destinationRowIndex, requests);
  writeStockItem_(destination, destinationRowIndex, values, requests);
  clearRestockItem_(state, source.sheetId, rowIndex, requests);
  writeRestockItem_(state, destination.sheetId, destinationRowIndex, values[0], settings, requests);
  clearStockItem_(source, rowIndex, requests);
  moveStockPurchases_(state.history, source.sheetId, rowIndex, {
    category: destinationCategory, sheetId: destination.sheetId, rowIndex: destinationRowIndex,
  }, requests);
}

function readRestockPlan_(spreadsheetId, layout) {
  const sheet = layout.restockSheet;
  if (!sheet) return { sheetId: null, rowCount: 0, records: [] };
  if (!stockGridFits_(sheet, 1, RESTOCK_COLUMNS.length)) {
    stockFail_('unavailable', 'The restock plan tab has an invalid layout.');
  }
  const rowCount = sheet.gridProperties.rowCount;
  const range = sheetRange_(sheet.title, 'A1:G' + rowCount);
  const grid = readStockGrids_(spreadsheetId, [range]).get(sheet.sheetId) || [];
  if (RESTOCK_COLUMNS.some((label, index) => enteredStockCell_(grid, 0, index) !== label)) {
    stockFail_('unavailable', 'The restock plan tab has an invalid header.');
  }

  const groupIds = new Set();
  const groupNames = new Set();
  const itemKeys = new Set();
  const records = grid.slice(1).map((_, index) => {
    const cells = RESTOCK_COLUMNS.map((__, column) => enteredStockCell_(grid, index + 1, column));
    if (cells.every(value => value === null)) return null;
    const [kind, groupId, name, sheetId, rowIndex, itemName, priority] = cells;
    if (kind === 'Group' && validRestockGroupId_(groupId) && typeof name === 'string' &&
        name.trim() === name && name.length > 0 && name.length <= 80 && !/[\u0000-\u001F\u007F]/.test(name) &&
        !groupIds.has(groupId) && !groupNames.has(name.toLowerCase())) {
      groupIds.add(groupId);
      groupNames.add(name.toLowerCase());
      return { kind, id: groupId, name };
    }
    if (kind === 'Item' && (groupId === null || validRestockGroupId_(groupId)) &&
        Number.isInteger(sheetId) && sheetId >= 0 && stockItemRow_(rowIndex) &&
        typeof itemName === 'string' && itemName && RESTOCK_PRIORITIES.includes(priority)) {
      const itemKey = sheetId + ':' + rowIndex;
      if (!itemKeys.has(itemKey)) {
        itemKeys.add(itemKey);
        return { kind, groupId, sheetId, rowIndex, itemName, priority };
      }
    }
    stockFail_('unavailable', 'The restock plan tab contains an invalid entry.');
  });
  trimRestockRecords_(records);
  return { sheetId: sheet.sheetId, rowCount, records };
}

function validRestockGroupId_(value) {
  return typeof value === 'string' && RESTOCK_GROUP_ID_PATTERN.test(value);
}

function restockGroupIndex_(state, id) {
  return state.restockPlan.records.findIndex(record => record?.kind === 'Group' && record.id === id);
}

function restockItemIndex_(state, sheetId, rowIndex) {
  return state.restockPlan.records.findIndex(record => record?.kind === 'Item' &&
    record.sheetId === sheetId && record.rowIndex === rowIndex);
}

function stockRestockSettings_(state, category, rowIndex) {
  const itemName = stockLabel_(category.rows[rowIndex - FIRST_ITEM_ROW][0]);
  const record = state.restockPlan.records[restockItemIndex_(state, category.sheetId, rowIndex)];
  if (!itemName || record?.itemName !== itemName) return null;
  const groupId = restockGroupIndex_(state, record.groupId) >= 0 ? record.groupId : null;
  return { priority: record.priority, groupId };
}

function restockItemFields_(state, operation, previous) {
  const priority = operation.restockPriority === undefined ? (previous?.priority ?? 'normal') : operation.restockPriority;
  const groupId = operation.substituteGroupId === undefined ? (previous?.groupId ?? null) : operation.substituteGroupId;
  if (!RESTOCK_PRIORITIES.includes(priority)) {
    stockFail_('invalid_request', 'Choose Emergency, Normal, or Not required for the restock priority.');
  }
  if (groupId !== null && (!validRestockGroupId_(groupId) || restockGroupIndex_(state, groupId) < 0)) {
    stockFail_('invalid_request', 'Choose an existing substitute group.');
  }
  return { priority, groupId };
}

function planRestockGroup_(state, operation, requests) {
  const { id, create } = operation;
  if (!validRestockGroupId_(id)) stockFail_('invalid_request', 'The substitute group must include a valid ID.');
  const index = restockGroupIndex_(state, id);
  const { records } = state.restockPlan;
  if (operation.type === 'deleteGroup') {
    if (index < 0) stockFail_('invalid_request', 'This substitute group is no longer available.');
    writeRestockRecord_(state, index, null, requests);
    records.forEach((record, recordIndex) => {
      if (record?.kind !== 'Item' || record.groupId !== id) return;
      writeRestockRecord_(state, recordIndex, record.priority === 'normal' ? null : { ...record, groupId: null }, requests);
    });
    return;
  }

  if (create !== undefined && typeof create !== 'boolean') {
    stockFail_('invalid_request', 'The substitute group must specify a valid create option.');
  }
  const name = stockText_(operation.name, 80, 'Substitute group name');
  if (create && index >= 0 && records[index].name !== name) {
    stockFail_('invalid_request', 'This substitute group ID is already in use.');
  }
  if (!create && index < 0) stockFail_('invalid_request', 'This substitute group is no longer available.');
  if (records.some(record => record?.kind === 'Group' && record.id !== id && record.name.toLowerCase() === name.toLowerCase())) {
    stockFail_('invalid_request', 'Choose a substitute group name that is not already in use.');
  }
  writeRestockRecord_(state, index, { kind: 'Group', id, name }, requests);
}

function writeRestockItem_(state, sheetId, rowIndex, itemName, settings, requests) {
  const { groupId, priority } = settings;
  const record = priority === 'normal' && groupId === null ? null : { kind: 'Item', groupId, sheetId, rowIndex, itemName, priority };
  writeRestockRecord_(state, restockItemIndex_(state, sheetId, rowIndex), record, requests);
}

function clearRestockItem_(state, sheetId, rowIndex, requests) {
  writeRestockRecord_(state, restockItemIndex_(state, sheetId, rowIndex), null, requests);
}

function trimRestockRecords_(records) {
  while (records.length && records[records.length - 1] === null) records.pop();
}

function writeRestockRecord_(state, index, record, requests) {
  const plan = state.restockPlan;
  if (record === null) {
    if (index < 0) return;
    plan.records[index] = null;
    trimRestockRecords_(plan.records);
    requests.push(clearStockRows_(plan.sheetId, index + 2, 1, RESTOCK_COLUMNS.length));
    return;
  }
  if (index >= 0 && JSON.stringify(plan.records[index]) === JSON.stringify(record)) return;
  if (plan.sheetId === null) planRestockTab_(state, requests);
  if (index < 0) {
    const available = plan.records.indexOf(null);
    index = available < 0 ? plan.records.length : available;
  }
  const row = index + 2;
  if (row > plan.rowCount) {
    const length = 100;
    requests.push({ appendDimension: { sheetId: plan.sheetId, dimension: 'ROWS', length } });
    plan.rowCount += length;
  }
  plan.records[index] = record;
  const values = record.kind === 'Group'
    ? [record.kind, record.id, record.name, null, null, null, null]
    : [record.kind, record.groupId, null, record.sheetId, record.rowIndex, record.itemName, record.priority];
  requests.push(writeStockRow_(plan.sheetId, row, 0, values));
}

function planRestockTab_(state, requests) {
  const { layout, restockPlan } = state;
  if (layout.titleKeys.has(RESTOCK_TAB)) {
    stockFail_('invalid_request', 'Rename the existing restock plan tab before saving restock settings from the app.');
  }
  const sheetId = nextStockSheetId_(layout);
  restockPlan.sheetId = sheetId;
  restockPlan.rowCount = 100;
  requests.push(
    { addSheet: { properties: { sheetId, title: RESTOCK_TAB, hidden: true,
      gridProperties: { rowCount: restockPlan.rowCount, columnCount: RESTOCK_COLUMNS.length, frozenRowCount: 1 } } } },
    { createDeveloperMetadata: { developerMetadata: { metadataKey: RESTOCK_METADATA_KEY, metadataValue: RESTOCK_FORMAT,
      visibility: 'DOCUMENT', location: { sheetId } } } },
    writeStockRow_(sheetId, 1, 0, RESTOCK_COLUMNS),
    { addProtectedRange: { protectedRange: {
      range: { sheetId },
      description: 'Kitchen Inventory restock plan',
      warningOnly: false,
      editors: { users: [Session.getEffectiveUser().getEmail()] },
    } } },
  );
}

function stockPurchaseLinked_(rowIndex, status, category) {
  return status === PURCHASE_ACTIVE && stockItemRow_(rowIndex) &&
    Boolean(stockLabel_(category?.rows[rowIndex - FIRST_ITEM_ROW]?.[0]));
}

function planStockPurchase_(state, purchase, requests) {
  const id = stockPurchaseId_(stockObject_(purchase) ? purchase.id : null);
  const { category, rowIndex } = purchase;
  const target = state.categoryStates.get(category);
  if (!target || !stockItemRow_(rowIndex)) {
    stockFail_('invalid_request', 'The purchase must target a current inventory item.');
  }

  const name = stockText_(purchase.name, 200, 'Item name');
  const unit = stockText_(purchase.unit, 200, 'Buying unit');
  const item = target.rows[rowIndex - FIRST_ITEM_ROW];
  if (stockLabel_(item?.[0]) !== name) {
    stockFail_('invalid_request', 'The purchase item name no longer matches the selected inventory row.');
  }

  const { purchasedAt, quantity, price, place } = stockPurchaseDetails_(purchase);
  const history = state.history;
  if (history.rows.some(row => row[0] === id)) {
    stockFail_('invalid_request', 'This purchase ID has already been recorded.');
  }
  if (history.sheetId === null) planPurchaseTab_(state, requests);
  const purchaseRow = history.rows.length + 2;
  if (purchaseRow > history.rowCount) {
    const length = 100;
    requests.push({ appendDimension: { sheetId: history.sheetId, dimension: 'ROWS', length } });
    history.rowCount += length;
  }
  const values = [id, purchasedAt, category, name, unit, quantity, price, place, target.sheetId, rowIndex, PURCHASE_ACTIVE];
  history.rows.push(values);
  requests.push(writeStockRow_(history.sheetId, purchaseRow, 0, values));
}

function planStockPurchaseEdit_(state, edit, requests) {
  const index = stockActivePurchaseIndex_(state, edit.id);
  const { history } = state;
  const record = history.rows[index];
  const { purchasedAt, quantity, price, place } = stockPurchaseDetails_(edit);
  const changingUnit = edit.unit !== undefined;
  const firstColumn = changingUnit ? PURCHASE_UNIT_COLUMN : PURCHASE_QUANTITY_COLUMN;
  const details = changingUnit
    ? [stockText_(edit.unit, 200, 'Buying unit'), quantity, price, place]
    : [quantity, price, place];
  record[PURCHASE_DATE_COLUMN] = purchasedAt;
  record.splice(firstColumn, details.length, ...details);
  requests.push(
    writeStockRow_(history.sheetId, index + 2, PURCHASE_DATE_COLUMN, [purchasedAt]),
    writeStockRow_(history.sheetId, index + 2, firstColumn, details),
  );
}

function planStockPurchaseDelete_(state, operation, requests) {
  const index = stockActivePurchaseIndex_(state, operation.id);
  const { history } = state;
  history.rows[index] = Array(PURCHASE_COLUMNS.length).fill(null);
  trimBlankPurchaseRows_(history.rows);
  requests.push(clearStockRows_(history.sheetId, index + 2, 1, PURCHASE_COLUMNS.length));
}

function stockActivePurchaseIndex_(state, purchaseId) {
  const id = stockPurchaseId_(purchaseId);
  const { history } = state;
  const index = history.rows.findIndex(row => row[0] === id);
  if (index < 0 || history.rows.some((row, rowIndex) => rowIndex > index && row[0] === id)) {
    stockFail_('invalid_request', 'Could not find a unique purchase with that ID.');
  }

  const record = history.rows[index];
  const target = Array.from(state.categoryStates.values()).find(category =>
    category.sheetId === record[PURCHASE_TAB_ID_COLUMN]);
  if (!stockPurchaseLinked_(record[PURCHASE_ITEM_ROW_COLUMN], record[PURCHASE_STATUS_COLUMN], target)) {
    stockFail_('invalid_request', 'The purchase is no longer linked to a current inventory item.');
  }
  return index;
}

function stockPurchaseId_(id) {
  if (typeof id !== 'string' || !REQUEST_ID_PATTERN.test(id)) {
    stockFail_('invalid_request', 'The purchase must include a valid purchase ID.');
  }
  return id;
}

function stockPurchaseDetails_(purchase) {
  const purchasedAt = normalizedPurchaseDate_(purchase.purchasedAt);
  if (!purchasedAt) stockFail_('invalid_request', 'Enter a valid ISO purchase date.');
  const quantity = stockNumber_(purchase.quantity);
  if (quantity <= 0) stockFail_('invalid_request', 'Purchased quantity must be greater than zero.');
  const price = stockNumber_(purchase.price);
  if (price !== purchase.price || price !== Number(price.toFixed(2))) {
    stockFail_('invalid_request', 'Total paid must fit the sheet’s number precision and have at most two decimal places.');
  }
  const place = stockText_(purchase.place, 200, 'Purchase place');
  return { purchasedAt, quantity, price, place };
}

function normalizedPurchaseDate_(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?$/.test(value)) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const normalized = date.toISOString();
  return normalized.slice(0, 10) === value.slice(0, 10) ? normalized : null;
}

function planPurchaseTab_(state, requests) {
  const { layout, history } = state;
  if (layout.titleKeys.has(PURCHASE_TAB.toLowerCase())) {
    stockFail_('invalid_request', 'Rename the existing Purchase History tab before recording purchases from the app.');
  }
  const sheetId = nextStockSheetId_(layout);
  history.sheetId = sheetId;
  history.rowCount = 100;
  requests.push(
    { addSheet: { properties: { sheetId, title: PURCHASE_TAB,
      gridProperties: { rowCount: history.rowCount, columnCount: PURCHASE_COLUMNS.length, frozenRowCount: 1 } } } },
    { createDeveloperMetadata: { developerMetadata: { metadataKey: PURCHASE_METADATA_KEY, metadataValue: PURCHASE_FORMAT,
      visibility: 'DOCUMENT', location: { sheetId } } } },
    writeStockRow_(sheetId, 1, 0, PURCHASE_COLUMNS),
    { updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: PURCHASE_TAB_ID_COLUMN,
      endIndex: PURCHASE_COLUMNS.length }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } },
  );
}

function archiveStockPurchases_(history, sheetId, rowIndex, requests) {
  history.rows.forEach((row, index) => {
    if (!stockPurchaseAt_(row, sheetId, rowIndex)) return;
    row[PURCHASE_STATUS_COLUMN] = PURCHASE_ARCHIVED;
    requests.push(writeStockRow_(history.sheetId, index + 2, PURCHASE_STATUS_COLUMN, [PURCHASE_ARCHIVED]));
  });
}

function moveStockPurchases_(history, sheetId, rowIndex, destination, requests) {
  history.rows.forEach((row, index) => {
    if (!stockPurchaseAt_(row, sheetId, rowIndex)) return;
    row[PURCHASE_CATEGORY_COLUMN] = destination.category;
    row[PURCHASE_TAB_ID_COLUMN] = destination.sheetId;
    row[PURCHASE_ITEM_ROW_COLUMN] = destination.rowIndex;
    requests.push(
      writeStockRow_(history.sheetId, index + 2, PURCHASE_CATEGORY_COLUMN, [destination.category]),
      writeStockRow_(history.sheetId, index + 2, PURCHASE_TAB_ID_COLUMN, [destination.sheetId, destination.rowIndex]),
    );
  });
}

function stockPurchaseAt_(row, sheetId, rowIndex) {
  return row[PURCHASE_TAB_ID_COLUMN] === sheetId && row[PURCHASE_ITEM_ROW_COLUMN] === rowIndex &&
    row[PURCHASE_STATUS_COLUMN] === PURCHASE_ACTIVE;
}

function nextStockSheetId_(layout) {
  let id = 1;
  while (layout.sheetIds.has(id)) id++;
  layout.sheetIds.add(id);
  return id;
}

function stockText_(value, maxLength, field) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > maxLength || /[\u0000-\u001F\u007F]/.test(text)) {
    stockFail_('invalid_request', `${field} must contain between 1 and ${maxLength} characters.`);
  }
  return text;
}

function stockNumber_(value) {
  if (!Number.isFinite(value) || value < 0 || value > 999999999999999) {
    stockFail_('invalid_request', 'Stock values must be finite, non-negative numbers within the spreadsheet range.');
  }
  return Number(value.toPrecision(15));
}

function stockValueCell_(value) {
  if (value === null) return {};
  return { userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: value } };
}

function writeStockRow_(sheetId, row, columnIndex, values) {
  return { updateCells: {
    start: { sheetId, rowIndex: row - 1, columnIndex },
    rows: [{ values: values.map(stockValueCell_) }],
    fields: 'userEnteredValue',
  } };
}

function clearStockRows_(sheetId, firstRow, rowCount, columnCount = 5) {
  return { repeatCell: {
    range: { sheetId, startRowIndex: firstRow - 1, endRowIndex: firstRow - 1 + rowCount,
      startColumnIndex: 0, endColumnIndex: columnCount },
    cell: {},
    fields: 'userEnteredValue',
  } };
}
