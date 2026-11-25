import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ConnectedSheet,
  DashboardKPIs,
  CategorySummary,
  InventoryItem,
  LowStockItem,
  UserSettings,
  UserAccount,
} from '../types';
import {
  INITIAL_MOCK_CATEGORIES,
  INITIAL_MOCK_ITEMS,
  INITIAL_MOCK_KPIS,
  INITIAL_MOCK_LOW_STOCK,
} from '../constants/mockData';

const KEYS = {
  ACTIVE_SHEET_ID: '@kitchen_inventory_active_sheet_id',
  SAVED_SHEETS: '@kitchen_inventory_saved_sheets',
  USER_SETTINGS: '@kitchen_inventory_settings',
  USER_ACCOUNT: '@kitchen_inventory_account',
  SNAPSHOT_SHEET_ID: '@kitchen_inventory_snapshot_sheet_id',
  SNAPSHOT_KPIS: '@kitchen_inventory_snapshot_kpis',
  SNAPSHOT_CATEGORIES: '@kitchen_inventory_snapshot_categories',
  SNAPSHOT_ITEMS: '@kitchen_inventory_snapshot_items',
  SNAPSHOT_LOW_STOCK: '@kitchen_inventory_snapshot_low_stock',
  OFFLINE_QUEUE: '@kitchen_inventory_offline_queue',
};

export interface OfflineQueuedUpdate {
  id: string;
  category: string;
  rowIndex: number;
  newStock: number;
  timestamp: number;
}

export const StorageService = {
  async getActiveSheetId(): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(KEYS.ACTIVE_SHEET_ID);
    } catch {
      return null;
    }
  },

  async setActiveSheetId(sheetId: string | null): Promise<void> {
    try {
      if (sheetId) {
        await AsyncStorage.setItem(KEYS.ACTIVE_SHEET_ID, sheetId);
      } else {
        await AsyncStorage.removeItem(KEYS.ACTIVE_SHEET_ID);
      }
    } catch (e) {
      console.error('Failed to set active sheet ID', e);
    }
  },

  async getSavedSheets(): Promise<ConnectedSheet[]> {
    try {
      const data = await AsyncStorage.getItem(KEYS.SAVED_SHEETS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  async saveSheet(sheet: ConnectedSheet): Promise<ConnectedSheet[]> {
    try {
      const existing = await this.getSavedSheets();
      const index = existing.findIndex(s => s.id === sheet.id);
      let updated: ConnectedSheet[];
      if (index >= 0) {
        updated = [...existing];
        updated[index] = sheet;
      } else {
        updated = [...existing, sheet];
      }
      await AsyncStorage.setItem(KEYS.SAVED_SHEETS, JSON.stringify(updated));
      return updated;
    } catch (e) {
      console.error('Failed to save sheet', e);
      return [];
    }
  },

  async removeSheet(sheetId: string): Promise<ConnectedSheet[]> {
    try {
      const existing = await this.getSavedSheets();
      const updated = existing.filter(s => s.id !== sheetId);
      await AsyncStorage.setItem(KEYS.SAVED_SHEETS, JSON.stringify(updated));
      const active = await this.getActiveSheetId();
      if (active === sheetId) {
        await this.setActiveSheetId(updated.length > 0 ? updated[0].id : null);
      }
      return updated;
    } catch (e) {
      console.error('Failed to remove sheet', e);
      return [];
    }
  },

  async getUserSettings(): Promise<UserSettings> {
    const defaultSettings: UserSettings = {
      lowStockAlerts: true,
      overstockAlerts: true,
      dailyDigest: true,
      dailyDigestTime: '09:00',
      activeSheetId: null,
      sheets: [],
      isDemoMode: false,
      customGoogleClientId: '',
      defaultScriptUrl: '',
    };
    try {
      const data = await AsyncStorage.getItem(KEYS.USER_SETTINGS);
      if (!data) return defaultSettings;
      return { ...defaultSettings, ...JSON.parse(data) };
    } catch {
      return defaultSettings;
    }
  },

  async saveUserSettings(settings: Partial<UserSettings>): Promise<UserSettings> {
    try {
      const current = await this.getUserSettings();
      const updated = { ...current, ...settings };
      await AsyncStorage.setItem(KEYS.USER_SETTINGS, JSON.stringify(updated));
      return updated;
    } catch (e) {
      console.error('Failed to save user settings', e);
      return await this.getUserSettings();
    }
  },

  async getUserAccount(): Promise<UserAccount | null> {
    try {
      const data = await AsyncStorage.getItem(KEYS.USER_ACCOUNT);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  },

  async saveUserAccount(account: UserAccount | null): Promise<void> {
    try {
      if (account) {
        await AsyncStorage.setItem(KEYS.USER_ACCOUNT, JSON.stringify(account));
      } else {
        await AsyncStorage.removeItem(KEYS.USER_ACCOUNT);
      }
    } catch (e) {
      console.error('Failed to save account', e);
    }
  },

  // Snapshot cache for offline resilience (scoped by sheetId)
  async saveSnapshot(
    kpis: DashboardKPIs,
    categories: CategorySummary[],
    itemsByCategory: Record<string, InventoryItem[]>,
    lowStock: LowStockItem[],
    sheetId?: string
  ): Promise<void> {
    try {
      const writes: Promise<void>[] = [
        AsyncStorage.setItem(KEYS.SNAPSHOT_KPIS, JSON.stringify(kpis)),
        AsyncStorage.setItem(KEYS.SNAPSHOT_CATEGORIES, JSON.stringify(categories)),
        AsyncStorage.setItem(KEYS.SNAPSHOT_ITEMS, JSON.stringify(itemsByCategory)),
        AsyncStorage.setItem(KEYS.SNAPSHOT_LOW_STOCK, JSON.stringify(lowStock)),
      ];
      if (sheetId) {
        writes.push(AsyncStorage.setItem(KEYS.SNAPSHOT_SHEET_ID, sheetId));
      }
      await Promise.all(writes);
    } catch (e) {
      console.error('Failed to save offline snapshot', e);
    }
  },

  async getSnapshot(sheetId?: string): Promise<{
    kpis: DashboardKPIs;
    categories: CategorySummary[];
    itemsByCategory: Record<string, InventoryItem[]>;
    lowStock: LowStockItem[];
  }> {
    const emptySnapshot = {
      kpis: { totalItems: 0, optimal: 0, belowMin: 0, aboveMax: 0 },
      categories: [],
      itemsByCategory: {},
      lowStock: [],
    };
    const isRealSheet = Boolean(sheetId && sheetId !== 'demo-kitchen-sheet-12345');

    try {
      const [storedSheetId, kpisStr, catStr, itemsStr, lowStr] = await Promise.all([
        AsyncStorage.getItem(KEYS.SNAPSHOT_SHEET_ID),
        AsyncStorage.getItem(KEYS.SNAPSHOT_KPIS),
        AsyncStorage.getItem(KEYS.SNAPSHOT_CATEGORIES),
        AsyncStorage.getItem(KEYS.SNAPSHOT_ITEMS),
        AsyncStorage.getItem(KEYS.SNAPSHOT_LOW_STOCK),
      ]);

      // Never return mock data or another sheet's snapshot for a real connected Google Sheet
      if (isRealSheet && storedSheetId !== sheetId) {
        return emptySnapshot;
      }

      if (isRealSheet) {
        return {
          kpis: kpisStr ? JSON.parse(kpisStr) : emptySnapshot.kpis,
          categories: catStr ? JSON.parse(catStr) : [],
          itemsByCategory: itemsStr ? JSON.parse(itemsStr) : {},
          lowStock: lowStr ? JSON.parse(lowStr) : [],
        };
      }

      return {
        kpis: kpisStr ? JSON.parse(kpisStr) : INITIAL_MOCK_KPIS,
        categories: catStr ? JSON.parse(catStr) : INITIAL_MOCK_CATEGORIES,
        itemsByCategory: itemsStr ? JSON.parse(itemsStr) : INITIAL_MOCK_ITEMS,
        lowStock: lowStr ? JSON.parse(lowStr) : INITIAL_MOCK_LOW_STOCK,
      };
    } catch {
      if (isRealSheet) {
        return emptySnapshot;
      }
      return {
        kpis: INITIAL_MOCK_KPIS,
        categories: INITIAL_MOCK_CATEGORIES,
        itemsByCategory: INITIAL_MOCK_ITEMS,
        lowStock: INITIAL_MOCK_LOW_STOCK,
      };
    }
  },

  // Offline queue for mutations performed while disconnected
  async enqueueOfflineUpdate(update: Omit<OfflineQueuedUpdate, 'id' | 'timestamp'>): Promise<void> {
    try {
      const current = await this.getOfflineQueue();
      const item: OfflineQueuedUpdate = {
        ...update,
        id: `${update.category}_${update.rowIndex}_${Date.now()}`,
        timestamp: Date.now(),
      };
      await AsyncStorage.setItem(KEYS.OFFLINE_QUEUE, JSON.stringify([...current, item]));
    } catch (e) {
      console.error('Failed to enqueue offline update', e);
    }
  },

  async getOfflineQueue(): Promise<OfflineQueuedUpdate[]> {
    try {
      const data = await AsyncStorage.getItem(KEYS.OFFLINE_QUEUE);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  async clearOfflineQueue(): Promise<void> {
    try {
      await AsyncStorage.removeItem(KEYS.OFFLINE_QUEUE);
    } catch (e) {
      console.error('Failed to clear offline queue', e);
    }
  },
};
