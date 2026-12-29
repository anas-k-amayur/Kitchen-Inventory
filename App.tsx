import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  AppState,
  AppStateStatus,
} from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import * as Clipboard from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import { Colors, Typography, BorderRadius, Spacing } from './constants/theme';
import {
  CategorySummary,
  ConnectedSheet,
  DashboardKPIs,
  InventoryItem,
  LowStockItem,
  RestockEntry,
  StockPurchase,
  SubstituteGroup,
  UserAccount,
  UserSettings,
} from './types';
import { Header } from './components/Header';
import type { PurchaseDetails } from './components/PurchaseHistory';
import { DashboardScreen } from './screens/DashboardScreen';
import { InventoryScreen } from './screens/InventoryScreen';
import { ShoppingListScreen } from './screens/ShoppingListScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { ConnectSheetScreen } from './screens/ConnectSheetScreen';
import { AddEditItemModal } from './modals/AddEditItemModal';
import { AddCategoryModal } from './modals/AddCategoryModal';
import { ManageSubstituteGroupsModal } from './modals/ManageSubstituteGroupsModal';
import { sheetsService } from './services/googleSheets';
import { StorageService } from './services/storage';
import { AuthService } from './services/auth';
import { NotificationService } from './services/notifications';
import {
  INITIAL_MOCK_CATEGORIES,
  INITIAL_MOCK_ITEMS,
  INITIAL_MOCK_KPIS,
  INITIAL_MOCK_LOW_STOCK,
} from './constants/mockData';
import { StockOperation, StockSync, StockSyncState } from './services/stockSync';
import { findNextCategoryRow, getCategoryCapacity, SHEET_CONSTANTS } from './utils/rowMapper';
import { applyStockOperations } from './utils/stockMutations';
import { SheetSnapshotData } from './utils/syncConflict';
import { calculateRestockEntries } from './utils/restock';
import { clearInventoryWidget, publishInventoryWidget } from './services/inventoryWidget';
import { Ionicons } from '@expo/vector-icons';

type Tab = 'dashboard' | 'inventory' | 'shopping' | 'settings';
type ItemDetails = Pick<InventoryItem, 'name' | 'unit' | 'maxLimit' | 'minLimit' | 'currentStock'>;
type ItemRestockSettings = Pick<InventoryItem, 'restockPriority' | 'substituteGroupId'>;
const MAX_STOCK_VALUE = 999999999999999;
const NO_PURCHASES: readonly StockPurchase[] = [];
const RESTOCK_UPGRADE = 'Update the Google Sheets connection script and refresh to use restock priorities and substitute groups.';

function nextItemRow(base: SheetSnapshotData, category: string): number {
  const { nextRowIndex } = getCategoryCapacity(category, base.itemsByCategory[category]);
  if (nextRowIndex === undefined) throw new Error(`"${category}" is full. Choose another category.`);
  // Cached snapshots from older deployments have no advertised limit.
  const lastRow = base.categoryItemLimit === undefined
    ? SHEET_CONSTANTS.LEGACY_ITEM_END_ROW
    : SHEET_CONSTANTS.ITEM_START_ROW + base.categoryItemLimit - 1;
  if (nextRowIndex > lastRow) {
    throw new Error('Update the Google Sheets connection script and refresh the inventory to add more items to this category.');
  }
  return nextRowIndex;
}

function normalizeStockValue(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > MAX_STOCK_VALUE) {
    throw new Error('Enter a non-negative quantity within the spreadsheet range.');
  }
  return Number(value.toPrecision(15));
}

function normalizePurchaseDetails(details: PurchaseDetails): PurchaseDetails {
  const { purchasedAt } = details;
  const date = new Date(purchasedAt);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== purchasedAt) {
    throw new Error('Enter a valid purchase date.');
  }
  const quantity = normalizeStockValue(details.quantity);
  const price = normalizeStockValue(details.price);
  const place = details.place.trim();
  const unit = details.unit.trim();
  if (quantity <= 0) throw new Error('Enter a quantity greater than zero.');
  if (!place || place.length > 200 || /[\x00-\x1f\x7f]/.test(place)) {
    throw new Error('Enter a store or place using up to 200 characters.');
  }
  if (!unit || unit.length > 200 || /[\x00-\x1f\x7f]/.test(unit)) {
    throw new Error('Enter a buying unit using up to 200 characters.');
  }
  return { purchasedAt, quantity, price, place, unit };
}

function findUnchangedPurchase(base: SheetSnapshotData, expected: StockPurchase): StockPurchase {
  const current = base.purchases?.find(purchase => purchase.id === expected.id);
  if (!current || current.rowIndex <= 0 ||
      current.category !== expected.category || current.rowIndex !== expected.rowIndex ||
      current.purchasedAt !== expected.purchasedAt || current.quantity !== expected.quantity ||
      current.price !== expected.price || current.place !== expected.place || current.unit !== expected.unit) {
    throw new Error('This purchase has changed. Reopen its history before trying again.');
  }
  return current;
}

function sameItemDetails(item: InventoryItem, expected: ItemDetails): boolean {
  return item.name === expected.name && item.unit === expected.unit &&
    item.maxLimit === expected.maxLimit && item.minLimit === expected.minLimit &&
    item.currentStock === expected.currentStock;
}

function sameRestockSettings(a: ItemRestockSettings, b: ItemRestockSettings): boolean {
  return (a.restockPriority ?? 'normal') === (b.restockPriority ?? 'normal') &&
    (a.substituteGroupId ?? null) === (b.substituteGroupId ?? null);
}

const EMPTY_KPIS: DashboardKPIs = {
  totalItems: 0,
  optimal: 0,
  belowMin: 0,
  aboveMax: 0,
};

export default function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState('Downloading Kitchen Sheet...');
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [userSettings, setUserSettings] = useState<UserSettings>({
    lowStockAlerts: true,
    overstockAlerts: true,
    dailyDigest: true,
    dailyDigestTime: '09:00',
    activeSheetId: null,
    sheets: [],
    isDemoMode: false,
  });

  const [activeSheet, setActiveSheet] = useState<ConnectedSheet | null>(null);
  const [savedSheets, setSavedSheets] = useState<ConnectedSheet[]>([]);
  const [showConnectModal, setShowConnectModal] = useState(false);

  // Core Data — never pre-populated with mock items unless Demo Mode is active
  const [kpis, setKpis] = useState<DashboardKPIs>(EMPTY_KPIS);
  const [categories, setCategories] = useState<CategorySummary[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('Spices');
  const [itemsByCategory, setItemsByCategory] = useState<Record<string, InventoryItem[]>>({});
  const [purchases, setPurchases] = useState<readonly StockPurchase[]>(NO_PURCHASES);
  const [purchaseUpgradeRequired, setPurchaseUpgradeRequired] = useState(false);
  const [restockEntries, setRestockEntries] = useState<RestockEntry[]>([]);
  const [substituteGroups, setSubstituteGroups] = useState<SubstituteGroup[]>([]);
  const [notificationsReady, setNotificationsReady] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [lastSyncedTime, setLastSyncedTime] = useState('');
  const [syncState, setSyncState] = useState<StockSyncState | null>(null);
  const [connectionIssue, setConnectionIssue] = useState('');
  const [hasRecovery, setHasRecovery] = useState(false);

  // Modals
  const [addItemModalVisible, setAddItemModalVisible] = useState(false);
  const [addCategoryModalVisible, setAddCategoryModalVisible] = useState(false);
  const [manageGroupsVisible, setManageGroupsVisible] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);

  // Keep asynchronous results scoped to the active connection.
  const baselineSnapshotRef = useRef<SheetSnapshotData | null>(null);
  const isDemoModeRef = useRef<boolean>(false);
  const syncLockRef = useRef(false);
  const stockSyncRef = useRef<StockSync | null>(null);
  const remoteSyncRef = useRef<{ sync: StockSync; task: Promise<void> } | null>(null);
  const selectedCategoryRef = useRef<string>('Spices');
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  useEffect(() => {
    selectedCategoryRef.current = selectedCategory;
  }, [selectedCategory]);

  const applySnapshotState = (snapshot: SheetSnapshotData) => {
    baselineSnapshotRef.current = snapshot;
    setKpis(snapshot.kpis);
    setCategories(snapshot.categories);
    setItemsByCategory(snapshot.itemsByCategory);
    setPurchases(snapshot.purchases ?? NO_PURCHASES);
    setPurchaseUpgradeRequired(snapshot.purchaseHistorySupported === false);
    const groups = snapshot.substituteGroups ?? [];
    const restock = calculateRestockEntries(snapshot.itemsByCategory, groups);
    setSubstituteGroups(groups);
    setRestockEntries(restock);
    publishInventoryWidget(snapshot.categories, snapshot.itemsByCategory, restock);
    if (snapshot.categories.length > 0 &&
        !snapshot.categories.some(category => category.category === selectedCategoryRef.current)) {
      const firstCategory = snapshot.categories[0].category;
      selectedCategoryRef.current = firstCategory;
      setSelectedCategory(firstCategory);
    }
  };

  const applySyncState = (sync: StockSync, state: StockSyncState) => {
    if (stockSyncRef.current !== sync) return;
    applySnapshotState(state.snapshot);
    setSyncState(state);
    setConnectionIssue('');
    if (state.pending.length === 0) {
      setLastSyncedTime(new Date(state.snapshot.downloadedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }));
    }
  };

  const syncWithSheet = (sync: StockSync, manual = false): Promise<void> => {
    if (remoteSyncRef.current?.sync === sync) return remoteSyncRef.current.task;
    if (manual) setIsRefreshing(true);
    const task = (async () => {
      try {
        const cached = await sync.getState();
        if (cached?.pending.length) {
          await sync.flush();
        } else {
          await sync.refresh();
        }
        const latest = await sync.getState();
        if (latest) applySyncState(sync, latest);
      } catch (error: any) {
        if (stockSyncRef.current !== sync) return;
        const message = error?.message || 'The kitchen sheet could not be reached.';
        setConnectionIssue(message);
        if (manual) Alert.alert('Sync Failed', message);
      } finally {
        if (remoteSyncRef.current?.sync === sync) remoteSyncRef.current = null;
        if (manual && stockSyncRef.current === sync) setIsRefreshing(false);
      }
    })();
    remoteSyncRef.current = { sync, task };
    return task;
  };

  const resetConnectionView = () => {
    stockSyncRef.current = null;
    baselineSnapshotRef.current = null;
    clearInventoryWidget();
    setSyncState(null);
    setHasRecovery(false);
    setConnectionIssue('');
    setLastSyncedTime('');
    setIsRefreshing(false);
    setKpis(EMPTY_KPIS);
    setCategories([]);
    setItemsByCategory({});
    setPurchases(NO_PURCHASES);
    setPurchaseUpgradeRequired(false);
    setRestockEntries([]);
    setSubstituteGroups([]);
    setManageGroupsVisible(false);
    setAddItemModalVisible(false);
    setEditingItem(null);
  };

  const openSheet = async (sheet: ConnectedSheet) => {
    resetConnectionView();
    setActiveSheet(sheet);
    setShowConnectModal(!sheet.secureSync);
    if (!sheet.secureSync) return;

    const sync = new StockSync(sheet.id, {
      read: () => sheetsService.readStockSnapshot(sheet),
      commit: request => sheetsService.commitStockOperations(
        sheet, request.revision, request.requestId, request.operations
      ),
    });
    stockSyncRef.current = sync;
    const [cached, recovery] = await Promise.all([sync.getState(), sync.getRecovery()]);
    if (stockSyncRef.current !== sync) return;
    setHasRecovery(Boolean(recovery));
    if (cached) {
      applySyncState(sync, cached);
      void syncWithSheet(sync);
    } else {
      await syncWithSheet(sync);
    }
  };

  const refreshActiveSheet = () => {
    const sync = stockSyncRef.current;
    if (sync) void syncWithSheet(sync, true);
  };

  const loadDemoData = async () => {
    const demoSheet: ConnectedSheet = {
      id: 'demo-kitchen-sheet-12345',
      title: 'Home Kitchen Inventory (Demo)',
      url: 'https://docs.google.com/spreadsheets/d/demo-kitchen-sheet-12345/edit',
      label: 'Home Kitchen',
      lastSynced: 'Just now',
      isEditor: true,
    };
    resetConnectionView();
    isDemoModeRef.current = true;
    await StorageService.setActiveSheetId(null);
    const settings = await StorageService.saveUserSettings({ activeSheetId: null, isDemoMode: true });
    setUserSettings(settings);
    setActiveSheet(demoSheet);
    setShowConnectModal(false);

    const demoSnapshot: SheetSnapshotData = {
      sheetId: demoSheet.id,
      kpis: INITIAL_MOCK_KPIS,
      categories: INITIAL_MOCK_CATEGORIES,
      itemsByCategory: INITIAL_MOCK_ITEMS,
      categoryItemLimit: SHEET_CONSTANTS.ITEM_MAX_COUNT,
      lowStock: INITIAL_MOCK_LOW_STOCK,
      restockPlanningSupported: true,
      downloadedAt: Date.now(),
    };
    applySnapshotState(demoSnapshot);
    setLastSyncedTime('Demo');
  };

  // App initialization (Cold launch: download full sheet data to local)
  useEffect(() => {
    async function setupApp() {
      try {
        const account = await AuthService.init();
        setUserAccount(account);

        const settings = await StorageService.getUserSettings();
        setUserSettings(settings);
        isDemoModeRef.current = settings.isDemoMode;

        const sheets = await StorageService.getSavedSheets();
        setSavedSheets(sheets);

        const activeId = await StorageService.getActiveSheetId();
        if (activeId) {
          const found = sheets.find(s => s.id === activeId);
          if (found) {
            await openSheet(found);
          } else if (settings.isDemoMode) {
            await loadDemoData();
          } else {
            setShowConnectModal(true);
          }
        } else if (settings.isDemoMode) {
          await loadDemoData();
        } else {
          setShowConnectModal(true);
        }

        // Initialize notifications and background fetch
        setNotificationsReady(await NotificationService.requestPermissions());
        await NotificationService.registerBackgroundFetch();
      } catch (err) {
        console.error('Initialization error:', err);
      } finally {
        if (!baselineSnapshotRef.current) clearInventoryWidget();
        setIsLoading(false);
      }
    }
    setupApp();
  }, []);

  useEffect(() => {
    if (!notificationsReady) return;
    void NotificationService.scheduleDailyDigest(userSettings.dailyDigestTime,
      userSettings.dailyDigest && Boolean(activeSheet?.secureSync), restockEntries).catch(() => undefined);
  }, [notificationsReady, activeSheet?.secureSync, restockEntries, userSettings.dailyDigest, userSettings.dailyDigestTime]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const previousState = appStateRef.current;
      appStateRef.current = nextState;
      const sync = stockSyncRef.current;
      if (nextState === 'active' && previousState !== 'active' && sync) {
        void syncWithSheet(sync);
      }
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!syncState?.pending.length || syncState.conflict ||
        (syncState.error && syncState.retryAt === null)) return;
    const timer = setTimeout(() => {
      const sync = stockSyncRef.current;
      if (sync && appStateRef.current === 'active') void syncWithSheet(sync);
    }, Math.max(1000, (syncState.retryAt ?? Date.now()) - Date.now()));
    return () => clearTimeout(timer);
  }, [syncState]);

  const handleSelectCategory = (category: string) => {
    selectedCategoryRef.current = category;
    setSelectedCategory(category);
    setActiveTab('inventory');
  };

  const openItemEditor = (item: InventoryItem) => {
    setEditingItem(item);
    setAddItemModalVisible(true);
  };

  const handleEditRestockItem = (item: LowStockItem) => {
    const inventoryItem = baselineSnapshotRef.current?.itemsByCategory[item.category]
      ?.find(candidate => candidate.rowIndex === item.sheetRowIndex);
    if (!inventoryItem || !sameItemDetails(inventoryItem, item)) {
      Alert.alert('Item Changed', 'The checklist has changed. Select the item again to edit it.');
      return;
    }
    openItemEditor(inventoryItem);
  };

  const commitLocalEdits = async (
    createOperations: (base: SheetSnapshotData) => readonly StockOperation[]
  ) => {
    if (syncLockRef.current) throw new Error('Another edit is being saved on this device.');
    const sync = stockSyncRef.current;
    const demo = isDemoModeRef.current;
    if (!demo && !sync) throw new Error('Connect with a private kitchen link before editing.');

    syncLockRef.current = true;
    setIsMutating(true);
    try {
      const plan = (base: SheetSnapshotData) => {
        const operations = createOperations(base);
        return { operations, snapshot: operations.length ? applyStockOperations(base, operations) : base };
      };
      if (demo) {
        const base = baselineSnapshotRef.current;
        if (base) applySnapshotState(plan(base).snapshot);
      } else if (sync) {
        const state = await sync.enqueueEdit(plan);
        applySyncState(sync, state);
        if (!state.conflict && stockSyncRef.current === sync) void syncWithSheet(sync);
      }
    } finally {
      syncLockRef.current = false;
      setIsMutating(false);
    }
  };

  const handleUpdateStock = async (
    category: string,
    rowIndex: number,
    newStock: number,
    itemName: string,
    unit: string,
    minLimit: number,
    maxLimit: number,
    expectedStock?: number
  ) => {
    const stock = normalizeStockValue(newStock);
    await commitLocalEdits(base => {
      const item = base.itemsByCategory[category]?.find(value => value.rowIndex === rowIndex);
      if (!item || !sameItemDetails(item, {
        name: itemName, unit, minLimit, maxLimit, currentStock: expectedStock ?? item.currentStock,
      })) throw new Error('This item has changed. Reopen it to update the stock.');
      return [{ type: 'stock', category, rowIndex, newStock: stock }];
    });
    const snapshot = baselineSnapshotRef.current;
    const item = snapshot?.itemsByCategory[category]?.find(value => value.rowIndex === rowIndex);
    if (snapshot && item) {
      const entry = calculateRestockEntries(snapshot.itemsByCategory, snapshot.substituteGroups).find(value =>
        (value.type === 'group' ? value.alternatives : [value.item]).some(alternative =>
          alternative.category === category && alternative.sheetRowIndex === rowIndex
        )
      );
      await NotificationService.checkAndTriggerInstantAlert(item, entry).catch(() => undefined);
    }
  };

  const handleDeleteItem = async (expected: InventoryItem) => {
    const { category, rowIndex } = expected;
    await commitLocalEdits(base => {
      if (!base.itemsByCategory[category]?.some(item => item.rowIndex === rowIndex && sameItemDetails(item, expected))) {
        throw new Error('This item has changed. Reopen it before deleting.');
      }
      return [{ type: 'delete', category, rowIndex }];
    });
  };

  const handleRestockItem = async (item: LowStockItem, newStock: number) => {
    if (item.sheetRowIndex === undefined) return;
    try {
      await handleUpdateStock(
        item.category, item.sheetRowIndex, newStock, item.name, item.unit,
        item.minLimit, item.maxLimit, item.currentStock
      );
    } catch (error: any) {
      Alert.alert('Restock Failed', error?.message || 'The restock could not be saved.');
    }
  };

  const handleSaveItem = async ({
    category: destinationCategory, restockPriority, substituteGroupId, ...data
  }: ItemDetails & ItemRestockSettings & { category: string }) => {
    if (data.name.length > 200 || data.unit.length > 80 || /[\x00-\x1f\x7f]/.test(data.name + data.unit)) {
      throw new Error('Use 200 characters or fewer for the item name and 80 or fewer for the unit.');
    }
    const values = {
      ...data,
      maxLimit: normalizeStockValue(data.maxLimit),
      minLimit: normalizeStockValue(data.minLimit),
      currentStock: normalizeStockValue(data.currentStock),
    };
    const category = editingItem?.category ?? destinationCategory;
    const isMove = Boolean(editingItem && destinationCategory !== category);
    await commitLocalEdits(base => {
      const items = base.itemsByCategory[category];
      if (!items) throw new Error('Choose a category before adding an item.');
      const rowIndex = editingItem?.rowIndex ?? nextItemRow(base, category);
      const current = items.find(item => item.rowIndex === rowIndex);
      if (editingItem && (!current || !sameItemDetails(current, editingItem) ||
          !sameRestockSettings(current, editingItem))) {
        throw new Error('This item has changed. Reopen it before saving.');
      }
      const settings = { restockPriority, substituteGroupId };
      const changesRestockSettings = !sameRestockSettings(current ?? {}, settings);
      if (changesRestockSettings && base.restockPlanningSupported !== true) throw new Error(RESTOCK_UPGRADE);
      if (substituteGroupId && !base.substituteGroups?.some(group => group.id === substituteGroupId)) {
        throw new Error('This substitute group has changed. Select a group again.');
      }
      if (current && !isMove && sameItemDetails(current, data)) {
        return changesRestockSettings ? [{ type: 'setRestockSettings', category, rowIndex, ...settings }] : [];
      }
      const itemValues = changesRestockSettings ? { ...values, ...settings } : values;
      if (isMove) {
        if (base.itemMoveSupported === false) {
          throw new Error('Update the Google Sheets connection script to move items between categories.');
        }
        const destinationItems = base.itemsByCategory[destinationCategory];
        if (!destinationItems || !base.categories.some(entry => entry.category === destinationCategory)) {
          throw new Error('Choose a category that is still available.');
        }
        const destinationRowIndex = nextItemRow(base, destinationCategory);
        return [{ type: 'moveItem', category, rowIndex, destinationCategory, destinationRowIndex, ...itemValues }];
      }
      return [{ type: 'item', category, rowIndex, ...itemValues }];
    });
    if (isMove && activeTab === 'inventory') handleSelectCategory(destinationCategory);
    setEditingItem(null);
  };

  const savePurchase = async (
    expected: ItemDetails & Pick<InventoryItem, 'category' | 'rowIndex'>,
    details: PurchaseDetails,
    stockAdded?: number,
  ) => {
    const purchaseDetails = normalizePurchaseDetails(details);
    const { category, rowIndex } = expected;
    const id = randomUUID();
    const received = stockAdded === undefined ? undefined : normalizeStockValue(stockAdded);
    if (received === 0) throw new Error('Enter a stock quantity greater than zero.');
    await commitLocalEdits(base => {
      if (base.purchaseHistorySupported === false) {
        throw new Error('Update the Google Sheets connection script to enable purchase tracking.');
      }
      const item = base.itemsByCategory[category]?.find(value => value.rowIndex === rowIndex);
      if (!item || item.name !== expected.name || item.unit !== expected.unit) {
        throw new Error('This item has changed. Reopen it before recording a purchase.');
      }
      if (base.purchaseUnitAndDeleteSupported === false && purchaseDetails.unit !== item.unit) {
        throw new Error('Update the Google Sheets connection script to use a different buying unit.');
      }
      const operations: StockOperation[] = [{
        type: 'purchase',
        purchase: { id, category, rowIndex, name: item.name, ...purchaseDetails },
      }];
      if (received !== undefined) {
        const newStock = normalizeStockValue(item.currentStock + received);
        if (newStock <= item.currentStock) throw new Error('The received quantity is too small to change stock.');
        operations.push({ type: 'stock', category, rowIndex, newStock });
      }
      return operations;
    });
    if (received !== undefined) {
      const latest = baselineSnapshotRef.current?.itemsByCategory[category]?.find(item => item.rowIndex === rowIndex);
      if (latest) {
        setEditingItem(current => current?.category === category && current.rowIndex === rowIndex &&
          current.name === expected.name ? { ...current, currentStock: latest.currentStock } : current);
      }
    }
  };

  const handlePurchaseRestock = async (item: LowStockItem, details: PurchaseDetails, stockAdded: number) => {
    if (item.sheetRowIndex === undefined) throw new Error('Refresh the Restock list and select this item again.');
    await savePurchase({ ...item, rowIndex: item.sheetRowIndex }, details, stockAdded);
  };

  const createSubstituteGroup = async (name: string): Promise<SubstituteGroup> => {
    const group = { id: randomUUID(), name: name.trim() };
    await commitLocalEdits(base => {
      if (base.restockPlanningSupported !== true) throw new Error(RESTOCK_UPGRADE);
      return [{ type: 'saveGroup', ...group, create: true }];
    });
    return group;
  };

  const renameSubstituteGroup = async (id: string, name: string) => {
    await commitLocalEdits(base => {
      if (base.restockPlanningSupported !== true) throw new Error(RESTOCK_UPGRADE);
      return [{ type: 'saveGroup', id, name: name.trim() }];
    });
  };

  const deleteSubstituteGroup = async (id: string) => {
    await commitLocalEdits(base => {
      if (base.restockPlanningSupported !== true) throw new Error(RESTOCK_UPGRADE);
      return [{ type: 'deleteGroup', id }];
    });
  };

  const setItemSubstituteGroup = async (expected: InventoryItem, substituteGroupId: string | null) => {
    const { category, rowIndex } = expected;
    await commitLocalEdits(base => {
      if (base.restockPlanningSupported !== true) throw new Error(RESTOCK_UPGRADE);
      const current = base.itemsByCategory[category]?.find(item => item.rowIndex === rowIndex);
      if (!current || current.name !== expected.name || current.unit !== expected.unit ||
          (current.substituteGroupId ?? null) !== (expected.substituteGroupId ?? null)) {
        throw new Error('This item has changed. Select it again to update its group.');
      }
      if ((current.substituteGroupId ?? null) === substituteGroupId) return [];
      return [{ type: 'setRestockSettings', category, rowIndex, substituteGroupId }];
    });
  };

  const handleEditPurchase = async (expected: StockPurchase, details: PurchaseDetails) => {
    const { unit, ...purchaseDetails } = normalizePurchaseDetails(details);
    await commitLocalEdits(base => {
      if (base.purchaseEditingSupported === false) {
        throw new Error('Update the Google Sheets connection script to enable purchase editing.');
      }
      const current = findUnchangedPurchase(base, expected);
      const buyingUnitChanged = unit !== current.unit;
      if (buyingUnitChanged && base.purchaseUnitAndDeleteSupported === false) {
        throw new Error('Update the Google Sheets connection script to change the buying unit.');
      }
      return [{
        type: 'editPurchase', id: current.id, ...purchaseDetails, ...(buyingUnitChanged ? { unit } : {}),
      }];
    });
  };

  const handleDeletePurchase = async (expected: StockPurchase) => {
    await commitLocalEdits(base => {
      if (base.purchaseUnitAndDeleteSupported === false) {
        throw new Error('Update the Google Sheets connection script to delete purchases.');
      }
      const current = findUnchangedPurchase(base, expected);
      return [{ type: 'deletePurchase', id: current.id }];
    });
  };

  const handleAddCategory = async (categoryName: string) => {
    if (categoryName.length > 100 || /[\\/:?*\[\]\x00-\x1f\x7f]/.test(categoryName) ||
        /^(dashboard|category template|template|purchase history|_stock_list_sync_receipts|_stock_list_restock_plan|total.*)$/i.test(categoryName)) {
      throw new Error('Choose a different category name.');
    }
    await commitLocalEdits(base => {
      if (base.categories.some(category => category.category.toLowerCase() === categoryName.toLowerCase())) {
        throw new Error('A category with this name already exists.');
      }
      const dashboardRow = findNextCategoryRow(base.categories);
      if (dashboardRow === null) throw new Error('The kitchen sheet already has 10 categories.');
      return [{ type: 'category', categoryName, dashboardRow }];
    });
    handleSelectCategory(categoryName);
  };

  const handleSwitchSheet = async (sheetId: string) => {
    const sheet = savedSheets.find(saved => saved.id === sheetId);
    if (!sheet || syncLockRef.current) return;
    isDemoModeRef.current = false;
    await StorageService.setActiveSheetId(sheetId);
    const settings = await StorageService.saveUserSettings({ activeSheetId: sheetId, isDemoMode: false });
    setUserSettings(settings);
    setLoadingMessage('Opening ' + sheet.label + '...');
    setIsLoading(true);
    try {
      await openSheet(sheet);
    } catch (error: any) {
      Alert.alert('Could Not Open Sheet', error?.message || 'The kitchen sheet could not be opened.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = async () => {
    await AuthService.signOut();
    await StorageService.setActiveSheetId(null);
    const settings = await StorageService.saveUserSettings({ activeSheetId: null, isDemoMode: false });
    setUserSettings(settings);
    isDemoModeRef.current = false;
    setUserAccount(null);
    setActiveSheet(null);
    resetConnectionView();
    setShowConnectModal(true);
  };

  const copyLocalEdits = async (archived = false) => {
    const sync = stockSyncRef.current;
    if (!sync) return;
    try {
      const state = await sync.getState();
      const data = !archived && state?.pending.length
        ? { snapshot: state.snapshot, pending: state.pending }
        : await sync.getRecovery();
      if (!data) return;
      await Clipboard.setStringAsync(JSON.stringify(data, null, 2));
      Alert.alert('Local Copy Ready', 'The saved inventory and pending changes are on the clipboard.');
    } catch (error: any) {
      Alert.alert('Copy Failed', error?.message || 'The local copy could not be opened.');
    }
  };

  const useSharedSheet = () => {
    const sync = stockSyncRef.current;
    if (!sync) return;
    Alert.alert(
      'Use shared sheet?',
      'Your local changes will be archived on this device. The inventory will reload from Google Sheets.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Use Shared Sheet',
          onPress: async () => {
            if (stockSyncRef.current !== sync || syncLockRef.current) return;
            syncLockRef.current = true;
            setIsRefreshing(true);
            try {
              const state = await sync.useRemote();
              applySyncState(sync, state);
              if (stockSyncRef.current === sync) setHasRecovery(true);
            } catch (error: any) {
              Alert.alert('Could Not Load Shared Sheet', error?.message || 'Try again when connected.');
            } finally {
              syncLockRef.current = false;
              if (stockSyncRef.current === sync) setIsRefreshing(false);
            }
          },
        },
      ]
    );
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={styles.loadingText}>{loadingMessage}</Text>
      </View>
    );
  }

  // If first launch or connecting/switching sheet
  if (showConnectModal || !activeSheet) {
    return (
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <ExpoStatusBar style="dark" />
        <SafeAreaView style={styles.safeArea}>
          <ConnectSheetScreen
            initialSheet={activeSheet}
            onConnected={async sheet => {
              isDemoModeRef.current = false;
              setUserSettings(prev => ({ ...prev, activeSheetId: sheet.id, isDemoMode: false }));
              setSavedSheets(prev => [...prev.filter(saved => saved.id !== sheet.id), sheet]);
              setLoadingMessage('Opening kitchen sheet...');
              setIsLoading(true);
              try {
                await openSheet(sheet);
              } catch (error: any) {
                Alert.alert('Could Not Open Sheet', error?.message || 'The kitchen sheet could not be opened.');
              } finally {
                setIsLoading(false);
              }
            }}
            onCancel={activeSheet?.secureSync || isDemoModeRef.current ? () => setShowConnectModal(false) : undefined}
            onExploreDemo={() => {
              loadDemoData();
            }}
          />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  const blockedOperations = syncState?.error?.code === 'upgrade_required' ? syncState.pending[0]?.operations : undefined;
  const moveUpgradeRequired = blockedOperations?.some(operation => operation.type === 'moveItem') === true;
  const purchaseSyncUpgradeRequired = blockedOperations?.some(operation =>
    operation.type === 'purchase' || operation.type === 'editPurchase' || operation.type === 'deletePurchase'
  ) === true;
  const restockSettingsUpgradeRequired = baselineSnapshotRef.current?.restockPlanningSupported !== true;

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ExpoStatusBar style="dark" />
      <SafeAreaView style={styles.safeArea}>
        {/* Top Header */}
        <Header
          title={
            activeTab === 'dashboard'
              ? 'Dashboard'
              : activeTab === 'inventory'
              ? selectedCategory
              : activeTab === 'shopping'
              ? 'Restock Checklist'
              : 'Kitchen Settings'
          }
          sheetLabel={activeSheet?.label}
          lastSynced={lastSyncedTime}
          syncStatus={syncState?.pending.length ? 'Changes saved on this device' : undefined}
          isSyncing={isRefreshing || isMutating}
          onRefresh={refreshActiveSheet}
          onOpenSettings={() => setActiveTab('settings')}
        />

        {(syncState?.conflict || syncState?.error || connectionIssue) && (
          <View style={styles.syncNotice}>
            <Text style={styles.syncNoticeText} accessibilityLiveRegion="polite">
              {syncState?.conflict
                ? 'The shared sheet changed. Your local edits are saved and sync is paused.'
                : syncState?.error?.message || connectionIssue}
            </Text>
            <View style={styles.syncActions}>
              {(syncState?.pending.length ?? 0) > 0 && (
                <TouchableOpacity onPress={() => copyLocalEdits()}>
                  <Text style={styles.syncAction}>Copy Local Edits</Text>
                </TouchableOpacity>
              )}
              {(syncState?.conflict || (syncState?.error && syncState.retryAt === null &&
                syncState.error.code !== 'unauthorized' && syncState.pending.length > 0)) && (
                <TouchableOpacity onPress={useSharedSheet}>
                  <Text style={styles.syncAction}>Use Shared Sheet</Text>
                </TouchableOpacity>
              )}
              {(syncState?.error?.code === 'unauthorized' || !baselineSnapshotRef.current) && (
                <TouchableOpacity onPress={() => setShowConnectModal(true)}>
                  <Text style={styles.syncAction}>Change Connection</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
        {hasRecovery && activeTab === 'settings' && (
          <TouchableOpacity style={styles.syncNotice} onPress={() => copyLocalEdits(true)}>
            <Text style={styles.syncAction}>Copy Archived Local Edits</Text>
          </TouchableOpacity>
        )}

        {/* Tab Screens */}
        <View style={styles.screenContainer}>
          {activeTab === 'dashboard' && (
            <DashboardScreen
              kpis={kpis}
              categories={categories}
              restockCount={restockEntries.length}
              isRefreshing={isRefreshing}
              onRefresh={refreshActiveSheet}
              onSelectCategory={handleSelectCategory}
              onNavigateToShoppingList={() => setActiveTab('shopping')}
              onOpenAddItem={() => {
                setEditingItem(null);
                setAddItemModalVisible(true);
              }}
              onOpenAddCategory={() => setAddCategoryModalVisible(true)}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryScreen
              categories={categories.map(c => c.category)}
              selectedCategory={selectedCategory}
              onSelectCategory={handleSelectCategory}
              itemsByCategory={itemsByCategory}
              restockEntries={restockEntries}
              purchases={purchases}
              isRefreshing={isRefreshing}
              isSyncing={isMutating}
              onRefresh={refreshActiveSheet}
              onUpdateStock={handleUpdateStock}
              onEditItem={openItemEditor}
              onDeleteItem={handleDeleteItem}
              onAddItem={cat => {
                selectedCategoryRef.current = cat;
                setSelectedCategory(cat);
                setEditingItem(null);
                setAddItemModalVisible(true);
              }}
            />
          )}

          {activeTab === 'shopping' && (
            <ShoppingListScreen
              restockEntries={restockEntries}
              isRefreshing={isRefreshing}
              onRefresh={refreshActiveSheet}
              onEditItem={handleEditRestockItem}
              onRestockItem={handleRestockItem}
              onPurchaseRestock={handlePurchaseRestock}
              onManageGroups={() => setManageGroupsVisible(true)}
              purchaseRestockUpgradeRequired={purchaseUpgradeRequired || purchaseSyncUpgradeRequired}
              purchaseUnitAndDeleteUpgradeRequired={syncState?.snapshot.purchaseUnitAndDeleteSupported === false}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsScreen
              settings={userSettings}
              userAccount={userAccount}
              activeSheet={activeSheet}
              savedSheets={savedSheets}
              onUpdateSettings={async newSet => {
                const updated = await StorageService.saveUserSettings(newSet);
                setUserSettings(updated);
              }}
              onSwitchSheet={handleSwitchSheet}
              onSheetRemoved={id => setSavedSheets(prev => prev.filter(sheet => sheet.id !== id))}
              onAddNewSheet={() => setShowConnectModal(true)}
              onSignOut={handleSignOut}
            />
          )}
        </View>

        {/* Bottom Tab Navigation Bar */}
        <View style={styles.bottomNav}>
          {/* Dashboard Tab */}
          <TouchableOpacity
            style={styles.navItem}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'dashboard' }}
            onPress={() => setActiveTab('dashboard')}
          >
            <View style={styles.navIcon}>
              <Ionicons
                name={activeTab === 'dashboard' ? 'home' : 'home-outline'}
                size={22}
                color={activeTab === 'dashboard' ? Colors.primary : Colors.textMuted}
              />
            </View>
            <Text style={[styles.navText, activeTab === 'dashboard' && styles.navTextActive]}>
              Dashboard
            </Text>
          </TouchableOpacity>

          {/* Inventory Tab */}
          <TouchableOpacity
            style={styles.navItem}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'inventory' }}
            onPress={() => setActiveTab('inventory')}
          >
            <View style={styles.navIcon}>
              <Ionicons
                name={activeTab === 'inventory' ? 'nutrition' : 'nutrition-outline'}
                size={22}
                color={activeTab === 'inventory' ? Colors.primary : Colors.textMuted}
              />
            </View>
            <Text style={[styles.navText, activeTab === 'inventory' && styles.navTextActive]}>
              Inventory
            </Text>
          </TouchableOpacity>

          {/* Shopping Restock Tab */}
          <TouchableOpacity
            style={styles.navItem}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'shopping' }}
            accessibilityLabel={restockEntries.length ? `Restock, ${restockEntries.length} to buy` : 'Restock'}
            onPress={() => setActiveTab('shopping')}
          >
            <View style={styles.navIcon}>
              <Ionicons
                name={activeTab === 'shopping' ? 'cart' : 'cart-outline'}
                size={22}
                color={activeTab === 'shopping' ? Colors.primary : Colors.textMuted}
              />
              {restockEntries.length > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{restockEntries.length}</Text>
                </View>
              )}
            </View>
            <Text style={[styles.navText, activeTab === 'shopping' && styles.navTextActive]}>
              Restock
            </Text>
          </TouchableOpacity>

          {/* Settings Tab */}
          <TouchableOpacity
            style={styles.navItem}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'settings' }}
            onPress={() => setActiveTab('settings')}
          >
            <View style={styles.navIcon}>
              <Ionicons
                name={activeTab === 'settings' ? 'settings' : 'settings-outline'}
                size={22}
                color={activeTab === 'settings' ? Colors.primary : Colors.textMuted}
              />
            </View>
            <Text style={[styles.navText, activeTab === 'settings' && styles.navTextActive]}>
              Settings
            </Text>
          </TouchableOpacity>
        </View>

        {/* Add / Edit Item Modal */}
        <AddEditItemModal
          visible={addItemModalVisible}
          item={editingItem}
          category={editingItem?.category ?? selectedCategory}
          categories={categories.map(entry => entry.category)}
          unavailableCategories={categories.filter(entry =>
            getCategoryCapacity(entry.category, itemsByCategory[entry.category] ?? []).isFull
          ).map(entry => entry.category)}
          categoryMoveUpgradeRequired={syncState?.snapshot.itemMoveSupported === false || moveUpgradeRequired}
          onClose={() => {
            setAddItemModalVisible(false);
            setEditingItem(null);
          }}
          onSave={handleSaveItem}
          onDelete={handleDeleteItem}
          substituteGroups={substituteGroups}
          restockSettingsUpgradeRequired={restockSettingsUpgradeRequired}
          onCreateGroup={createSubstituteGroup}
          purchases={purchases}
          purchaseUpgradeRequired={purchaseUpgradeRequired || purchaseSyncUpgradeRequired}
          purchaseEditUpgradeRequired={syncState?.snapshot.purchaseEditingSupported === false}
          purchaseUnitAndDeleteUpgradeRequired={syncState?.snapshot.purchaseUnitAndDeleteSupported === false}
          onRecordPurchase={savePurchase}
          onEditPurchase={handleEditPurchase}
          onDeletePurchase={handleDeletePurchase}
        />

        {manageGroupsVisible && (
          <ManageSubstituteGroupsModal
            visible={manageGroupsVisible}
            groups={substituteGroups}
            items={Object.values(itemsByCategory).flat()}
            upgradeRequired={restockSettingsUpgradeRequired}
            onClose={() => setManageGroupsVisible(false)}
            onCreateGroup={createSubstituteGroup}
            onRenameGroup={renameSubstituteGroup}
            onDeleteGroup={deleteSubstituteGroup}
            onSetItemGroup={setItemSubstituteGroup}
          />
        )}

        {/* Add Category Modal */}
        <AddCategoryModal
          visible={addCategoryModalVisible}
          onClose={() => setAddCategoryModalVisible(false)}
          onAddCategory={handleAddCategory}
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.surface,
  },
  syncNotice: {
    backgroundColor: Colors.warningBg,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  syncNoticeText: {
    color: Colors.warningText,
  },
  syncActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: Spacing.lg,
  },
  syncAction: {
    color: Colors.primary,
    fontWeight: Typography.fontWeights.bold,
    paddingVertical: Spacing.sm,
  },
  screenContainer: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  loadingText: {
    fontSize: Typography.fontSizes.md,
    color: Colors.textSecondary,
    fontWeight: Typography.fontWeights.medium,
  },
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingVertical: Spacing.xs,
  },
  navItem: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  navIcon: {
    width: 44,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textMuted,
    fontWeight: Typography.fontWeights.medium,
  },
  navTextActive: {
    color: Colors.primary,
    fontWeight: Typography.fontWeights.bold,
  },
  badge: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: Colors.dangerText,
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    color: Colors.textLight,
    fontSize: 10,
    fontWeight: Typography.fontWeights.bold,
  },
});
