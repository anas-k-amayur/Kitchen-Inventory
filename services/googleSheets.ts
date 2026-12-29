import {
  CategorySummary,
  ConnectedSheet,
  DashboardKPIs,
  InventoryItem,
  LowStockItem,
  SheetVerificationResult,
  StockPurchase,
  SubstituteGroup,
} from '../types';
import { isSubstituteGroupId, isSubstituteGroupName } from '../utils/restockMetadata';
import {
  findNextCategoryRow,
  getCategoryCapacity,
  parseCategoryRows,
  parseDashboardCategories,
  parseDashboardKPIs,
  parseLowStockList,
  SHEET_CONSTANTS,
} from '../utils/rowMapper';
import { buildSheetWebUrl, extractSpreadsheetId } from '../utils/sheetUrlParser';
import { recomputeDerivedSummaries } from '../utils/syncConflict';
import {
  isStockEndpoint,
  isStockSpreadsheetId,
  parseStockConnectionLink,
  readStockCredential,
  saveStockCredential,
} from './stockConnection';
import { StorageService } from './storage';

const GOOGLE_SHEETS_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

export function isGoogleAppsScriptUrl(url: string): boolean {
  return /script\.google\.com\/macros\/s\/[a-zA-Z0-9-_]+/i.test(url);
}

function buildAppsScriptGetUrl(baseUrl: string, params: Record<string, string>): string {
  const sep = baseUrl.includes('?') ? '&' : '?';
  const query = Object.entries({ ...params, _t: String(Date.now()) })
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return `${baseUrl}${sep}${query}`;
}

export interface FullSheetDownloadResult {
  kpis: DashboardKPIs;
  categories: CategorySummary[];
  lowStock: LowStockItem[];
  itemsByCategory: Record<string, InventoryItem[]>;
  purchases?: StockPurchase[];
  purchaseHistorySupported?: boolean;
  purchaseEditingSupported?: boolean;
  purchaseUnitAndDeleteSupported?: boolean;
  itemMoveSupported?: boolean;
  categoryItemLimit?: number;
  substituteGroups?: SubstituteGroup[];
  restockPlanningSupported?: boolean;
}

interface StockRemoteSnapshot extends FullSheetDownloadResult {
  revision: string;
  spreadsheetId: string;
  title: string;
}

export class StockConnectionError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'StockConnectionError';
  }
}

interface StockResponse {
  ok?: unknown;
  revision?: unknown;
  code?: unknown;
  message?: unknown;
  spreadsheetId?: unknown;
  title?: unknown;
  kpis?: unknown;
  categories?: unknown;
  lowStock?: unknown;
  itemsByCategory?: unknown;
  purchases?: unknown;
  purchaseEditingSupported?: unknown;
  purchaseUnitAndDeleteSupported?: unknown;
  itemMoveSupported?: unknown;
  categoryItemLimit?: unknown;
  substituteGroups?: unknown;
  restockPlanningSupported?: unknown;
}

const CONNECTION_REJECTED = 'The connection link is invalid or has been revoked. Ask the spreadsheet owner for the current link.';
const PURCHASE_UPGRADE_REQUIRED = 'Ask the spreadsheet owner to update the kitchen Apps Script deployment, then retry syncing purchase changes.';
const MOVE_UPGRADE_REQUIRED = 'Ask the spreadsheet owner to update the kitchen Apps Script deployment, then retry moving the item.';
const RESTOCK_UPGRADE_REQUIRED = 'Ask the spreadsheet owner to update the kitchen Apps Script deployment, then refresh to use restock priorities and substitute groups.';
const LEGACY_STOCK_TARGET_ERROR = 'The update must target an inventory category and a row from 7 to 18.';
const LEGACY_PURCHASE_UNIT_ERROR = 'The purchase item name or unit no longer matches the selected inventory row.';

// Only the private sync endpoint can expand a category. Direct writes on
// legacy workbooks must stop before the original totals row.
function assertItemRow(rowIndex: number, legacyConnection: boolean) {
  const { ITEM_START_ROW, ITEM_END_ROW, LEGACY_ITEM_END_ROW } = SHEET_CONSTANTS;
  if (!Number.isInteger(rowIndex) || rowIndex < ITEM_START_ROW || rowIndex > ITEM_END_ROW) {
    throw new Error(`Invalid row index ${rowIndex}. Editable rows are ${ITEM_START_ROW} to ${ITEM_END_ROW}.`);
  }
  if (legacyConnection && rowIndex > LEGACY_ITEM_END_ROW) {
    throw new Error(`Invalid row index ${rowIndex}. Use the updated private connection for larger categories.`);
  }
}

function parseStockPurchases(value: unknown): StockPurchase[] | undefined {
  if (value === undefined) return undefined;
  const invalid = () => new StockConnectionError('unavailable', 'The spreadsheet returned invalid purchase history.');
  if (!Array.isArray(value)) throw invalid();

  const ids = new Set<string>();
  return value.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw invalid();
    const { id, category, rowIndex, name, unit, purchasedAt, quantity, price, place } = entry as Partial<StockPurchase>;
    if (typeof id !== 'string' || !id || ids.has(id) || typeof category !== 'string' ||
      typeof rowIndex !== 'number' || !Number.isInteger(rowIndex) ||
      (rowIndex !== 0 && (rowIndex < SHEET_CONSTANTS.ITEM_START_ROW || rowIndex > SHEET_CONSTANTS.ITEM_END_ROW)) ||
      typeof name !== 'string' || typeof unit !== 'string' || typeof purchasedAt !== 'string' ||
      !Number.isFinite(Date.parse(purchasedAt)) || typeof quantity !== 'number' || !Number.isFinite(quantity) ||
      quantity <= 0 || typeof price !== 'number' || !Number.isFinite(price) || price < 0 || typeof place !== 'string') {
      throw invalid();
    }
    ids.add(id);
    return { id, category, rowIndex, name, unit, purchasedAt, quantity, price, place };
  });
}

function parseSubstituteGroups(value: unknown): SubstituteGroup[] {
  const invalid = () => new StockConnectionError('unavailable', 'The spreadsheet returned invalid substitute groups.');
  if (!Array.isArray(value)) throw invalid();

  const ids = new Set<string>();
  const names = new Set<string>();
  return value.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw invalid();
    const { id, name } = entry as Partial<SubstituteGroup>;
    if (!isSubstituteGroupId(id) || !isSubstituteGroupName(name) || ids.has(id) || names.has(name.toLowerCase())) {
      throw invalid();
    }
    ids.add(id);
    names.add(name.toLowerCase());
    return { id, name };
  });
}

export class GoogleSheetsService {
  private accessToken: string | null = null;
  private onTokenRefreshNeeded?: () => Promise<string | null>;
  // Remembers older Apps Script deployments that don't have getAllData yet
  private legacyScriptUrls = new Set<string>();

  constructor(
    accessToken: string | null = null,
    onTokenRefreshNeeded?: () => Promise<string | null>
  ) {
    this.accessToken = accessToken;
    this.onTokenRefreshNeeded = onTokenRefreshNeeded;
  }

  setAccessToken(token: string | null) {
    this.accessToken = token;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  async connectStockSheet(connectionLink: string, label: string): Promise<ConnectedSheet> {
    const parsed = parseStockConnectionLink(connectionLink);
    if (!parsed) {
      throw new StockConnectionError('invalid_request', 'Paste the full private connection link from the spreadsheet owner.');
    }
    const { endpoint, token } = parsed;
    const snapshot = await this.readStockEndpoint(endpoint, token);
    try {
      await saveStockCredential(snapshot.spreadsheetId, endpoint, token);
    } catch {
      throw new StockConnectionError('unavailable', 'This device could not securely save the connection. Use the Android or iOS app.');
    }

    return {
      id: snapshot.spreadsheetId,
      title: snapshot.title,
      label: label.trim() || snapshot.title,
      url: buildSheetWebUrl(snapshot.spreadsheetId),
      scriptUrl: endpoint,
      secureSync: true,
      lastSynced: new Date().toISOString(),
      isEditor: true,
    };
  }

  async readStockSnapshot(sheet: ConnectedSheet): Promise<StockRemoteSnapshot> {
    const { endpoint, token } = await this.stockAccess(sheet);
    const snapshot = await this.readStockEndpoint(endpoint, token);
    if (snapshot.spreadsheetId !== sheet.id) {
      throw new StockConnectionError('unauthorized', 'The connection now points to another spreadsheet. Reconnect to continue.');
    }
    return snapshot;
  }

  async commitStockOperations(
    sheet: ConnectedSheet,
    revision: string,
    requestId: string,
    operations: readonly object[]
  ): Promise<{ revision: string }> {
    const { endpoint, token } = await this.stockAccess(sheet);
    const changesPurchaseUnit = operations.some(operation => 'type' in operation &&
      operation.type === 'editPurchase' && 'unit' in operation && operation.unit !== undefined);
    const changesRestockPlan = operations.some(operation => 'type' in operation &&
      (operation.type === 'saveGroup' || operation.type === 'deleteGroup' ||
        operation.type === 'setRestockSettings' ||
        ((operation.type === 'item' || operation.type === 'moveItem') &&
          (('restockPriority' in operation && operation.restockPriority !== undefined) ||
            ('substituteGroupId' in operation && operation.substituteGroupId !== undefined)))));
    if (changesPurchaseUnit || changesRestockPlan) {
      // Earlier deployments can accept a write while ignoring fields they do not support.
      const current = await this.stockRequest(endpoint, token, { action: 'read' });
      if (current.spreadsheetId !== sheet.id) {
        throw new StockConnectionError('unauthorized', 'The connection now points to another spreadsheet. Reconnect to continue.');
      }
      if (changesPurchaseUnit && current.purchaseUnitAndDeleteSupported !== true) {
        throw new StockConnectionError('upgrade_required', PURCHASE_UPGRADE_REQUIRED);
      }
      if (changesRestockPlan && current.restockPlanningSupported !== true) {
        throw new StockConnectionError('upgrade_required', RESTOCK_UPGRADE_REQUIRED);
      }
    }
    try {
      const response = await this.stockRequest(endpoint, token, {
        action: 'commit',
        revision,
        requestId,
        operations,
      });
      return { revision: this.stockRevision(response) };
    } catch (error) {
      if (error instanceof StockConnectionError && error.code === 'invalid_request' &&
        error.message === 'The stock operation is unknown.' &&
        operations.some(operation => 'type' in operation && operation.type === 'moveItem')) {
        throw new StockConnectionError('upgrade_required', MOVE_UPGRADE_REQUIRED);
      }
      if (error instanceof StockConnectionError && error.code === 'invalid_request' &&
        (error.message === 'The stock operation is unknown.' ||
          (operations.length === 1 && error.message === LEGACY_STOCK_TARGET_ERROR)) &&
        operations.some(operation => 'type' in operation &&
          (operation.type === 'purchase' || operation.type === 'editPurchase' || operation.type === 'deletePurchase'))) {
        throw new StockConnectionError('upgrade_required', PURCHASE_UPGRADE_REQUIRED);
      }
      if (error instanceof StockConnectionError && error.code === 'invalid_request' &&
        error.message === LEGACY_PURCHASE_UNIT_ERROR &&
        operations.some(operation => 'type' in operation && operation.type === 'purchase')) {
        throw new StockConnectionError('upgrade_required', PURCHASE_UPGRADE_REQUIRED);
      }
      throw error;
    }
  }

  private async stockAccess(sheet: ConnectedSheet): Promise<{ endpoint: string; token: string }> {
    const endpoint = sheet.scriptUrl;
    if (!isStockEndpoint(endpoint)) {
      throw new StockConnectionError('unauthorized', CONNECTION_REJECTED);
    }
    const token = await readStockCredential(sheet);
    if (!token) throw new StockConnectionError('unauthorized', CONNECTION_REJECTED);
    return { endpoint, token };
  }

  private async readStockEndpoint(endpoint: string, token: string): Promise<StockRemoteSnapshot> {
    const response = await this.stockRequest(endpoint, token, { action: 'read' });
    const { spreadsheetId, title, kpis, categories, lowStock, itemsByCategory } = response;
    if (!isStockSpreadsheetId(spreadsheetId) || typeof title !== 'string' ||
      !Array.isArray(kpis) || !Array.isArray(categories) || !Array.isArray(lowStock) ||
      !itemsByCategory || typeof itemsByCategory !== 'object' || Array.isArray(itemsByCategory)) {
      throw new StockConnectionError('unavailable', 'The spreadsheet returned an invalid inventory.');
    }
    const parsedCategories = parseDashboardCategories(categories);
    const restockPlanningSupported = response.restockPlanningSupported === true;
    const substituteGroups = restockPlanningSupported ? parseSubstituteGroups(response.substituteGroups) : [];
    const rawItems = itemsByCategory as Record<string, unknown>;
    const itemEntries = parsedCategories.map(({ category }) => {
      const rows = rawItems[category];
      if (!Array.isArray(rows)) {
        throw new StockConnectionError('unavailable', 'The spreadsheet returned an invalid category.');
      }
      return [category, parseCategoryRows(category, rows, restockPlanningSupported)] as const;
    });
    const purchases = parseStockPurchases(response.purchases);
    const inventory = Object.fromEntries(itemEntries);
    const categoryItemLimit = typeof response.categoryItemLimit === 'number' ? response.categoryItemLimit : undefined;
    // Dashboard formulas may still use fixed ranges and a 12-row low stock preview.
    const summaries = categoryItemLimit !== undefined
      ? recomputeDerivedSummaries(parsedCategories, inventory)
      : { kpis: parseDashboardKPIs(kpis), categories: parsedCategories, lowStock: parseLowStockList(lowStock) };
    return {
      spreadsheetId,
      title,
      revision: this.stockRevision(response),
      ...summaries,
      categoryItemLimit,
      itemsByCategory: inventory,
      purchaseHistorySupported: purchases !== undefined,
      purchaseEditingSupported: response.purchaseEditingSupported === true,
      purchaseUnitAndDeleteSupported: response.purchaseUnitAndDeleteSupported === true,
      itemMoveSupported: response.itemMoveSupported === true,
      substituteGroups,
      restockPlanningSupported,
      ...(purchases ? { purchases } : {}),
    };
  }

  private stockRevision(response: StockResponse): string {
    if (typeof response.revision !== 'string' || !/^[a-f0-9]{64}$/.test(response.revision)) {
      throw new StockConnectionError('unavailable', 'The spreadsheet returned an invalid revision.');
    }
    return response.revision;
  }

  private async stockRequest(
    endpoint: string,
    token: string,
    payload: Record<string, unknown>
  ): Promise<StockResponse> {
    if (!isStockEndpoint(endpoint)) {
      throw new StockConnectionError('unauthorized', CONNECTION_REJECTED);
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ ...payload, token }),
        redirect: 'follow',
        signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) {
        throw new StockConnectionError('unauthorized', CONNECTION_REJECTED);
      }
      if (!response.ok) {
        throw new StockConnectionError('unavailable', 'The kitchen spreadsheet is currently unavailable.');
      }
      const data: StockResponse = await response.json();
      if (data?.ok !== true) {
        const code = typeof data?.code === 'string' ? data.code : 'unavailable';
        const message = code === 'unauthorized' ? CONNECTION_REJECTED :
          (typeof data?.message === 'string' ? data.message : 'The spreadsheet rejected the request.');
        throw new StockConnectionError(code, message.split(token).join('[redacted]'));
      }
      return data;
    } catch (error) {
      if (error instanceof StockConnectionError) throw error;
      const message = controller.signal.aborted
        ? 'The kitchen spreadsheet took too long to respond.'
        : 'The kitchen spreadsheet could not be reached.';
      throw new StockConnectionError('unavailable', message);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async fetchWithAuth(url: string, options: RequestInit = {}): Promise<Response> {
    const headers = new Headers(options.headers || {});
    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }
    headers.set('Content-Type', 'application/json');
    headers.set('Cache-Control', 'no-cache');
    headers.set('Pragma', 'no-cache');

    let response = await fetch(url, { ...options, headers, cache: 'no-store' });

    // Handle expired token with auto-refresh retry
    if (response.status === 401 && this.onTokenRefreshNeeded) {
      const newToken = await this.onTokenRefreshNeeded();
      if (newToken) {
        this.accessToken = newToken;
        headers.set('Authorization', `Bearer ${newToken}`);
        response = await fetch(url, { ...options, headers, cache: 'no-store' });
      }
    }

    return response;
  }

  private async fetchAppsScriptGet(scriptUrl: string, params: Record<string, string>): Promise<any> {
    const url = buildAppsScriptGetUrl(scriptUrl, params);
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
      redirect: 'follow',
    });
    if (!res.ok) {
      throw new Error(`Apps Script returned status ${res.status}.`);
    }
    return res.json();
  }

  private async postToAppsScript(scriptUrl: string, payload: Record<string, unknown>): Promise<any> {
    const res = await fetch(scriptUrl, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`Apps Script request failed (${res.status}).`);
    }
    const data = await res.json();
    if (data.status === 'error' || data.success === false) {
      throw new Error(data.message || 'Apps Script returned an error.');
    }
    return data;
  }

  /**
   * Verifies that the sheet exists, is accessible, contains Dashboard and Category Template tabs,
   * and tests for Editor access. Supports both Google Apps Script Web App and Google Sheets API v4.
   */
  async verifySheet(rawUrlOrId: string, scriptUrl?: string): Promise<SheetVerificationResult> {
    const input = rawUrlOrId.trim();

    // 1. Direct Google Apps Script Web App URL verification
    const effectiveScriptUrl = isGoogleAppsScriptUrl(input) ? input : scriptUrl;
    if (effectiveScriptUrl) {
      try {
        const data = await this.fetchAppsScriptGet(effectiveScriptUrl, { action: 'ping' });
        if (data.status === 'ok') {
          return {
            valid: true,
            title: data.title || 'Kitchen Inventory Sheet',
            isEditor: data.isEditor ?? true,
            hasDashboardTab: data.hasDashboardTab ?? true,
            hasCategoryTemplateTab: data.hasCategoryTemplateTab ?? true,
          };
        }
        return {
          valid: false,
          errorMessage: data.message || 'Apps Script returned an error during connection test.',
        };
      } catch (err: any) {
        return {
          valid: false,
          errorMessage: `Could not connect to Apps Script Web App: ${err?.message || 'Network error'}`,
        };
      }
    }

    // 2. Google Sheets API v4 verification
    const spreadsheetId = extractSpreadsheetId(input);
    if (!spreadsheetId) {
      return {
        valid: false,
        errorMessage: 'Invalid Google Sheet link or ID format. Please check the URL and try again.',
      };
    }

    // If no access token and no scriptUrl
    if (!this.accessToken) {
      return {
        valid: false,
        errorMessage:
          'No active Google connection found. Please sign in with Google or enter your Google Apps Script Webhook URL for live sync.',
      };
    }

    try {
      const res = await this.fetchWithAuth(
        `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}?fields=properties.title,sheets.properties(sheetId,title)`
      );

      if (res.status === 404) {
        return {
          valid: false,
          errorMessage: 'Spreadsheet not found. Please verify the link.',
        };
      }

      if (res.status === 403) {
        return {
          valid: false,
          errorMessage:
            'Access denied. Please ensure the sheet is shared with your signed-in Google account with Editor permissions.',
        };
      }

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        return {
          valid: false,
          errorMessage: errorData.error?.message || `Failed to access spreadsheet (${res.status})`,
        };
      }

      const data = await res.json();
      const title: string = data.properties?.title || 'Kitchen Inventory';
      const sheets: { properties: { sheetId: number; title: string } }[] = data.sheets || [];

      const sheetTitles = sheets.map(s => s.properties.title);
      const hasDashboard = sheetTitles.some(t => t.toLowerCase() === 'dashboard');
      const hasTemplate = sheetTitles.some(t =>
        t.toLowerCase().includes('category template') || t.toLowerCase().includes('template')
      );

      if (!hasDashboard) {
        return {
          valid: false,
          title,
          hasDashboardTab: false,
          errorMessage:
            'The connected spreadsheet does not contain a "Dashboard" tab matching the Kitchen Inventory schema.',
        };
      }

      return {
        valid: true,
        title,
        isEditor: true,
        hasDashboardTab: hasDashboard,
        hasCategoryTemplateTab: hasTemplate,
      };
    } catch (err: any) {
      return {
        valid: false,
        errorMessage: err?.message || 'Network error while connecting to Google Sheets.',
      };
    }
  }

  /**
   * Downloads the ENTIRE live spreadsheet (Dashboard KPIs, Categories, Low Stock, and all Category tabs)
   * without falling back to stale snapshots. Throws if network/API fails so callers know live data wasn't reached.
   */
  async fetchFullSheetData(
    spreadsheetId: string,
    scriptUrl?: string,
    knownCategoryNames?: string[]
  ): Promise<FullSheetDownloadResult> {
    // 1. Google Apps Script Web App
    if (scriptUrl) {
      if (!this.legacyScriptUrls.has(scriptUrl)) {
        const allData = await this.fetchAppsScriptGet(scriptUrl, { action: 'getAllData' });
        if (allData.status === 'ok') {
          const kpis = parseDashboardKPIs(allData.kpis || []);
          const categories = parseDashboardCategories(allData.categories || []);
          const lowStock = parseLowStockList(allData.lowStock || []);
          const itemsByCategory: Record<string, InventoryItem[]> = {};
          const rawMap = allData.itemsByCategory || {};

          for (const cat of categories) {
            itemsByCategory[cat.category] = parseCategoryRows(
              cat.category,
              rawMap[cat.category] || []
            );
          }

          return { kpis, categories, lowStock, itemsByCategory };
        }
        if (typeof allData.message === 'string' && allData.message.includes('Unknown action')) {
          // Deployed script uses the legacy endpoints (getDashboard + getItems)
          this.legacyScriptUrls.add(scriptUrl);
        } else {
          throw new Error(allData.message || 'Failed to download spreadsheet via Apps Script.');
        }
      }

      // Legacy Apps Script path: fetch Dashboard then fetch all categories in parallel
      const dashData = await this.fetchAppsScriptGet(scriptUrl, { action: 'getDashboard' });
      if (dashData.status !== 'ok') {
        throw new Error(dashData.message || 'Failed to load Dashboard from Apps Script.');
      }

      const kpis = parseDashboardKPIs(dashData.kpis || []);
      const categories = parseDashboardCategories(dashData.categories || []);
      const lowStock = parseLowStockList(dashData.lowStock || []);

      const entries = await Promise.all(
        categories.map(async cat => {
          const catRes = await this.fetchAppsScriptGet(scriptUrl, {
            action: 'getItems',
            category: cat.category,
          });
          if (catRes.status !== 'ok') {
            throw new Error(catRes.message || `Failed to load items for ${cat.category}`);
          }
          return [cat.category, parseCategoryRows(cat.category, catRes.values || [])] as const;
        })
      );

      const itemsByCategory: Record<string, InventoryItem[]> = {};
      for (const [catName, items] of entries) {
        itemsByCategory[catName] = items;
      }

      return { kpis, categories, lowStock, itemsByCategory };
    }

    // 2. Google Sheets API v4 (single or dual batchGet)
    if (this.accessToken) {
      const baseRanges = [
        'Dashboard!B20:E20', // 0: KPIs
        'Dashboard!A10:H19', // 1: Categories
        'Dashboard!A45:H56', // 2: Low Stock
      ];
      const preRequestedCats = (knownCategoryNames || []).filter(Boolean);
      const allRanges = [
        ...baseRanges,
        ...preRequestedCats.map(c => `${c}!A7:I18`),
      ];

      const url = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values:batchGet?${allRanges
        .map(r => `ranges=${encodeURIComponent(r)}`)
        .join('&')}`;

      const res = await this.fetchWithAuth(url);
      if (!res.ok) {
        if (res.status === 401) {
          throw new Error('Google Sign-In session expired. Please sign in again.');
        }
        throw new Error(`Failed to download spreadsheet (${res.status}).`);
      }

      const data = await res.json();
      const valueRanges = data.valueRanges || [];

      const kpis = parseDashboardKPIs(valueRanges[0]?.values?.[0] || []);
      const categories = parseDashboardCategories(valueRanges[1]?.values || []);
      const lowStock = parseLowStockList(valueRanges[2]?.values || []);

      const itemsByCategory: Record<string, InventoryItem[]> = {};
      const fetchedSet = new Set<string>();

      preRequestedCats.forEach((catName, idx) => {
        if (categories.some(c => c.category === catName)) {
          itemsByCategory[catName] = parseCategoryRows(
            catName,
            valueRanges[3 + idx]?.values || []
          );
          fetchedSet.add(catName);
        }
      });

      const missingCats = categories
        .map(c => c.category)
        .filter(name => !fetchedSet.has(name));

      if (missingCats.length > 0) {
        const missingRanges = missingCats.map(c => `${c}!A7:I18`);
        const missingUrl = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values:batchGet?${missingRanges
          .map(r => `ranges=${encodeURIComponent(r)}`)
          .join('&')}`;
        const missingRes = await this.fetchWithAuth(missingUrl);
        if (!missingRes.ok) {
          throw new Error(`Failed to fetch category tabs (${missingRes.status}).`);
        }
        const missingData = await missingRes.json();
        const missingValueRanges = missingData.valueRanges || [];
        missingCats.forEach((catName, idx) => {
          itemsByCategory[catName] = parseCategoryRows(
            catName,
            missingValueRanges[idx]?.values || []
          );
        });
      }

      return { kpis, categories, lowStock, itemsByCategory };
    }

    throw new Error('No active Google Sheet connection configured.');
  }

  /**
   * Fetches Dashboard KPIs, Category Summaries, and Low Stock List
   */
  async fetchDashboardData(
    spreadsheetId: string,
    scriptUrl?: string
  ): Promise<{
    kpis: DashboardKPIs;
    categories: CategorySummary[];
    lowStock: LowStockItem[];
  }> {
    if (scriptUrl) {
      try {
        const data = await this.fetchAppsScriptGet(scriptUrl, { action: 'getDashboard' });
        if (data.status === 'ok') {
          return {
            kpis: parseDashboardKPIs(data.kpis || []),
            categories: parseDashboardCategories(data.categories || []),
            lowStock: parseLowStockList(data.lowStock || []),
          };
        }
      } catch (err) {
        console.warn('Apps Script fetchDashboardData error, falling back:', err);
      }
    }

    if (this.accessToken) {
      try {
        const ranges = [
          'Dashboard!B20:E20',
          'Dashboard!A10:H19',
          'Dashboard!A45:H56',
        ];
        const url = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values:batchGet?${ranges
          .map(r => `ranges=${encodeURIComponent(r)}`)
          .join('&')}`;

        const res = await this.fetchWithAuth(url);
        if (res.ok) {
          const data = await res.json();
          const valueRanges = data.valueRanges || [];
          return {
            kpis: parseDashboardKPIs(valueRanges[0]?.values?.[0] || []),
            categories: parseDashboardCategories(valueRanges[1]?.values || []),
            lowStock: parseLowStockList(valueRanges[2]?.values || []),
          };
        }
      } catch (error) {
        console.warn('Google Sheets API error, falling back to cached snapshot:', error);
      }
    }

    const snapshot = await StorageService.getSnapshot(spreadsheetId);
    return {
      kpis: snapshot.kpis,
      categories: snapshot.categories,
      lowStock: snapshot.lowStock,
    };
  }

  /**
   * Fetches items for a specific category tab (Rows 7 to 18, Cols A:I)
   */
  async fetchCategoryItems(
    spreadsheetId: string,
    categoryName: string,
    scriptUrl?: string
  ): Promise<InventoryItem[]> {
    if (scriptUrl) {
      try {
        const data = await this.fetchAppsScriptGet(scriptUrl, {
          action: 'getItems',
          category: categoryName,
        });
        if (data.status === 'ok') {
          return parseCategoryRows(categoryName, data.values || []);
        }
      } catch (err) {
        console.warn(`Apps script fetchCategoryItems error for ${categoryName}:`, err);
      }
    }

    if (this.accessToken) {
      try {
        const range = `${categoryName}!A7:I18`;
        const url = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values/${encodeURIComponent(range)}`;
        const res = await this.fetchWithAuth(url);
        if (res.ok) {
          const data = await res.json();
          return parseCategoryRows(categoryName, data.values || []);
        }
      } catch (error) {
        console.warn(`Error fetching items for category ${categoryName}:`, error);
      }
    }

    const snapshot = await StorageService.getSnapshot(spreadsheetId);
    return snapshot.itemsByCategory[categoryName] || [];
  }

  /**
   * Fast 1-tap stock update:
   * Writes ONLY to Col E (Current Available Stock) for the specified row.
   * PRESERVES all other columns and formulas!
   */
  async updateCurrentStock(
    spreadsheetId: string,
    categoryName: string,
    rowIndex: number,
    newStock: number,
    scriptUrl?: string
  ): Promise<boolean> {
    assertItemRow(rowIndex, Boolean(this.accessToken || scriptUrl));

    if (scriptUrl) {
      await this.postToAppsScript(scriptUrl, {
        action: 'updateStock',
        category: categoryName,
        rowIndex,
        newStock,
      });
      return true;
    }

    if (this.accessToken) {
      const range = `${categoryName}!E${rowIndex}`;
      const url = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values/${encodeURIComponent(
        range
      )}?valueInputOption=USER_ENTERED`;

      const res = await this.fetchWithAuth(url, {
        method: 'PUT',
        body: JSON.stringify({
          range,
          majorDimension: 'ROWS',
          values: [[newStock]],
        }),
      });

      if (!res.ok) {
        if (res.status === 403) {
          throw new Error('Write permission denied. The connected Google Sheet is view-only for your account.');
        }
        throw new Error(`Failed to update stock (${res.status})`);
      }

      return true;
    }

    // Mock mode: update in memory/snapshot
    const snapshot = await StorageService.getSnapshot(spreadsheetId);
    const items = snapshot.itemsByCategory[categoryName] || [];
    const target = items.find(it => it.rowIndex === rowIndex);
    if (target) {
      target.currentStock = newStock;
      await StorageService.saveSnapshot(
        snapshot.kpis,
        snapshot.categories,
        snapshot.itemsByCategory,
        snapshot.lowStock,
        spreadsheetId
      );
    }
    return true;
  }

  /**
   * Adds a new item to the category tab.
   * Finds the first empty item row and writes ONLY to Columns A:E.
   * NEVER overwrites formula columns F:I!
   */
  async addItem(
    spreadsheetId: string,
    categoryName: string,
    itemData: {
      name: string;
      unit: string;
      maxLimit: number;
      minLimit: number;
      currentStock: number;
    },
    scriptUrl?: string
  ): Promise<{ success: boolean; rowIndex: number; capacityWarning?: string }> {
    if (scriptUrl) {
      const data = await this.postToAppsScript(scriptUrl, {
        action: 'addItem',
        category: categoryName,
        ...itemData,
      });
      return { success: true, rowIndex: data.rowIndex };
    }

    const currentItems = await this.fetchCategoryItems(spreadsheetId, categoryName, scriptUrl);
    const capacity = getCategoryCapacity(categoryName, currentItems);

    if (capacity.isFull || !capacity.nextRowIndex) {
      throw new Error(
        `Category "${categoryName}" is full. Choose another category.`
      );
    }

    const targetRow = capacity.nextRowIndex;
    assertItemRow(targetRow, Boolean(this.accessToken));

    if (!this.accessToken) {
      const newItem: InventoryItem = {
        id: `${categoryName}_${targetRow}`,
        category: categoryName,
        rowIndex: targetRow,
        name: itemData.name,
        unit: itemData.unit,
        maxLimit: itemData.maxLimit,
        minLimit: itemData.minLimit,
        currentStock: itemData.currentStock,
        stockStatus:
          itemData.currentStock < itemData.minLimit
            ? 'Below Min'
            : itemData.currentStock > itemData.maxLimit
            ? 'Above Max'
            : 'OK',
        restockQty:
          itemData.currentStock < itemData.minLimit ? itemData.maxLimit - itemData.currentStock : 0,
        percentOfMax: itemData.maxLimit > 0 ? itemData.currentStock / itemData.maxLimit : 0,
      };
      const snapshot = await StorageService.getSnapshot(spreadsheetId);
      if (!snapshot.itemsByCategory[categoryName]) {
        snapshot.itemsByCategory[categoryName] = [];
      }
      snapshot.itemsByCategory[categoryName].push(newItem);
      await StorageService.saveSnapshot(
        snapshot.kpis,
        snapshot.categories,
        snapshot.itemsByCategory,
        snapshot.lowStock,
        spreadsheetId
      );
      return { success: true, rowIndex: targetRow };
    }

    const range = `${categoryName}!A${targetRow}:E${targetRow}`;
    const url = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values/${encodeURIComponent(
      range
    )}?valueInputOption=USER_ENTERED`;

    const res = await this.fetchWithAuth(url, {
      method: 'PUT',
      body: JSON.stringify({
        range,
        majorDimension: 'ROWS',
        values: [
          [
            itemData.name,
            itemData.unit,
            itemData.maxLimit,
            itemData.minLimit,
            itemData.currentStock,
          ],
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`Failed to add item (${res.status})`);
    }

    const warning =
      targetRow === SHEET_CONSTANTS.LEGACY_ITEM_END_ROW
        ? `Use the updated private connection to add more items to "${categoryName}".`
        : undefined;

    return {
      success: true,
      rowIndex: targetRow,
      capacityWarning: warning,
    };
  }

  /**
   * Updates an existing item's details (Name, Unit, Limits, Stock).
   * Writes ONLY to Columns A:E for that row.
   */
  async updateItem(
    spreadsheetId: string,
    categoryName: string,
    rowIndex: number,
    itemData: {
      name: string;
      unit: string;
      maxLimit: number;
      minLimit: number;
      currentStock: number;
    },
    scriptUrl?: string
  ): Promise<boolean> {
    assertItemRow(rowIndex, Boolean(this.accessToken || scriptUrl));

    if (scriptUrl) {
      await this.postToAppsScript(scriptUrl, {
        action: 'updateItem',
        category: categoryName,
        rowIndex,
        ...itemData,
      });
      return true;
    }

    if (this.accessToken) {
      const range = `${categoryName}!A${rowIndex}:E${rowIndex}`;
      const url = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values/${encodeURIComponent(
        range
      )}?valueInputOption=USER_ENTERED`;

      const res = await this.fetchWithAuth(url, {
        method: 'PUT',
        body: JSON.stringify({
          range,
          majorDimension: 'ROWS',
          values: [
            [
              itemData.name,
              itemData.unit,
              itemData.maxLimit,
              itemData.minLimit,
              itemData.currentStock,
            ],
          ],
        }),
      });

      if (!res.ok) {
        throw new Error(`Failed to update item (${res.status})`);
      }

      return true;
    }

    const snapshot = await StorageService.getSnapshot(spreadsheetId);
    const list = snapshot.itemsByCategory[categoryName] || [];
    const item = list.find(it => it.rowIndex === rowIndex);
    if (item) {
      item.name = itemData.name;
      item.unit = itemData.unit;
      item.maxLimit = itemData.maxLimit;
      item.minLimit = itemData.minLimit;
      item.currentStock = itemData.currentStock;
      await StorageService.saveSnapshot(
        snapshot.kpis,
        snapshot.categories,
        snapshot.itemsByCategory,
        snapshot.lowStock,
        spreadsheetId
      );
    }
    return true;
  }

  /**
   * Deletes an item from the category tab.
   * Clears strictly Columns A:E for that row.
   * Preserves formula columns F:I and the category totals.
   */
  async deleteItem(
    spreadsheetId: string,
    categoryName: string,
    rowIndex: number,
    scriptUrl?: string
  ): Promise<boolean> {
    assertItemRow(rowIndex, Boolean(this.accessToken || scriptUrl));

    if (scriptUrl) {
      await this.postToAppsScript(scriptUrl, {
        action: 'deleteItem',
        category: categoryName,
        rowIndex,
      });
      return true;
    }

    if (this.accessToken) {
      const range = `${categoryName}!A${rowIndex}:E${rowIndex}`;
      const clearUrl = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values/${encodeURIComponent(
        range
      )}:clear`;

      let clearRes = await this.fetchWithAuth(clearUrl, {
        method: 'POST',
      });

      if (!clearRes.ok) {
        const putUrl = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values/${encodeURIComponent(
          range
        )}?valueInputOption=USER_ENTERED`;
        clearRes = await this.fetchWithAuth(putUrl, {
          method: 'PUT',
          body: JSON.stringify({
            range,
            majorDimension: 'ROWS',
            values: [['', '', '', '', '']],
          }),
        });
      }

      if (!clearRes.ok) {
        throw new Error(`Failed to delete item from Google Sheet (${clearRes.status})`);
      }

      return true;
    }

    const snapshot = await StorageService.getSnapshot(spreadsheetId);
    const list = snapshot.itemsByCategory[categoryName] || [];
    snapshot.itemsByCategory[categoryName] = list.filter(it => it.rowIndex !== rowIndex);
    await StorageService.saveSnapshot(
      snapshot.kpis,
      snapshot.categories,
      snapshot.itemsByCategory,
      snapshot.lowStock,
      spreadsheetId
    );
    return true;
  }

  /**
   * Adds a new category:
   * 1. Uses duplicateSheet to copy 'Category Template'
   * 2. Renames duplicated sheet to the new category name
   * 3. Writes new category name into next blank row in Dashboard!A10:A19
   */
  async addCategory(
    spreadsheetId: string,
    newCategoryName: string,
    scriptUrl?: string
  ): Promise<{ success: boolean; dashboardRow: number }> {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      throw new Error('Category name cannot be empty.');
    }

    const dashboardData = await this.fetchDashboardData(spreadsheetId, scriptUrl);
    const targetDashboardRow = findNextCategoryRow(dashboardData.categories);

    if (!targetDashboardRow) {
      throw new Error(
        'Maximum categories reached (10 categories in Dashboard!A10:A19). No free slots available.'
      );
    }

    if (scriptUrl) {
      const data = await this.postToAppsScript(scriptUrl, {
        action: 'addCategory',
        categoryName: trimmed,
        dashboardRow: targetDashboardRow,
      });
      return { success: true, dashboardRow: data.dashboardRow || targetDashboardRow };
    }

    if (this.accessToken) {
      const metaRes = await this.fetchWithAuth(
        `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}?fields=sheets(properties(sheetId,title))`
      );
      if (!metaRes.ok) {
        throw new Error('Failed to fetch spreadsheet metadata.');
      }

      const meta = await metaRes.json();
      const sheets: { properties: { sheetId: number; title: string } }[] = meta.sheets || [];

      const templateSheet = sheets.find(s => {
        const title = s.properties.title.toLowerCase();
        return title === 'category template' || title.includes('template');
      });

      if (!templateSheet) {
        throw new Error('Could not find "Category Template" sheet tab to duplicate.');
      }

      const duplicateRes = await this.fetchWithAuth(
        `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: [
              {
                duplicateSheet: {
                  sourceSheetId: templateSheet.properties.sheetId,
                  newSheetName: trimmed,
                },
              },
            ],
          }),
        }
      );

      if (!duplicateRes.ok) {
        const err = await duplicateRes.json().catch(() => ({}));
        throw new Error(
          err.error?.message || `Failed to duplicate template tab (${duplicateRes.status})`
        );
      }

      const writeUrl = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values/Dashboard!A${targetDashboardRow}?valueInputOption=USER_ENTERED`;
      const writeRes = await this.fetchWithAuth(writeUrl, {
        method: 'PUT',
        body: JSON.stringify({
          range: `Dashboard!A${targetDashboardRow}`,
          majorDimension: 'ROWS',
          values: [[trimmed]],
        }),
      });

      if (!writeRes.ok) {
        throw new Error('Duplicated sheet tab, but failed to link name on Dashboard tab.');
      }

      return {
        success: true,
        dashboardRow: targetDashboardRow,
      };
    }

    const snapshot = await StorageService.getSnapshot(spreadsheetId);
    snapshot.categories.push({
      category: trimmed,
      rowIndex: targetDashboardRow,
      totalItems: 0,
      okCount: 0,
      belowMinCount: 0,
      aboveMaxCount: 0,
      percentHealthy: 1.0,
      avgPercentOfMax: 0,
      categoryHealth: '—',
    });
    snapshot.itemsByCategory[trimmed] = [];
    await StorageService.saveSnapshot(
      snapshot.kpis,
      snapshot.categories,
      snapshot.itemsByCategory,
      snapshot.lowStock,
      spreadsheetId
    );
    return { success: true, dashboardRow: targetDashboardRow };
  }
}

export const sheetsService = new GoogleSheetsService();
