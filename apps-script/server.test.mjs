import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';

const source = readFileSync(new URL('./Code.gs', import.meta.url), 'utf8');
const receiptTab = '_stock_list_sync_receipts';
const owner = 'owner@example.com';
const deployUrl = 'https://script.google.com/macros/s/deployment_test_example_123456/exec';
const token = 'a'.repeat(43);
const replacementToken = 'b'.repeat(43);
const item = { type: 'item', category: 'Spices', rowIndex: 7, name: 'Salt', unit: 'g',
  minLimit: 20, maxLimit: 200, currentStock: 50 };
const purchaseTab = 'Purchase History';
const restockTab = '_stock_list_restock_plan';
const groupId = 'a32a715e-59c4-47d0-9194-9e3663716b17';
const otherGroupId = 'e57686eb-66c2-4be8-aef4-a1771535ca33';
const purchase = { id: 'c27aa462-2615-4c6e-b881-88ef243690a3', category: 'Spices', rowIndex: 7,
  name: 'Pepper', unit: 'g', purchasedAt: '2026-12-02T07:10:00.000Z', quantity: 100, price: 4.25, place: '=1+2' };
const purchaseEdit = { type: 'editPurchase', id: purchase.id, purchasedAt: '2026-11-28T12:00:00.000Z',
  quantity: 80, price: 3.25, place: '=2+3' };

function cell(value) {
  const entered = typeof value === 'number' ? { numberValue: value } : { stringValue: value };
  return { userEnteredValue: entered, effectiveValue: entered };
}

function workbook() {
  let sheets = [
    { sheetId: 0, title: 'Dashboard', rows: [] },
    { sheetId: 1, title: 'Spices', rows: [] },
    { sheetId: 2, title: 'Category Template', hidden: true, rows: [] },
    { sheetId: 4, title: 'Other data', rows: [] },
  ];
  const formula = { userEnteredValue: { formulaValue: '=IF(A7="","","OK")' }, effectiveValue: { stringValue: 'OK' } };
  sheets[0].rows[9] = [cell('Spices')];
  sheets[0].rows[19] = [null, cell(1), cell(1), cell(0), cell(0)];
  sheets[1].rows[6] = [cell('Pepper'), cell('g'), cell(200), cell(20), cell(70), formula];
  sheets[2].rows[6] = [cell('Example'), cell('g'), cell(200), cell(20), cell(70), formula];
  const properties = {};
  let caller = owner;
  let lockActive = false;
  let reads = 0;
  let updates = 0;
  let loseReply = false;
  let rejectWrite = false;

  function query(tab, row, column) {
    return sheets.find(sheet => sheet.title === tab)?.rows[row - 1]?.[column];
  }

  function write(tab, rowIndex, columnIndex, cells) {
    const row = tab.rows[rowIndex] ||= [];
    for (const [offset, value] of cells.entries()) {
      row[columnIndex + offset] = {
        userEnteredValue: value.userEnteredValue,
        effectiveValue: value.userEnteredValue,
      };
    }
  }

  function get(_, options) {
    reads++;
    if (!options.ranges) {
      return { properties: { title: 'Test kitchen' }, sheets: sheets.map(sheet => ({
        properties: { sheetId: sheet.sheetId, title: sheet.title, sheetType: 'GRID',
          gridProperties: sheet.gridProperties || { rowCount: 100, columnCount: 12 } },
        developerMetadata: sheet.developerMetadata,
      })) };
    }
    return { sheets: options.ranges.map(range => {
      const [, quotedTitle, , first, lastColumn, last] = /^'((?:[^']|'')+)'!([A-Z])(\d+):([A-Z])(\d+)$/.exec(range);
      const title = quotedTitle.replace(/''/g, "'");
      const sheet = sheets.find(candidate => candidate.title === title);
      const rows = Array.from({ length: Number(last) - Number(first) + 1 }, (_, index) => ({
        values: sheet.rows[Number(first) - 1 + index]?.slice(0, lastColumn.charCodeAt(0) - 64),
      }));
      return { properties: { sheetId: sheet.sheetId }, data: [{ rowData: rows }] };
    }) };
  }

  function batchUpdate({ requests }) {
    assert.equal(lockActive, true);
    const next = structuredClone(sheets);
    const byId = id => next.find(sheet => sheet.sheetId === id);
    for (const request of requests) {
      if (request.addSheet) {
        next.push({ ...request.addSheet.properties, rows: [] });
      } else if (request.createDeveloperMetadata) {
        const entry = request.createDeveloperMetadata.developerMetadata;
        const sheet = byId(entry.location.sheetId);
        (sheet.developerMetadata ||= []).push(entry);
      } else if (request.updateDimensionProperties) {
        const { range, properties } = request.updateDimensionProperties;
        assert.equal(range.dimension, 'COLUMNS');
        assert.equal(properties.hiddenByUser, true);
      } else if (request.insertDimension) {
        const { sheetId, dimension, startIndex, endIndex } = request.insertDimension.range;
        assert.equal(dimension, 'ROWS');
        const sheet = byId(sheetId);
        sheet.gridProperties ||= { rowCount: 100, columnCount: 12 };
        sheet.gridProperties.rowCount += endIndex - startIndex;
        sheet.rows.length = Math.max(sheet.rows.length, startIndex);
        sheet.rows.splice(startIndex, 0, ...Array(endIndex - startIndex));
      } else if (request.moveDimension) {
        const { source, destinationIndex } = request.moveDimension;
        assert.equal(source.dimension, 'ROWS');
        assert.ok(destinationIndex < source.startIndex);
        const rows = byId(source.sheetId).rows;
        rows.splice(destinationIndex, 0, ...rows.splice(source.startIndex, source.endIndex - source.startIndex));
      } else if (request.copyPaste) {
        const { source, destination, pasteType } = request.copyPaste;
        assert.equal(pasteType, 'PASTE_FORMULA');
        assert.equal(source.sheetId, destination.sheetId);
        assert.equal(source.startColumnIndex, 5);
        assert.equal(source.endColumnIndex, 9);
        const rows = byId(source.sheetId).rows;
        for (let r = destination.startRowIndex; r < destination.endRowIndex; r++) {
          for (let c = destination.startColumnIndex; c < destination.endColumnIndex; c++) {
            const formula = rows[source.startRowIndex]?.[c]?.userEnteredValue?.formulaValue;
            if (formula) {
              (rows[r] ||= [])[c] = { userEnteredValue: {
                formulaValue: formula.replace(/([A-Z]+)(\d+)/g, (_, col, row) => col + (Number(row) + r - source.startRowIndex)),
              } };
            }
          }
        }
      } else if (request.appendDimension) {
        const { sheetId, dimension, length } = request.appendDimension;
        assert.equal(dimension, 'ROWS');
        byId(sheetId).gridProperties.rowCount += length;
      } else if (request.updateCells) {
        const { start, rows } = request.updateCells;
        write(byId(start.sheetId), start.rowIndex, start.columnIndex, rows[0].values);
      } else if (request.duplicateSheet) {
        const { sourceSheetId, newSheetId, newSheetName } = request.duplicateSheet;
        next.push({ ...structuredClone(byId(sourceSheetId)), sheetId: newSheetId, title: newSheetName });
      } else if (request.updateSheetProperties) {
        const { sheetId, hidden } = request.updateSheetProperties.properties;
        byId(sheetId).hidden = hidden;
      } else if (request.repeatCell) {
        const { range } = request.repeatCell;
        for (let row = range.startRowIndex; row < range.endRowIndex; row++) {
          write(byId(range.sheetId), row, range.startColumnIndex,
            Array.from({ length: range.endColumnIndex - range.startColumnIndex }, () => ({})));
        }
      } else if (request.appendCells) {
        const { rows, sheetId } = request.appendCells;
        const sheet = byId(sheetId);
        write(sheet, sheet.rows.length, 0, rows[0].values);
      } else {
        assert.ok(request.addProtectedRange);
      }
    }
    if (rejectWrite) {
      rejectWrite = false;
      throw new Error('Batch failed');
    }
    sheets = next;
    updates++;
    if (loseReply) {
      loseReply = false;
      throw new Error('Connection dropped after commit');
    }
  }

  const context = createContext({
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => properties[key],
      getProperties: () => ({ ...properties }),
      setProperties: values => Object.assign(properties, values),
      deleteProperty: key => delete properties[key],
    }) },
    Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (algorithm, value, encoding) => Array.from(createHash(algorithm).update(value, encoding).digest()) },
    LockService: { getScriptLock: () => ({
      tryLock: () => { assert.equal(lockActive, false); lockActive = true; return true; },
      releaseLock: () => { assert.equal(lockActive, true); lockActive = false; },
    }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: value => ({ setMimeType: () => JSON.parse(value) }) },
    Sheets: { Spreadsheets: { get, batchUpdate } },
    Session: { getActiveUser: () => ({ getEmail: () => caller }), getEffectiveUser: () => ({ getEmail: () => owner }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getId: () => 'test-kitchen-id', getOwner: () => ({ getEmail: () => owner }) }),
      openById: () => ({ getSheetByName: name => {
        const sheet = sheets.find(candidate => candidate.title === name);
        if (!sheet) return null;
        return {
          getSheetId: () => sheet.sheetId,
          getLastRow: () => sheet.rows.length,
          getRange: (row, column) => ({
            getValues: () => [sheet.rows[row - 1].slice(column - 1).map(entry => entry.effectiveValue?.stringValue)],
            createTextFinder: needle => ({
              matchEntireCell() { return this; },
              matchCase() { return this; },
              useRegularExpression() { return this; },
              findNext() {
                const index = sheet.rows.findIndex((values, index) => index >= row - 1 &&
                  values[0]?.effectiveValue?.stringValue === needle);
                return index < 0 ? null : { getRow: () => index + 1 };
              },
            }),
          }),
        };
      } }),
    },
  });
  runInContext(source, context);
  return {
    context,
    query,
    get reads() { return reads; },
    get updates() { return updates; },
    set caller(value) { caller = value; },
    set loseReply(value) { loseReply = value; },
    set rejectWrite(value) { rejectWrite = value; },
    setup: (secret = token) => context.saveStockConnection(deployUrl, secret),
    post: request => context.doPost({ postData: { contents: JSON.stringify({ token, ...request }) } }),
    hasTab: tab => sheets.some(sheet => sheet.title === tab),
    rename: (tab, title) => { sheets.find(sheet => sheet.title === tab).title = title; },
    edit: (tab, row, column, value) => {
      const sheet = sheets.find(candidate => candidate.title === tab);
      (sheet.rows[row - 1] ||= [])[column] = cell(value);
    },
    formula: (tab, row, column, value) => {
      const sheet = sheets.find(candidate => candidate.title === tab);
      (sheet.rows[row - 1] ||= [])[column] = {
        userEnteredValue: { formulaValue: value }, effectiveValue: { stringValue: 'OK' },
      };
    },
  };
}

test('only the owner can configure the link and unauthenticated requests never read the sheet', () => {
  const fixture = workbook();
  fixture.caller = 'editor@example.com';
  assert.throws(() => fixture.setup(), /owner/);
  assert.equal(fixture.post({ action: 'read' }).code, 'unauthorized');
  assert.equal(fixture.reads, 0);
  fixture.caller = owner;
  assert.equal(fixture.setup(), deployUrl);
  const result = fixture.post({ action: 'read' });
  assert.equal(result.ok, true);
  assert.equal(result.spreadsheetId, 'test-kitchen-id');
  assert.deepEqual(result.kpis, [1, 1, 0, 0]);
  assert.deepEqual(Object.keys(result.itemsByCategory), ['Spices']);
  assert.equal(result.itemsByCategory.Spices[0][0], 'Pepper');

  fixture.setup(replacementToken);
  assert.equal(fixture.post({ action: 'read' }).code, 'unauthorized');
  assert.equal(fixture.post({ action: 'read', token: replacementToken }).ok, true);
  fixture.context.revokeStockConnection();
  assert.equal(fixture.post({ action: 'read', token: replacementToken }).code, 'unauthorized');
});

test('expands only on demand, preserving the original last item, formulas, totals and purchase links', () => {
  const fixture = workbook();
  for (let row = 8; row <= 18; row++) fixture.edit('Spices', row, 0, 'Spice ' + row);
  fixture.formula('Spices', 18, 5, '=IF(A18="","","OK")');
  fixture.edit('Spices', 18, 9, 'Note for item 12');
  fixture.edit('Spices', 19, 0, 'Total');
  fixture.edit('Spices', 20, 0, 'Owner notes');
  fixture.setup();
  const read = () => fixture.post({ action: 'read' });
  const before = read();
  assert.equal(before.categoryItemLimit, 100);
  assert.equal(before.itemsByCategory.Spices.length, 12);
  const request = { action: 'commit', requestId: 'expand_category_01', revision: before.revision, operations: [
    { type: 'purchase', purchase: { ...purchase, rowIndex: 18, name: 'Spice 18' } },
    { ...item, rowIndex: 19, name: 'Cumin', restockPriority: 'emergency' },
    { ...item, rowIndex: 106, name: 'Ginger' },
  ] };
  fixture.rejectWrite = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  assert.equal(fixture.query('Spices', 19, 0).effectiveValue.stringValue, 'Total');
  const saved = fixture.post(request);
  assert.equal(saved.ok, true);
  assert.deepEqual(fixture.post(request), saved);
  const after = read();
  assert.equal(after.revision, saved.revision);
  assert.equal(after.itemsByCategory.Spices.length, 100);
  assert.equal(after.itemsByCategory.Spices[11][0], 'Spice 18');
  assert.equal(after.purchases[0].rowIndex, 18);
  assert.equal(fixture.query('Spices', 18, 9).effectiveValue.stringValue, 'Note for item 12');
  assert.equal(after.itemsByCategory.Spices[12][0], 'Cumin');
  assert.equal(after.itemsByCategory.Spices[12][9], 'emergency');
  assert.equal(after.itemsByCategory.Spices[99][0], 'Ginger');
  assert.equal(fixture.query('Spices', 19, 5).userEnteredValue.formulaValue, '=IF(A19="","","OK")');
  assert.equal(fixture.query('Spices', 106, 5).userEnteredValue.formulaValue, '=IF(A106="","","OK")');
  const update = { action: 'commit', revision: after.revision, requestId: 'expand_category_02' };
  assert.equal(fixture.post({ ...update, operations: [{ ...item, rowIndex: 107 }] }).code, 'invalid_request');
  assert.equal(fixture.post({ ...update, operations: [{ ...item, rowIndex: 20 }] }).ok, true);
  assert.equal(fixture.query('Spices', 107, 0).effectiveValue.stringValue, 'Total');
  assert.equal(fixture.query('Spices', 108, 0).effectiveValue.stringValue, 'Owner notes');
});

test('moves into a new category beyond the template without altering the template', () => {
  const fixture = workbook();
  fixture.edit('Category Template', 19, 0, 'Total');
  fixture.setup();
  const { revision } = fixture.post({ action: 'read' });
  const saved = fixture.post({ action: 'commit', revision, requestId: 'expand_category_move', operations: [
    { type: 'category', categoryName: 'Pantry', dashboardRow: 11 },
    { ...item, type: 'moveItem', destinationCategory: 'Pantry', destinationRowIndex: 19 },
  ] });
  assert.equal(saved.ok, true);
  const after = fixture.post({ action: 'read' });
  assert.equal(after.revision, saved.revision);
  assert.equal(after.itemsByCategory.Pantry[12][0], 'Salt');
  assert.equal(after.itemsByCategory.Spices.length, 12);
  assert.equal(fixture.query('Category Template', 19, 0).effectiveValue.stringValue, 'Total');
  assert.equal(fixture.query('Pantry', 107, 0).effectiveValue.stringValue, 'Total');
});

test('detects manual edits and rejects batches with invalid targets without writing', () => {
  const fixture = workbook();
  fixture.setup();
  const { revision } = fixture.post({ action: 'read' });
  fixture.edit('Spices', 7, 4, 33);
  const request = { action: 'commit', revision, requestId: 'unique_request_001', operations: [item] };
  assert.equal(fixture.post(request).code, 'conflict');
  const latest = fixture.post({ action: 'read' });
  assert.notEqual(latest.revision, revision);
  const operations = [item, { type: 'delete', category: 'Other data', rowIndex: 7 }];
  assert.equal(fixture.post({ ...request, revision: latest.revision, operations }).code, 'invalid_request');
  assert.equal(fixture.updates, 1);
  assert.equal(fixture.query('Spices', 7, 4).userEnteredValue.numberValue, 33);
});

test('commits inventory values and receipts in one batch and retries a lost reply', () => {
  const fixture = workbook();
  fixture.setup();
  const { revision } = fixture.post({ action: 'read' });
  const operations = [{ ...item, name: '=1+2' }];
  const request = { action: 'commit', requestId: 'unique_request_002', revision, operations };
  fixture.rejectWrite = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  assert.equal(fixture.query('Spices', 7, 0).userEnteredValue.stringValue, 'Pepper');
  assert.equal(fixture.query(receiptTab, 3, 0), undefined);
  fixture.loseReply = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  assert.equal(fixture.query('Spices', 7, 0).userEnteredValue.stringValue, '=1+2');
  assert.equal(fixture.query('Spices', 7, 5).userEnteredValue.formulaValue, '=IF(A7="","","OK")');
  assert.equal(fixture.query(receiptTab, 3, 0).userEnteredValue.stringValue, request.requestId);

  const replay = fixture.post(request);
  assert.deepEqual(replay, { ok: true, revision: fixture.post({ action: 'read' }).revision });
  assert.equal(fixture.updates, 2);
  assert.equal(fixture.post({ ...request, operations: [item] }).code, 'invalid_request');
});

test('duplicates a category with formulas, updates its Dashboard row, and limits deletion to A:E', () => {
  const fixture = workbook();
  fixture.setup();
  const read = fixture.post({ action: 'read' });
  const category = "Baker's Pantry";
  const commit = fixture.post({ action: 'commit', requestId: 'unique_request_003', revision: read.revision, operations: [
    { type: 'category', categoryName: category, dashboardRow: 11 },
    { ...item, category },
    { type: 'stock', category: 'Spices', rowIndex: 7, newStock: 65 },
  ] });
  assert.equal(commit.ok, true);
  assert.equal(fixture.post({ action: 'read' }).revision, commit.revision);
  assert.equal(fixture.query('Dashboard', 11, 0).userEnteredValue.stringValue, category);
  assert.equal(fixture.query(category, 7, 0).userEnteredValue.stringValue, item.name);
  assert.equal(fixture.query('Spices', 7, 4).userEnteredValue.numberValue, 65);
  assert.equal(fixture.query('Spices', 7, 0).userEnteredValue.stringValue, 'Pepper');

  const deleted = fixture.post({ action: 'commit', requestId: 'unique_request_004', revision: commit.revision, operations: [
    { type: 'delete', category, rowIndex: 7 },
  ] });
  assert.equal(deleted.ok, true);
  assert.equal(fixture.post({ action: 'read' }).revision, deleted.revision);
  assert.equal(fixture.query(category, 7, 0).userEnteredValue, undefined);
  assert.equal(fixture.query(category, 7, 5).userEnteredValue.formulaValue, '=IF(A7="","","OK")');
});

test('creates the purchase tab and receipt atomically and replays the original response after a lost reply', () => {
  const fixture = workbook();
  fixture.setup();
  const initial = fixture.post({ action: 'read' });
  assert.deepEqual(initial.purchases, []);
  assert.equal(fixture.hasTab(purchaseTab), false);
  const request = { action: 'commit', revision: initial.revision, requestId: 'purchase_request_001', operations: [
    { type: 'purchase', purchase },
  ] };
  fixture.rejectWrite = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  assert.equal(fixture.hasTab(purchaseTab), false);
  assert.equal(fixture.query(receiptTab, 3, 0), undefined);

  fixture.loseReply = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  assert.equal(fixture.hasTab(purchaseTab), true);
  assert.equal(fixture.query(purchaseTab, 2, 6).userEnteredValue.numberValue, 4.25);
  assert.equal(fixture.query(purchaseTab, 2, 7).userEnteredValue.stringValue, '=1+2');
  assert.equal(fixture.query('Spices', 7, 4).userEnteredValue.numberValue, 70);
  assert.equal(fixture.query(receiptTab, 3, 0).userEnteredValue.stringValue, request.requestId);
  const after = fixture.post({ action: 'read' });
  assert.deepEqual(after.purchases, [purchase]);
  assert.deepEqual(fixture.post(request), { ok: true, revision: after.revision });
  assert.equal(fixture.updates, 2);
  assert.equal(fixture.query(purchaseTab, 3, 0), undefined);
});

test('validates purchase item, date, quantity, price, and name collision before changing the workbook', () => {
  const fixture = workbook();
  fixture.setup();
  const { revision } = fixture.post({ action: 'read' });
  const variants = [
    { rowIndex: 8 }, { category: 'Other data' }, { name: 'Salt' }, { unit: '' }, { quantity: 0 },
    { price: -1 }, { price: 1.123 }, { purchasedAt: '2026-02-30' }, { place: '' },
  ];
  for (const variant of variants) {
    const result = fixture.post({ action: 'commit', revision, requestId: 'purchase_request_002', operations: [
      { type: 'purchase', purchase: { ...purchase, ...variant } },
    ] });
    assert.equal(result.code, 'invalid_request', JSON.stringify(variant));
  }
  assert.equal(fixture.updates, 1);
  assert.equal(fixture.hasTab(purchaseTab), false);

  fixture.rename('Other data', purchaseTab);
  const result = fixture.post({ action: 'commit', revision, requestId: 'purchase_request_002', operations: [
    { type: 'purchase', purchase },
  ] });
  assert.equal(result.code, 'invalid_request');
  assert.match(result.message, /Rename the existing/);
  assert.equal(fixture.query(purchaseTab, 1, 0), undefined);
  assert.equal(fixture.post({ action: 'commit', revision, requestId: 'stock_after_collision', operations: [
    { type: 'stock', category: 'Spices', rowIndex: 7, newStock: 6 },
  ] }).ok, true);
});

test('keeps purchases through rename and deletion, and rejects a stale revision after a sheet edit', () => {
  const fixture = workbook();
  fixture.setup();
  const commit = (requestId, revision, ...operations) => fixture.post({ action: 'commit', requestId, revision, operations });
  const initial = fixture.post({ action: 'read' });
  const saved = commit('purchase_request_003', initial.revision, { type: 'purchase', purchase });
  assert.equal(saved.ok, true);
  fixture.edit(purchaseTab, 2, 6, 5.75);
  assert.equal(commit('purchase_request_004', saved.revision, item).code, 'conflict');
  const latest = fixture.post({ action: 'read' });
  assert.equal(latest.purchases[0].price, 5.75);
  assert.equal(commit('purchase_request_004', latest.revision, { type: 'purchase', purchase }).code, 'invalid_request');
  const renamed = commit('purchase_request_005', latest.revision, item);
  assert.equal(renamed.ok, true);
  fixture.rename(purchaseTab, 'Previously purchased');
  const expected = { ...purchase, price: 5.75 };
  assert.deepEqual(fixture.post({ action: 'read' }).purchases, [expected]);

  const reused = commit('purchase_request_006', renamed.revision,
    { type: 'delete', category: 'Spices', rowIndex: 7 }, { ...item, name: 'Rice' });
  assert.equal(reused.ok, true);
  const after = fixture.post({ action: 'read' });
  assert.equal(after.revision, reused.revision);
  assert.equal(after.itemsByCategory.Spices[0][0], 'Rice');
  assert.deepEqual(after.purchases, [{ ...expected, rowIndex: 0 }]);
  assert.equal(fixture.query('Previously purchased', 2, 10).userEnteredValue.stringValue, 'Archived');
  assert.equal(fixture.query('Spices', 7, 5).userEnteredValue.formulaValue, '=IF(A7="","","OK")');
});

test('edits purchase values in place after item rename and safely replays a lost response', () => {
  const fixture = workbook();
  fixture.setup();
  const initial = fixture.post({ action: 'read' });
  assert.equal(initial.purchaseEditingSupported, true);
  const otherPurchase = { ...purchase, id: 'aa3acc7d-d60f-4c58-b103-c32c6cea47a1', price: 2 };
  const saved = fixture.post({ action: 'commit', revision: initial.revision, requestId: 'purchase_edit_setup_01', operations: [
    { type: 'purchase', purchase },
    { type: 'purchase', purchase: otherPurchase },
    { ...item, name: 'Ground Pepper', unit: 'kg' },
  ] });
  assert.equal(saved.ok, true);

  const request = { action: 'commit', revision: saved.revision, requestId: 'purchase_edit_attempt_01', operations: [
    { ...purchaseEdit, category: 'Other data', name: 'New name', rowIndex: 9 },
  ] };
  fixture.rejectWrite = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  assert.deepEqual(fixture.post({ action: 'read' }).purchases, [purchase, otherPurchase]);
  assert.equal(fixture.query(receiptTab, 4, 0), undefined);

  fixture.loseReply = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  const after = fixture.post({ action: 'read' });
  const { purchasedAt, quantity, price, place } = purchaseEdit;
  assert.deepEqual(after.purchases, [{ ...purchase, purchasedAt, quantity, price, place }, otherPurchase]);
  assert.equal(after.itemsByCategory.Spices[0][0], 'Ground Pepper');
  assert.equal(after.itemsByCategory.Spices[0][1], 'kg');
  assert.equal(fixture.query(purchaseTab, 2, 7).userEnteredValue.stringValue, '=2+3');
  assert.equal(fixture.query(purchaseTab, 2, 6).userEnteredValue.numberValue, price);
  assert.equal(fixture.query(purchaseTab, 2, 10).userEnteredValue.stringValue, 'Active');
  assert.equal(fixture.query(purchaseTab, 4, 0), undefined);
  assert.equal(fixture.query(receiptTab, 4, 0).userEnteredValue.stringValue, request.requestId);
  assert.deepEqual(fixture.post(request), { ok: true, revision: after.revision });
  assert.equal(fixture.updates, 3);
  assert.equal(fixture.post({ ...request, operations: [{ ...purchaseEdit, price: 1 }] }).code, 'invalid_request');
});

test('rejects missing, invalid, and archived edits while accepting an existing purchase date', () => {
  const fixture = workbook();
  fixture.setup();
  const initial = fixture.post({ action: 'read' });
  const commit = (revision, id, ...operations) => fixture.post({ action: 'commit', revision, requestId: id, operations });
  assert.equal(commit(initial.revision, 'purchase_edit_without_history', purchaseEdit).code, 'invalid_request');
  assert.equal(fixture.hasTab(purchaseTab), false);
  const saved = commit(initial.revision, 'purchase_edit_setup_02', { type: 'purchase', purchase });
  assert.equal(saved.ok, true);

  const variants = [
    { id: 'b1886a91-d97d-4d66-b923-f030371f1830' }, { purchasedAt: '2026-11-31T12:00:00.000Z' },
    { quantity: 0 }, { price: 1.125 }, { place: ' ' },
  ];
  for (const variant of variants) {
    assert.equal(commit(saved.revision, 'purchase_edit_attempt_02', { ...purchaseEdit, ...variant }).code,
      'invalid_request', JSON.stringify(variant));
  }
  assert.equal(fixture.updates, 2);
  const corrected = commit(saved.revision, 'purchase_edit_attempt_02', { ...purchaseEdit, purchasedAt: purchase.purchasedAt });
  assert.equal(corrected.ok, true);
  assert.equal(fixture.post({ action: 'read' }).purchases[0].purchasedAt, purchase.purchasedAt);

  const discarded = commit(corrected.revision, 'purchase_edit_archive_01', { type: 'delete', category: 'Spices', rowIndex: 7 });
  assert.equal(discarded.ok, true);
  assert.equal(commit(discarded.revision, 'purchase_edit_attempt_03', purchaseEdit).code, 'invalid_request');
  assert.equal(fixture.post({ action: 'read' }).purchases[0].rowIndex, 0);
});

test('records an independent buying unit and preserves it when older clients edit other details', () => {
  const fixture = workbook();
  fixture.setup();
  const initial = fixture.post({ action: 'read' });
  assert.equal(initial.purchaseUnitAndDeleteSupported, true);
  const commit = (revision, id, ...operations) => fixture.post({ action: 'commit', revision, requestId: id, operations });
  const boxed = { ...purchase, unit: 'box', quantity: 2 };
  const created = commit(initial.revision, 'purchase_unit_create_01', { type: 'purchase', purchase: boxed });
  assert.equal(created.ok, true);
  assert.equal(fixture.query(purchaseTab, 2, 4).userEnteredValue.stringValue, 'box');
  assert.equal(fixture.query('Spices', 7, 1).userEnteredValue.stringValue, 'g');

  const legacyEdit = commit(created.revision, 'purchase_unit_edit_01', purchaseEdit);
  assert.equal(legacyEdit.ok, true);
  assert.equal(fixture.post({ action: 'read' }).purchases[0].unit, 'box');
  assert.equal(commit(legacyEdit.revision, 'purchase_unit_edit_02', { ...purchaseEdit, unit: ' ' }).code, 'invalid_request');

  const changed = commit(legacyEdit.revision, 'purchase_unit_edit_02', { ...purchaseEdit, unit: ' =1+2 ' });
  assert.equal(changed.ok, true);
  const writtenUnit = fixture.query(purchaseTab, 2, 4).userEnteredValue;
  assert.equal(writtenUnit.stringValue, '=1+2');
  assert.equal(writtenUnit.formulaValue, undefined);
  const current = fixture.post({ action: 'read' });
  assert.equal(current.revision, changed.revision);
  assert.equal(current.purchases[0].unit, '=1+2');
  assert.equal(current.itemsByCategory.Spices[0][1], 'g');
});

test('deletes a purchase atomically and keeps history rows stable for later edits and appends', () => {
  const fixture = workbook();
  fixture.setup();
  const initial = fixture.post({ action: 'read' });
  const another = { ...purchase, id: 'cecde336-eba5-4fc3-8698-7fdfb4d9fd88', place: 'Another shop' };
  const last = { ...purchase, id: 'aff98b9f-719f-46cd-a909-9ecde89d7f51', place: 'Last shop' };
  const appended = { ...purchase, id: 'ac238eae-4443-499f-8386-04d2e62d68c8', place: 'New shop' };
  const records = [purchase, another, last].map(record => ({ type: 'purchase', purchase: record }));
  const saved = fixture.post({ action: 'commit', revision: initial.revision, requestId: 'purchase_delete_setup_01', operations: records });
  assert.equal(saved.ok, true);
  fixture.edit(purchaseTab, 3, 11, 'Owner note outside A:K');

  const request = { action: 'commit', revision: saved.revision, requestId: 'purchase_delete_attempt_01', operations: [
    { type: 'deletePurchase', id: another.id },
  ] };
  fixture.rejectWrite = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  assert.deepEqual(fixture.post({ action: 'read' }).purchases, [purchase, another, last]);
  assert.equal(fixture.query(receiptTab, 4, 0), undefined);

  fixture.loseReply = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  const after = fixture.post({ action: 'read' });
  assert.deepEqual(after.purchases, [purchase, last]);
  assert.equal(fixture.query(purchaseTab, 3, 0).userEnteredValue, undefined);
  assert.equal(fixture.query(purchaseTab, 3, 10).userEnteredValue, undefined);
  assert.equal(fixture.query(purchaseTab, 3, 11).userEnteredValue.stringValue, 'Owner note outside A:K');
  assert.equal(fixture.query(purchaseTab, 4, 0).userEnteredValue.stringValue, last.id);
  assert.equal(fixture.query(receiptTab, 4, 0).userEnteredValue.stringValue, request.requestId);
  assert.deepEqual(fixture.post(request), { ok: true, revision: after.revision });
  assert.equal(fixture.updates, 3);

  const followUp = fixture.post({ action: 'commit', revision: after.revision, requestId: 'purchase_delete_follow_up', operations: [
    { ...purchaseEdit, id: last.id, price: 8.25 },
    { type: 'purchase', purchase: appended },
  ] });
  assert.equal(followUp.ok, true);
  const current = fixture.post({ action: 'read' });
  assert.equal(current.revision, followUp.revision);
  assert.deepEqual(current.purchases.map(record => [record.id, record.price]), [
    [purchase.id, purchase.price], [last.id, 8.25], [appended.id, appended.price],
  ]);
  assert.equal(fixture.query(purchaseTab, 4, 6).userEnteredValue.numberValue, 8.25);
  assert.equal(fixture.query(purchaseTab, 5, 0).userEnteredValue.stringValue, appended.id);

  const removedLast = fixture.post({ action: 'commit', revision: current.revision, requestId: 'purchase_delete_trailing', operations: [
    { type: 'deletePurchase', id: appended.id },
  ] });
  assert.equal(removedLast.ok, true);
  assert.equal(fixture.post({ action: 'read' }).revision, removedLast.revision);
  assert.equal(fixture.query(purchaseTab, 5, 0).userEnteredValue, undefined);
  assert.equal(fixture.query('Spices', 7, 4).userEnteredValue.numberValue, 70);
});

test('rejects deletion of missing or archived purchases without changing the workbook', () => {
  const fixture = workbook();
  fixture.setup();
  const deletion = { type: 'deletePurchase', id: purchase.id };
  const initial = fixture.post({ action: 'read' });
  const commit = (revision, id, ...operations) => fixture.post({ action: 'commit', revision, requestId: id, operations });
  assert.equal(commit(initial.revision, 'purchase_delete_missing', deletion).code, 'invalid_request');
  assert.equal(fixture.hasTab(purchaseTab), false);
  const saved = commit(initial.revision, 'purchase_delete_setup_02', { type: 'purchase', purchase });
  const archived = commit(saved.revision, 'purchase_delete_archive', { type: 'delete', category: 'Spices', rowIndex: 7 });
  assert.equal(archived.ok, true);
  assert.equal(commit(archived.revision, 'purchase_delete_archived', deletion).code, 'invalid_request');
  assert.deepEqual(fixture.post({ action: 'read' }).purchases, [{ ...purchase, rowIndex: 0 }]);
  assert.equal(fixture.updates, 3);
});

test('moves edited stock and active purchases atomically, keeping worksheet formulas and archived links', () => {
  const fixture = workbook();
  fixture.setup();
  const destinationCategory = "Baker's Pantry";
  const move = { type: 'moveItem', category: 'Spices', rowIndex: 7, destinationCategory, destinationRowIndex: 8,
    name: ' =1+2 ', unit: ' kg ', maxLimit: 40, minLimit: 4, currentStock: 13 };
  const commit = (requestId, revision, ...operations) => fixture.post({ action: 'commit', requestId, revision, operations });
  const initial = fixture.post({ action: 'read' });
  assert.equal(initial.itemMoveSupported, true);
  const started = commit('stock_move_setup_001', initial.revision,
    { type: 'category', categoryName: destinationCategory, dashboardRow: 11 },
    { type: 'purchase', purchase });
  assert.equal(started.ok, true);

  const pepper = { ...item, name: 'Pepper', currentStock: 70 };
  const first = { ...purchase, id: '928eb7c6-6f3b-4ba5-a1ba-1fd0d07c6c05', unit: 'box', quantity: 2 };
  const second = { ...purchase, id: '6c41a3d9-5f0b-4432-852c-519826cca829', purchasedAt: '2026-12-05T12:00:00.000Z' };
  const orphan = { ...purchase, id: '82f5e0e8-8a35-4176-aa18-9bdc5f7d8386', category: destinationCategory,
    rowIndex: 8, name: 'Flour', unit: 'bag' };
  const setup = commit('stock_move_setup_002', started.revision,
    { type: 'delete', category: 'Spices', rowIndex: 7 }, pepper,
    { ...item, category: destinationCategory, rowIndex: 8, name: 'Flour', unit: 'kg' },
    ...[first, second, orphan].map(record => ({ type: 'purchase', purchase: record })));
  assert.equal(setup.ok, true);

  for (let column = 0; column < 5; column++) fixture.edit(destinationCategory, 8, column, null);
  fixture.formula(destinationCategory, 8, 5, '=IF(A8="","","OK")');
  fixture.edit(destinationCategory, 8, 8, 'Unrelated destination data');
  fixture.edit('Spices', 7, 8, 'Unrelated source data');
  assert.equal(commit('stock_move_stale_001', setup.revision, move).code, 'conflict');
  const before = fixture.post({ action: 'read' });
  assert.deepEqual(before.purchases, [{ ...purchase, rowIndex: 0 }, first, second, { ...orphan, rowIndex: 0 }]);
  assert.equal(fixture.query(purchaseTab, 5, 10).userEnteredValue.stringValue, 'Active');

  const request = { action: 'commit', requestId: 'stock_move_attempt_001', revision: before.revision, operations: [move] };
  fixture.rejectWrite = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  assert.equal(fixture.post({ action: 'read' }).revision, before.revision);
  assert.equal(fixture.query('Spices', 7, 0).userEnteredValue.stringValue, 'Pepper');
  assert.equal(fixture.query(purchaseTab, 3, 2).userEnteredValue.stringValue, 'Spices');
  assert.equal(fixture.query(receiptTab, 5, 0), undefined);

  fixture.loseReply = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  const after = fixture.post({ action: 'read' });
  assert.deepEqual(after.itemsByCategory.Spices[0].slice(0, 5), [null, null, null, null, null]);
  assert.deepEqual(after.itemsByCategory[destinationCategory][1].slice(0, 5), ['=1+2', 'kg', 40, 4, 13]);
  assert.equal(fixture.query(destinationCategory, 8, 0).userEnteredValue.formulaValue, undefined);
  assert.equal(fixture.query('Spices', 7, 5).userEnteredValue.formulaValue, '=IF(A7="","","OK")');
  assert.equal(fixture.query(destinationCategory, 8, 5).userEnteredValue.formulaValue, '=IF(A8="","","OK")');
  assert.equal(fixture.query('Spices', 7, 8).userEnteredValue.stringValue, 'Unrelated source data');
  assert.equal(fixture.query(destinationCategory, 8, 8).userEnteredValue.stringValue, 'Unrelated destination data');
  assert.deepEqual(after.purchases, [
    { ...purchase, rowIndex: 0 },
    { ...first, category: destinationCategory, rowIndex: 8 },
    { ...second, category: destinationCategory, rowIndex: 8 },
    { ...orphan, rowIndex: 0 },
  ]);
  assert.equal(fixture.query(purchaseTab, 2, 2).userEnteredValue.stringValue, 'Spices');
  assert.equal(fixture.query(purchaseTab, 3, 2).userEnteredValue.stringValue, destinationCategory);
  assert.equal(fixture.query(purchaseTab, 3, 9).userEnteredValue.numberValue, 8);
  assert.equal(fixture.query(purchaseTab, 5, 10).userEnteredValue.stringValue, 'Archived');
  assert.equal(fixture.query(receiptTab, 5, 0).userEnteredValue.stringValue, request.requestId);
  assert.deepEqual(fixture.post(request), { ok: true, revision: after.revision });
  assert.equal(fixture.updates, 4);
});

test('rejects invalid or occupied move targets and can move stock without creating purchase history', () => {
  const fixture = workbook();
  fixture.setup();
  const initial = fixture.post({ action: 'read' });
  const destinationCategory = 'Pantry';
  const prepared = fixture.post({ action: 'commit', requestId: 'stock_move_setup_003', revision: initial.revision, operations: [
    { type: 'category', categoryName: destinationCategory, dashboardRow: 11 },
    { ...item, category: destinationCategory, name: 'Flour' },
  ] });
  assert.equal(prepared.ok, true);
  fixture.edit(destinationCategory, 8, 4, 0);
  fixture.formula(destinationCategory, 10, 0, '=""');
  const { revision } = fixture.post({ action: 'read' });
  const move = { ...item, type: 'moveItem', destinationCategory, destinationRowIndex: 9 };
  const variants = [
    { destinationCategory: 'Spices' }, { destinationCategory: 'Other data' }, { rowIndex: 8 },
    { destinationRowIndex: 6 }, { destinationRowIndex: 7 }, { destinationRowIndex: 8 },
    { destinationRowIndex: 10 }, { minLimit: 201 }, { unit: '' },
  ];
  for (const fields of variants) {
    const rejected = fixture.post({ action: 'commit', revision, requestId: 'stock_move_attempt_002', operations: [
      { ...move, ...fields },
    ] });
    assert.equal(rejected.code, 'invalid_request', JSON.stringify(fields));
  }
  assert.equal(fixture.updates, 2);
  assert.equal(fixture.query('Spices', 7, 0).userEnteredValue.stringValue, 'Pepper');
  assert.equal(fixture.query(destinationCategory, 7, 0).userEnteredValue.stringValue, 'Flour');
  assert.equal(fixture.query(destinationCategory, 8, 4).userEnteredValue.numberValue, 0);
  assert.equal(fixture.query(destinationCategory, 10, 0).userEnteredValue.formulaValue, '=""');
  assert.equal(fixture.query(destinationCategory, 9, 0)?.userEnteredValue, undefined);

  const moved = fixture.post({ action: 'commit', revision, requestId: 'stock_move_attempt_002', operations: [move] });
  assert.equal(moved.ok, true);
  assert.equal(fixture.post({ action: 'read' }).revision, moved.revision);
  assert.equal(fixture.query(destinationCategory, 9, 0).userEnteredValue.stringValue, 'Salt');
  assert.equal(fixture.hasTab(purchaseTab), false);
});

test('saves and removes substitute groups and priorities without changing category-sheet columns', () => {
  const fixture = workbook();
  fixture.setup();
  fixture.edit('Spices', 7, 9, 'Owner note in J');
  fixture.formula('Spices', 7, 10, '=2+3');
  const commit = (revision, requestId, ...operations) => fixture.post({ action: 'commit', revision, requestId, operations });
  const before = fixture.post({ action: 'read' });
  assert.equal(before.restockPlanningSupported, true);
  assert.deepEqual(before.substituteGroups, []);
  assert.equal(before.itemsByCategory.Spices[0].length, 9);
  assert.equal(fixture.hasTab(restockTab), false);
  const group = { type: 'saveGroup', id: groupId, name: '  Seasoning  ', create: true };
  const priority = { ...item, restockPriority: 'emergency', substituteGroupId: groupId };
  const alternative = { ...item, rowIndex: 8, name: 'Pepper', substituteGroupId: groupId };
  const ignored = { ...item, rowIndex: 9, name: 'Oregano', restockPriority: 'notRequired', substituteGroupId: otherGroupId };
  const saved = commit(before.revision, 'restock_options_setup', group, priority, alternative,
    { ...group, id: otherGroupId, name: 'Herbs' }, ignored);
  const current = fixture.post({ action: 'read' });
  assert.deepEqual(saved, { ok: true, revision: current.revision });
  assert.deepEqual(current.substituteGroups, [{ id: groupId, name: 'Seasoning' }, { id: otherGroupId, name: 'Herbs' }]);
  assert.deepEqual(current.itemsByCategory.Spices.slice(0, 3).map(row => row.slice(9)),
    [['emergency', groupId], ['normal', groupId], ['notRequired', otherGroupId]]);
  assert.equal(fixture.query('Spices', 7, 9).userEnteredValue.stringValue, 'Owner note in J');
  assert.equal(fixture.query('Spices', 7, 10).userEnteredValue.formulaValue, '=2+3');

  fixture.rename(restockTab, 'Managed restock preferences');
  const renamed = commit(current.revision, 'restock_options_update',
    { type: 'saveGroup', id: groupId, name: 'Spice alternatives' },
    { ...item, name: 'Sea salt' }, { type: 'stock', category: 'Spices', rowIndex: 7, newStock: 0 });
  const updated = fixture.post({ action: 'read' });
  assert.deepEqual(renamed, { ok: true, revision: updated.revision });
  assert.equal(updated.substituteGroups[0].name, 'Spice alternatives');
  assert.deepEqual(updated.itemsByCategory.Spices[0].slice(9), ['emergency', groupId]);

  const deleted = commit(renamed.revision, 'restock_options_delete', { type: 'deleteGroup', id: groupId });
  const after = fixture.post({ action: 'read' });
  assert.deepEqual(deleted, { ok: true, revision: after.revision });
  assert.deepEqual(after.substituteGroups, [{ id: otherGroupId, name: 'Herbs' }]);
  assert.deepEqual(after.itemsByCategory.Spices.slice(0, 3).map(row => row.slice(9)),
    [['emergency', null], [], ['notRequired', otherGroupId]]);
  assert.equal(after.itemsByCategory.Spices[0][4], 0);
  assert.equal(after.itemsByCategory.Spices[1][4], 50);
  assert.equal(fixture.query('Spices', 7, 5).userEnteredValue.formulaValue, '=IF(A7="","","OK")');
  assert.equal(commit(after.revision, 'restock_stale_group_rename', { type: 'saveGroup', id: groupId, name: 'Stale' }).code,
    'invalid_request');
});

test('changes restock settings without writing any inventory cells', () => {
  const fixture = workbook();
  fixture.setup();
  fixture.formula('Spices', 7, 4, '=SUM(50,20)');
  const { revision } = fixture.post({ action: 'read' });
  const plan = { type: 'setRestockSettings', category: 'Spices', rowIndex: 7 };
  const receipt = fixture.post({ action: 'commit', revision, requestId: 'restock_settings_only_001', operations: [
    { type: 'saveGroup', id: groupId, name: 'Seasoning', create: true },
    { ...plan, restockPriority: 'emergency', substituteGroupId: groupId },
    { ...plan, substituteGroupId: null },
  ] });
  const after = fixture.post({ action: 'read' });
  assert.deepEqual(receipt, { ok: true, revision: after.revision });
  assert.equal(fixture.query('Spices', 7, 4).userEnteredValue.formulaValue, '=SUM(50,20)');
  assert.deepEqual(after.itemsByCategory.Spices[0].slice(9), ['emergency', null]);
  const emptySlot = fixture.post({ action: 'commit', revision: after.revision,
    requestId: 'restock_settings_empty_001', operations: [{ ...plan, rowIndex: 8, restockPriority: 'normal' }] });
  assert.equal(emptySlot.code, 'invalid_request');
});

test('clears prior restock settings on slot reuse and carries them with an item move', () => {
  const fixture = workbook();
  fixture.setup();
  const commit = (revision, requestId, ...operations) => fixture.post({ action: 'commit', revision, requestId, operations });
  const before = fixture.post({ action: 'read' });
  const priority = { ...item, restockPriority: 'notRequired', substituteGroupId: groupId };
  const saved = commit(before.revision, 'restock_item_setup_001',
    { type: 'saveGroup', id: groupId, name: 'Seasoning', create: true },
    { type: 'category', categoryName: 'Pantry', dashboardRow: 11 }, priority,
    { ...priority, rowIndex: 8, name: 'Pepper' });
  const moved = commit(saved.revision, 'restock_item_move_001',
    { ...item, type: 'moveItem', name: 'Finishing salt', destinationCategory: 'Pantry', destinationRowIndex: 7 },
    { ...item, name: 'New item' });
  const afterMove = fixture.post({ action: 'read' });
  assert.deepEqual(moved, { ok: true, revision: afterMove.revision });
  assert.deepEqual(afterMove.itemsByCategory.Pantry[0].slice(9), ['notRequired', groupId]);
  assert.equal(afterMove.itemsByCategory.Spices[0].length, 9);

  const deleted = commit(moved.revision, 'restock_item_delete_001',
    { type: 'delete', category: 'Spices', rowIndex: 8 }, { ...item, rowIndex: 8, name: 'Pepper' },
    { ...item, category: 'Pantry', name: 'Finishing salt', substituteGroupId: null });
  const afterDelete = fixture.post({ action: 'read' });
  assert.deepEqual(deleted, { ok: true, revision: afterDelete.revision });
  assert.equal(afterDelete.itemsByCategory.Spices[1].length, 9);
  assert.deepEqual(afterDelete.itemsByCategory.Pantry[0].slice(9), ['notRequired', null]);

  fixture.edit('Pantry', 7, 0, 'Direct workbook replacement');
  const manual = fixture.post({ action: 'read' });
  assert.notEqual(manual.revision, deleted.revision);
  assert.equal(manual.itemsByCategory.Pantry[0].length, 9);
  const replaced = commit(manual.revision, 'restock_item_replaced_001',
    { ...item, category: 'Pantry', name: 'Direct workbook replacement' });
  assert.deepEqual(replaced, { ok: true, revision: fixture.post({ action: 'read' }).revision });
  assert.equal(fixture.post({ action: 'read' }).itemsByCategory.Pantry[0].length, 9);
});

test('validates substitute group creation, assignments, and names before writing', () => {
  const fixture = workbook();
  fixture.setup();
  const { revision } = fixture.post({ action: 'read' });
  const group = { type: 'saveGroup', id: groupId, name: 'Choices', create: true };
  const invalid = [
    [{ ...group, id: 'invalid' }],
    [{ ...group, name: ' '.repeat(10) }],
    [{ ...group, name: 'x'.repeat(81) }],
    [{ ...group, create: false }],
    [{ ...group, create: 'true' }],
    [group, { ...group, id: otherGroupId, name: 'cHOICES' }],
    [group, { ...group, name: 'Other choice' }],
    [{ ...item, restockPriority: null }],
    [{ ...item, substituteGroupId: groupId }],
    [{ type: 'deleteGroup', id: groupId }],
    [{ type: 'category', categoryName: restockTab, dashboardRow: 11 }],
  ];
  for (const operations of invalid) {
    const result = fixture.post({ action: 'commit', revision, requestId: 'restock_invalid_request', operations });
    assert.equal(result.code, 'invalid_request', JSON.stringify(operations));
  }
  assert.equal(fixture.updates, 1);
  assert.equal(fixture.hasTab(restockTab), false);

  fixture.rename('Other data', restockTab);
  fixture.edit(restockTab, 1, 0, 'Unrelated worksheet');
  const collision = fixture.post({ action: 'commit', revision, requestId: 'restock_invalid_request', operations: [group] });
  assert.equal(collision.code, 'invalid_request');
  assert.equal(fixture.query(restockTab, 1, 0).userEnteredValue.stringValue, 'Unrelated worksheet');
  assert.deepEqual(fixture.post({ action: 'read' }).substituteGroups, []);
});

test('records a selected restock and its real buying unit atomically, including retries', () => {
  const fixture = workbook();
  fixture.setup();
  const { revision } = fixture.post({ action: 'read' });
  const request = { action: 'commit', requestId: 'restock_with_purchase_001', revision, operations: [
    { type: 'saveGroup', id: groupId, name: 'Spices', create: true },
    { ...item, name: 'Pepper', currentStock: 5, restockPriority: 'emergency', substituteGroupId: groupId },
    { ...item, rowIndex: 8, name: 'Salt', currentStock: 5, substituteGroupId: groupId },
    { type: 'purchase', purchase: { ...purchase, quantity: 2, unit: 'box' } },
    { type: 'stock', category: 'Spices', rowIndex: 7, newStock: 105 },
  ] };
  fixture.rejectWrite = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  assert.equal(fixture.hasTab(restockTab), false);
  assert.equal(fixture.hasTab(purchaseTab), false);
  assert.equal(fixture.post({ action: 'read' }).revision, revision);

  fixture.loseReply = true;
  assert.equal(fixture.post(request).code, 'unavailable');
  const after = fixture.post({ action: 'read' });
  assert.deepEqual(after.purchases, [{ ...purchase, quantity: 2, unit: 'box' }]);
  assert.equal(after.itemsByCategory.Spices[0][1], 'g');
  assert.equal(after.itemsByCategory.Spices[0][4], 105);
  assert.equal(after.itemsByCategory.Spices[1][4], 5);
  assert.deepEqual(after.itemsByCategory.Spices[0].slice(9), ['emergency', groupId]);
  assert.deepEqual(after.itemsByCategory.Spices[1].slice(9), ['normal', groupId]);
  assert.deepEqual(fixture.post(request), { ok: true, revision: after.revision });
  assert.equal(fixture.updates, 2);
});
