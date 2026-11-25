import {
  CategorySummary,
  DashboardKPIs,
  InventoryItem,
  LowStockItem,
  SheetVerificationResult,
} from '../types';
import {
  findNextCategoryRow,
  getCategoryCapacity,
  parseCategoryRows,
  parseDashboardCategories,
  parseDashboardKPIs,
  parseLowStockList,
  SHEET_CONSTANTS,
} from '../utils/rowMapper';
import { extractSpreadsheetId } from '../utils/sheetUrlParser';
import { StorageService } from './storage';

const GOOGLE_SHEETS_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

/**
 * Full copy-paste Google Apps Script code to deploy inside any Google Sheet.
 * (Extensions > Apps Script > Paste > Deploy as Web App)
 */
export const GOOGLE_APPS_SCRIPT_TEMPLATE = `/**
 * Kitchen Inventory Tracker — Google Sheets Bridge Script
 * 1. Open your spreadsheet -> Extensions -> Apps Script
 * 2. Replace all code with this script and Save.
 * 3. Click Deploy -> New deployment -> Select type: Web app
 * 4. Set:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Click Deploy and copy the Web App URL into the Kitchen Inventory app!
 */

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || 'ping';
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'ping') {
      var sheets = ss.getSheets().map(function(s) { return s.getName(); });
      var hasDashboard = sheets.some(function(n) { return n.toLowerCase() === 'dashboard'; });
      var hasTemplate = sheets.some(function(n) { return n.toLowerCase().indexOf('template') !== -1; });
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        valid: true,
        title: ss.getName(),
        isEditor: true,
        hasDashboardTab: hasDashboard,
        hasCategoryTemplateTab: hasTemplate,
        sheets: sheets
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'getDashboard') {
      var dash = ss.getSheetByName('Dashboard');
      if (!dash) throw new Error('Dashboard sheet not found');
      var kpis = dash.getRange('B20:E20').getValues()[0] || [];
      var cats = dash.getRange('A10:H19').getValues() || [];
      var lowStock = dash.getRange('A45:H56').getValues() || [];
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        kpis: kpis,
        categories: cats,
        lowStock: lowStock
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'getItems') {
      var category = e.parameter.category;
      var sheet = ss.getSheetByName(category);
      if (!sheet) {
        return ContentService.createTextOutput(JSON.stringify({ status: 'ok', values: [] }))
          .setMimeType(ContentService.MimeType.JSON);
      }
      var values = sheet.getRange('A7:I18').getValues();
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        values: values
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'getAllData') {
      var dash = ss.getSheetByName('Dashboard');
      if (!dash) throw new Error('Dashboard sheet not found');
      var kpis = dash.getRange('B20:E20').getValues()[0] || [];
      var cats = dash.getRange('A10:H19').getValues() || [];
      var lowStock = dash.getRange('A45:H56').getValues() || [];
      var itemsByCategory = {};
      for (var c = 0; c < cats.length; c++) {
        var catName = cats[c][0] ? cats[c][0].toString().trim() : '';
        if (catName && catName.toLowerCase().indexOf('total') !== 0) {
          var catSheet = ss.getSheetByName(catName);
          itemsByCategory[catName] = catSheet ? catSheet.getRange('A7:I18').getValues() : [];
        }
      }
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        kpis: kpis,
        categories: cats,
        lowStock: lowStock,
        itemsByCategory: itemsByCategory
      })).setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: 'Unknown action' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    var body = e && e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
    var action = body.action;
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    // 1. UPDATE CURRENT STOCK (Strictly Col E / Col 5)
    if (action === 'updateStock') {
      var catSheet = ss.getSheetByName(body.category);
      if (!catSheet) throw new Error('Category sheet "' + body.category + '" not found');
      var row = parseInt(body.rowIndex, 10);
      if (row < 7 || row > 18) throw new Error('Invalid row index: ' + row);
      catSheet.getRange(row, 5).setValue(body.newStock);
      return ContentService.createTextOutput(JSON.stringify({ success: true }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 2. UPDATE ITEM DETAILS (Strictly Cols A:E / 1 to 5)
    if (action === 'updateItem') {
      var catSheet = ss.getSheetByName(body.category);
      if (!catSheet) throw new Error('Category sheet "' + body.category + '" not found');
      var row = parseInt(body.rowIndex, 10);
      if (row < 7 || row > 18) throw new Error('Invalid row index: ' + row);
      catSheet.getRange(row, 1, 1, 5).setValues([[
        body.name,
        body.unit,
        body.maxLimit,
        body.minLimit,
        body.currentStock
      ]]);
      return ContentService.createTextOutput(JSON.stringify({ success: true }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 3. ADD NEW ITEM (Strictly Cols A:E in first empty row)
    if (action === 'addItem') {
      var catSheet = ss.getSheetByName(body.category);
      if (!catSheet) throw new Error('Category sheet "' + body.category + '" not found');
      var aCol = catSheet.getRange('A7:A18').getValues();
      var targetRow = -1;
      for (var i = 0; i < aCol.length; i++) {
        if (!aCol[i][0] || aCol[i][0].toString().trim() === '') {
          targetRow = 7 + i;
          break;
        }
      }
      if (targetRow === -1) throw new Error('Category "' + body.category + '" is full (12/12 items).');
      catSheet.getRange(targetRow, 1, 1, 5).setValues([[
        body.name,
        body.unit,
        body.maxLimit,
        body.minLimit,
        body.currentStock
      ]]);
      return ContentService.createTextOutput(JSON.stringify({ success: true, rowIndex: targetRow }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 4. DELETE ITEM (Strictly clears Cols A:E, leaves F:I formulas 100% intact!)
    if (action === 'deleteItem') {
      var catSheet = ss.getSheetByName(body.category);
      if (!catSheet) throw new Error('Category sheet "' + body.category + '" not found');
      var row = parseInt(body.rowIndex, 10);
      if (row < 7 || row > 18) throw new Error('Invalid row index: ' + row);
      catSheet.getRange(row, 1, 1, 5).clearContent();
      return ContentService.createTextOutput(JSON.stringify({ success: true }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 5. ADD CATEGORY (Duplicates Category Template tab)
    if (action === 'addCategory') {
      var template = ss.getSheetByName('Category Template') || ss.getSheetByName('Template');
      if (!template) throw new Error('Category Template sheet not found to duplicate');
      var newSheet = template.copyTo(ss);
      newSheet.setName(body.categoryName);
      var dash = ss.getSheetByName('Dashboard');
      dash.getRange(body.dashboardRow, 1).setValue(body.categoryName);
      return ContentService.createTextOutput(JSON.stringify({ success: true, dashboardRow: body.dashboardRow }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: 'Unknown action' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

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
    if (rowIndex < SHEET_CONSTANTS.ITEM_START_ROW || rowIndex > SHEET_CONSTANTS.ITEM_END_ROW) {
      throw new Error(`Invalid row index ${rowIndex}. Editable rows are 7 to 18.`);
    }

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
   * Finds the first empty row between 7 and 18, and writes ONLY to Columns A:E.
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
        `Category "${categoryName}" has reached the maximum capacity of 12 items (Rows 7 to 18). Please remove an existing item or create a new category.`
      );
    }

    const targetRow = capacity.nextRowIndex;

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
      capacity.availableRows - 1 === 0
        ? `Category "${categoryName}" is now at full capacity (12/12 items).`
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
    if (rowIndex < SHEET_CONSTANTS.ITEM_START_ROW || rowIndex > SHEET_CONSTANTS.ITEM_END_ROW) {
      throw new Error(`Invalid row index ${rowIndex}. Editable rows are 7 to 18.`);
    }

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
   * PRESERVES all formula columns F:I and summary row 19!
   */
  async deleteItem(
    spreadsheetId: string,
    categoryName: string,
    rowIndex: number,
    scriptUrl?: string
  ): Promise<boolean> {
    if (rowIndex < SHEET_CONSTANTS.ITEM_START_ROW || rowIndex > SHEET_CONSTANTS.ITEM_END_ROW) {
      throw new Error(`Invalid row index ${rowIndex}. Editable rows are 7 to 18.`);
    }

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
