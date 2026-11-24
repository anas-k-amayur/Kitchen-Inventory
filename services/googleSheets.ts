import {
  CategoryCapacity,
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
import {
  INITIAL_MOCK_CATEGORIES,
  INITIAL_MOCK_ITEMS,
  INITIAL_MOCK_KPIS,
  INITIAL_MOCK_LOW_STOCK,
} from '../constants/mockData';

const GOOGLE_SHEETS_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

export class GoogleSheetsService {
  private accessToken: string | null = null;
  private onTokenRefreshNeeded?: () => Promise<string | null>;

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

  private async fetchWithAuth(url: string, options: RequestInit = {}): Promise<Response> {
    const headers = new Headers(options.headers || {});
    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }
    headers.set('Content-Type', 'application/json');

    let response = await fetch(url, { ...options, headers });

    // Handle expired token with auto-refresh retry
    if (response.status === 401 && this.onTokenRefreshNeeded) {
      const newToken = await this.onTokenRefreshNeeded();
      if (newToken) {
        this.accessToken = newToken;
        headers.set('Authorization', `Bearer ${newToken}`);
        response = await fetch(url, { ...options, headers });
      }
    }

    return response;
  }

  /**
   * Verifies that the sheet exists, is accessible, contains Dashboard and Category Template tabs,
   * and tests for Editor access.
   */
  async verifySheet(rawUrlOrId: string): Promise<SheetVerificationResult> {
    const spreadsheetId = extractSpreadsheetId(rawUrlOrId);
    if (!spreadsheetId) {
      return {
        valid: false,
        errorMessage: 'Invalid Google Sheet link or ID format. Please check the URL and try again.',
      };
    }

    // If no access token (e.g. testing in demo or offline mode)
    if (!this.accessToken) {
      return {
        valid: true,
        title: 'Home Kitchen Inventory (Demo)',
        isEditor: true,
        hasDashboardTab: true,
        hasCategoryTemplateTab: true,
      };
    }

    try {
      // 1. Get spreadsheet metadata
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
          errorMessage: 'Access denied. Please ensure the sheet is shared with your signed-in Google account with Editor permissions.',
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
          errorMessage: 'The connected spreadsheet does not contain a "Dashboard" tab matching the Kitchen Inventory schema.',
        };
      }

      // Check Editor permissions by doing an append dry-run or testing Drive capabilities
      let isEditor = true;
      try {
        // Test write ability by writing to an innocuous location or checking drive permission
        const driveRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${spreadsheetId}?fields=capabilities/canEdit`,
          {
            headers: { Authorization: `Bearer ${this.accessToken}` },
          }
        );
        if (driveRes.ok) {
          const driveData = await driveRes.json();
          if (driveData.capabilities && driveData.capabilities.canEdit === false) {
            isEditor = false;
          }
        }
      } catch {
        // If drive permissions check fails, assume true unless sheets write fails
      }

      return {
        valid: true,
        title,
        isEditor,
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
   * Fetches Dashboard KPIs, Category Summaries, and Low Stock List
   */
  async fetchDashboardData(spreadsheetId: string): Promise<{
    kpis: DashboardKPIs;
    categories: CategorySummary[];
    lowStock: LowStockItem[];
  }> {
    // If running in demo mode or without token, return mock data
    if (!this.accessToken) {
      return {
        kpis: INITIAL_MOCK_KPIS,
        categories: INITIAL_MOCK_CATEGORIES,
        lowStock: INITIAL_MOCK_LOW_STOCK,
      };
    }

    try {
      const ranges = [
        'Dashboard!B20:E20', // KPIs
        'Dashboard!A10:H19', // Categories
        'Dashboard!A45:H56', // Low Stock list
      ];
      const url = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values:batchGet?${ranges
        .map(r => `ranges=${encodeURIComponent(r)}`)
        .join('&')}`;

      const res = await this.fetchWithAuth(url);
      if (!res.ok) {
        throw new Error(`Failed to load dashboard data (${res.status})`);
      }

      const data = await res.json();
      const valueRanges = data.valueRanges || [];

      const kpiRows = valueRanges[0]?.values?.[0] || [];
      const categoryRows = valueRanges[1]?.values || [];
      const lowStockRows = valueRanges[2]?.values || [];

      const kpis = parseDashboardKPIs(kpiRows);
      const categories = parseDashboardCategories(categoryRows);
      const lowStock = parseLowStockList(lowStockRows);

      return { kpis, categories, lowStock };
    } catch (error) {
      console.warn('Google Sheets API error, falling back to cached snapshot:', error);
      const snapshot = await StorageService.getSnapshot();
      return {
        kpis: snapshot.kpis,
        categories: snapshot.categories,
        lowStock: snapshot.lowStock,
      };
    }
  }

  /**
   * Fetches items for a specific category tab (Rows 7 to 18, Cols A:I)
   */
  async fetchCategoryItems(spreadsheetId: string, categoryName: string): Promise<InventoryItem[]> {
    if (!this.accessToken) {
      return INITIAL_MOCK_ITEMS[categoryName] || [];
    }

    try {
      const range = `${categoryName}!A7:I18`;
      const url = `${GOOGLE_SHEETS_BASE_URL}/${spreadsheetId}/values/${encodeURIComponent(range)}`;

      const res = await this.fetchWithAuth(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch category items for ${categoryName}`);
      }

      const data = await res.json();
      const rawRows = data.values || [];
      return parseCategoryRows(categoryName, rawRows);
    } catch (error) {
      console.warn(`Error fetching items for category ${categoryName}:`, error);
      const snapshot = await StorageService.getSnapshot();
      return snapshot.itemsByCategory[categoryName] || [];
    }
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
    newStock: number
  ): Promise<boolean> {
    if (rowIndex < SHEET_CONSTANTS.ITEM_START_ROW || rowIndex > SHEET_CONSTANTS.ITEM_END_ROW) {
      throw new Error(`Invalid row index ${rowIndex}. Editable rows are 7 to 18.`);
    }

    if (!this.accessToken) {
      // Mock mode: update in memory/snapshot
      const snapshot = await StorageService.getSnapshot();
      const items = snapshot.itemsByCategory[categoryName] || [];
      const target = items.find(it => it.rowIndex === rowIndex);
      if (target) {
        target.currentStock = newStock;
        await StorageService.saveSnapshot(
          snapshot.kpis,
          snapshot.categories,
          snapshot.itemsByCategory,
          snapshot.lowStock
        );
      }
      return true;
    }

    try {
      // Range is strictly category!E{rowIndex}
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
    } catch (err) {
      // If offline or network error, queue mutation
      await StorageService.enqueueOfflineUpdate({
        category: categoryName,
        rowIndex,
        newStock,
      });
      throw err;
    }
  }

  /**
   * Restock item: sets Current Available Stock (Col E) to maxLimit (or custom restocked quantity)
   */
  async markRestocked(
    spreadsheetId: string,
    categoryName: string,
    rowIndex: number,
    restockToStock: number
  ): Promise<boolean> {
    return this.updateCurrentStock(spreadsheetId, categoryName, rowIndex, restockToStock);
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
    }
  ): Promise<{ success: boolean; rowIndex: number; capacityWarning?: string }> {
    // 1. Fetch current items to find next available row
    const currentItems = await this.fetchCategoryItems(spreadsheetId, categoryName);
    const capacity = getCategoryCapacity(categoryName, currentItems);

    if (capacity.isFull || !capacity.nextRowIndex) {
      throw new Error(
        `Category "${categoryName}" has reached the maximum capacity of 12 items (Rows 7 to 18). Please remove an existing item or create a new category.`
      );
    }

    const targetRow = capacity.nextRowIndex;

    if (!this.accessToken) {
      // Mock mode
      const newItem: InventoryItem = {
        id: `${categoryName}_${targetRow}`,
        category: categoryName,
        rowIndex: targetRow,
        name: itemData.name,
        unit: itemData.unit,
        maxLimit: itemData.maxLimit,
        minLimit: itemData.minLimit,
        currentStock: itemData.currentStock,
        stockStatus: itemData.currentStock < itemData.minLimit ? 'Below Min' : (itemData.currentStock > itemData.maxLimit ? 'Above Max' : 'OK'),
        restockQty: itemData.currentStock < itemData.minLimit ? (itemData.maxLimit - itemData.currentStock) : 0,
        percentOfMax: itemData.maxLimit > 0 ? (itemData.currentStock / itemData.maxLimit) : 0,
      };
      const snapshot = await StorageService.getSnapshot();
      if (!snapshot.itemsByCategory[categoryName]) {
        snapshot.itemsByCategory[categoryName] = [];
      }
      snapshot.itemsByCategory[categoryName].push(newItem);
      await StorageService.saveSnapshot(snapshot.kpis, snapshot.categories, snapshot.itemsByCategory, snapshot.lowStock);
      return { success: true, rowIndex: targetRow };
    }

    // Write strictly to Cols A:E in that target row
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

    const warning = capacity.availableRows - 1 === 0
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
    }
  ): Promise<boolean> {
    if (rowIndex < SHEET_CONSTANTS.ITEM_START_ROW || rowIndex > SHEET_CONSTANTS.ITEM_END_ROW) {
      throw new Error(`Invalid row index ${rowIndex}. Editable rows are 7 to 18.`);
    }

    if (!this.accessToken) {
      const snapshot = await StorageService.getSnapshot();
      const list = snapshot.itemsByCategory[categoryName] || [];
      const item = list.find(it => it.rowIndex === rowIndex);
      if (item) {
        item.name = itemData.name;
        item.unit = itemData.unit;
        item.maxLimit = itemData.maxLimit;
        item.minLimit = itemData.minLimit;
        item.currentStock = itemData.currentStock;
        await StorageService.saveSnapshot(snapshot.kpis, snapshot.categories, snapshot.itemsByCategory, snapshot.lowStock);
      }
      return true;
    }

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

  /**
   * Adds a new category:
   * 1. Uses batchUpdate duplicateSheet request to copy 'Category Template'
   * 2. Renames duplicated sheet to the new category name
   * 3. Writes new category name into next blank row in Dashboard!A10:A19
   */
  async addCategory(
    spreadsheetId: string,
    newCategoryName: string
  ): Promise<{ success: boolean; dashboardRow: number }> {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      throw new Error('Category name cannot be empty.');
    }

    // 1. Get dashboard categories to find next available slot in A10:A19
    const dashboardData = await this.fetchDashboardData(spreadsheetId);
    const targetDashboardRow = findNextCategoryRow(dashboardData.categories);

    if (!targetDashboardRow) {
      throw new Error(
        'Maximum categories reached (10 categories in Dashboard!A10:A19). No free slots available.'
      );
    }

    if (!this.accessToken) {
      // Mock mode
      const snapshot = await StorageService.getSnapshot();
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
      await StorageService.saveSnapshot(snapshot.kpis, snapshot.categories, snapshot.itemsByCategory, snapshot.lowStock);
      return { success: true, dashboardRow: targetDashboardRow };
    }

    // 2. Fetch sheet list to get sheetId for 'Category Template'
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

    // 3. Duplicate and rename sheet via batchUpdate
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
      throw new Error(err.error?.message || `Failed to duplicate template tab (${duplicateRes.status})`);
    }

    // 4. Register new category name in Dashboard!A{targetDashboardRow}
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
}

export const sheetsService = new GoogleSheetsService();
