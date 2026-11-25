import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  SafeAreaView,
  ActivityIndicator,
  Alert,
  AppState,
  AppStateStatus,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import { Colors, Typography, BorderRadius, Spacing } from './constants/theme';
import {
  CategorySummary,
  ConnectedSheet,
  DashboardKPIs,
  InventoryItem,
  LowStockItem,
  UserAccount,
  UserSettings,
} from './types';
import { Header } from './components/Header';
import { DashboardScreen } from './screens/DashboardScreen';
import { InventoryScreen } from './screens/InventoryScreen';
import { ShoppingListScreen } from './screens/ShoppingListScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { ConnectSheetScreen } from './screens/ConnectSheetScreen';
import { AddEditItemModal } from './modals/AddEditItemModal';
import { AddCategoryModal } from './modals/AddCategoryModal';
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
import {
  calculatePercentOfMax,
  calculateRestockQty,
  calculateStockStatus,
} from './utils/statusCalculator';
import {
  haveSheetSnapshotsChanged,
  recomputeDerivedSummaries,
  SheetSnapshotData,
} from './utils/syncConflict';
import { Ionicons } from '@expo/vector-icons';

type Tab = 'dashboard' | 'inventory' | 'shopping' | 'settings';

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
  const [lowStockItems, setLowStockItems] = useState<LowStockItem[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [lastSyncedTime, setLastSyncedTime] = useState<string>('');

  // Modals
  const [addItemModalVisible, setAddItemModalVisible] = useState(false);
  const [addCategoryModalVisible, setAddCategoryModalVisible] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);

  // Synchronous refs to avoid stale React state on startup, connect, foreground resume & pre-write conflict checks
  const activeSheetRef = useRef<ConnectedSheet | null>(null);
  const baselineSnapshotRef = useRef<SheetSnapshotData | null>(null);
  const isDemoModeRef = useRef<boolean>(false);
  const syncLockRef = useRef<boolean>(false);
  const selectedCategoryRef = useRef<string>('Spices');
  const modalsOpenRef = useRef<boolean>(false);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  useEffect(() => {
    selectedCategoryRef.current = selectedCategory;
  }, [selectedCategory]);

  useEffect(() => {
    modalsOpenRef.current =
      addItemModalVisible || addCategoryModalVisible || showConnectModal;
  }, [addItemModalVisible, addCategoryModalVisible, showConnectModal]);

  const applySnapshotState = async (
    snapshot: SheetSnapshotData,
    options?: { syncedLabel?: string; persist?: boolean }
  ) => {
    baselineSnapshotRef.current = snapshot;
    setKpis(snapshot.kpis);
    setCategories(snapshot.categories);
    setLowStockItems(snapshot.lowStock);
    setItemsByCategory(snapshot.itemsByCategory);

    if (
      snapshot.categories.length > 0 &&
      !snapshot.categories.some(c => c.category === selectedCategoryRef.current)
    ) {
      const firstCat = snapshot.categories[0].category;
      selectedCategoryRef.current = firstCat;
      setSelectedCategory(firstCat);
    }

    const nowLabel =
      options?.syncedLabel ||
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setLastSyncedTime(nowLabel);

    if (options?.persist !== false) {
      await StorageService.saveSnapshot(
        snapshot.kpis,
        snapshot.categories,
        snapshot.itemsByCategory,
        snapshot.lowStock,
        snapshot.sheetId
      );
    }
  };

  /**
   * Downloads the full spreadsheet (Dashboard + all category tabs) to local state & baseline.
   * Uses the explicit targetSheet parameter so it never reads stale closure state.
   */
  const downloadSheetToLocal = async (
    targetSheet: ConnectedSheet,
    options?: { isPullRefresh?: boolean; silentError?: boolean }
  ): Promise<boolean> => {
    if (options?.isPullRefresh) {
      setIsRefreshing(true);
    } else {
      setIsMutating(true);
    }

    try {
      const knownCats =
        baselineSnapshotRef.current?.sheetId === targetSheet.id
          ? baselineSnapshotRef.current.categories.map(c => c.category)
          : undefined;

      const downloaded = await sheetsService.fetchFullSheetData(
        targetSheet.id,
        targetSheet.scriptUrl,
        knownCats
      );

      const snapshot: SheetSnapshotData = {
        sheetId: targetSheet.id,
        kpis: downloaded.kpis,
        categories: downloaded.categories,
        itemsByCategory: downloaded.itemsByCategory,
        lowStock: downloaded.lowStock,
        downloadedAt: Date.now(),
      };

      await applySnapshotState(snapshot);
      return true;
    } catch (err: any) {
      console.warn('Failed to download Google Sheet to local:', err);
      const cached = await StorageService.getSnapshot(targetSheet.id);
      if (
        !baselineSnapshotRef.current &&
        (cached.categories.length > 0 || Object.keys(cached.itemsByCategory).length > 0)
      ) {
        const cachedSnapshot: SheetSnapshotData = {
          sheetId: targetSheet.id,
          kpis: cached.kpis,
          categories: cached.categories,
          itemsByCategory: cached.itemsByCategory,
          lowStock: cached.lowStock,
          downloadedAt: Date.now(),
        };
        await applySnapshotState(cachedSnapshot, { syncedLabel: 'Offline cache', persist: false });
      }
      if (!options?.silentError) {
        Alert.alert(
          'Sync Error',
          err?.message || 'Could not download latest data from Google Sheet.'
        );
      }
      return false;
    } finally {
      if (options?.isPullRefresh) {
        setIsRefreshing(false);
      } else {
        setIsMutating(false);
      }
    }
  };

  /**
   * Before syncing any change to Google Sheet, downloads the live Google Sheet state
   * and verifies that it matches our downloaded local baseline.
   * If Google Sheet changed remotely, discards the local change, updates local state, and shows a popup.
   */
  const verifySheetMatchesBaselineBeforeWrite = async (
    targetSheet: ConnectedSheet
  ): Promise<{ canProceed: boolean; networkError?: string }> => {
    try {
      const baseline = baselineSnapshotRef.current;
      const knownCats = baseline?.categories.map(c => c.category);
      const liveData = await sheetsService.fetchFullSheetData(
        targetSheet.id,
        targetSheet.scriptUrl,
        knownCats
      );

      const conflict = haveSheetSnapshotsChanged(baseline, liveData);
      if (conflict.changed) {
        const latestSnapshot: SheetSnapshotData = {
          sheetId: targetSheet.id,
          kpis: liveData.kpis,
          categories: liveData.categories,
          itemsByCategory: liveData.itemsByCategory,
          lowStock: liveData.lowStock,
          downloadedAt: Date.now(),
        };
        await applySnapshotState(latestSnapshot);

        Alert.alert(
          'Change Discarded',
          'We discarded your change due to Google Sheet changed. Latest data from Google Sheet has been downloaded.',
          [{ text: 'OK' }]
        );
        return { canProceed: false };
      }

      return { canProceed: true };
    } catch (err: any) {
      return {
        canProceed: false,
        networkError: err?.message || 'Unable to verify Google Sheet before saving.',
      };
    }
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
    isDemoModeRef.current = true;
    activeSheetRef.current = demoSheet;
    setActiveSheet(demoSheet);
    setShowConnectModal(false);

    const demoSnapshot: SheetSnapshotData = {
      sheetId: demoSheet.id,
      kpis: INITIAL_MOCK_KPIS,
      categories: INITIAL_MOCK_CATEGORIES,
      itemsByCategory: INITIAL_MOCK_ITEMS,
      lowStock: INITIAL_MOCK_LOW_STOCK,
      downloadedAt: Date.now(),
    };
    await applySnapshotState(demoSnapshot, { syncedLabel: 'Just now (Demo)', persist: false });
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
            activeSheetRef.current = found;
            setActiveSheet(found);
            await downloadSheetToLocal(found, { silentError: true });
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
        await NotificationService.requestPermissions();
        await NotificationService.registerBackgroundFetch();
        if (settings.dailyDigest) {
          await NotificationService.scheduleDailyDigest(settings.dailyDigestTime, true);
        }
      } catch (err) {
        console.error('Initialization error:', err);
      } finally {
        setIsLoading(false);
      }
    }
    setupApp();
  }, []);

  // Download fresh data to local each time the app returns to foreground
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      if (
        (prevState === 'background' || prevState === 'inactive') &&
        nextState === 'active'
      ) {
        const currentSheet = activeSheetRef.current;
        if (
          currentSheet &&
          !isDemoModeRef.current &&
          !syncLockRef.current &&
          !modalsOpenRef.current
        ) {
          downloadSheetToLocal(currentSheet, { silentError: true });
        }
      }
    });

    return () => subscription.remove();
  }, []);

  // Switch active category tab
  const handleSelectCategory = async (catName: string) => {
    selectedCategoryRef.current = catName;
    setSelectedCategory(catName);
    setActiveTab('inventory');

    const currentSheet = activeSheetRef.current;
    if (currentSheet && !isDemoModeRef.current && itemsByCategory[catName] === undefined) {
      try {
        const items = await sheetsService.fetchCategoryItems(
          currentSheet.id,
          catName,
          currentSheet.scriptUrl
        );
        setItemsByCategory(prev => ({ ...prev, [catName]: items }));
        if (baselineSnapshotRef.current) {
          baselineSnapshotRef.current = {
            ...baselineSnapshotRef.current,
            itemsByCategory: {
              ...baselineSnapshotRef.current.itemsByCategory,
              [catName]: items,
            },
          };
        }
      } catch (e) {
        console.warn('Failed to load items for category:', e);
      }
    }
  };

  // Commits a local mutation to UI state, baseline ref, and persistent snapshot
  const commitMutationToLocal = async (
    sheetId: string,
    nextItemsByCategory: Record<string, InventoryItem[]>,
    nextCategoriesBase: CategorySummary[]
  ) => {
    const summaries = recomputeDerivedSummaries(nextCategoriesBase, nextItemsByCategory);
    const updatedSnapshot: SheetSnapshotData = {
      sheetId,
      kpis: summaries.kpis,
      categories: summaries.categories,
      itemsByCategory: nextItemsByCategory,
      lowStock: summaries.lowStock,
      downloadedAt: Date.now(),
    };
    await applySnapshotState(updatedSnapshot, { persist: !isDemoModeRef.current });
  };

  // Update stock (Col E) with pre-write conflict check against Google Sheet
  const handleUpdateStock = async (
    category: string,
    rowIndex: number,
    newStock: number,
    itemName: string,
    unit: string,
    minLimit: number,
    maxLimit: number
  ) => {
    const currentSheet = activeSheetRef.current;
    if (!currentSheet || syncLockRef.current) return;

    syncLockRef.current = true;
    setIsMutating(true);
    try {
      if (!isDemoModeRef.current) {
        const verification = await verifySheetMatchesBaselineBeforeWrite(currentSheet);
        if (verification.networkError) {
          Alert.alert(
            'Sync Failed',
            `${verification.networkError} Change was not saved to Google Sheet.`
          );
          return;
        }
        if (!verification.canProceed) {
          return;
        }

        await sheetsService.updateCurrentStock(
          currentSheet.id,
          category,
          rowIndex,
          newStock,
          currentSheet.scriptUrl
        );
      }

      const base = baselineSnapshotRef.current;
      const sourceItemsMap = base ? base.itemsByCategory : itemsByCategory;
      const sourceCategories = base ? base.categories : categories;
      const list = sourceItemsMap[category] || [];

      const updatedList = list.map(it => {
        if (it.rowIndex !== rowIndex) return it;
        const nextStatus = calculateStockStatus(newStock, minLimit, maxLimit, itemName);
        return {
          ...it,
          currentStock: newStock,
          stockStatus: nextStatus,
          restockQty: calculateRestockQty(newStock, minLimit, maxLimit),
          percentOfMax: calculatePercentOfMax(newStock, maxLimit),
        };
      });

      const nextItemsMap = { ...sourceItemsMap, [category]: updatedList };
      await commitMutationToLocal(currentSheet.id, nextItemsMap, sourceCategories);

      await NotificationService.checkAndTriggerInstantAlert(
        itemName,
        unit,
        newStock,
        minLimit,
        maxLimit
      );
    } finally {
      syncLockRef.current = false;
      setIsMutating(false);
    }
  };

  // Delete item (clears Cols A:E) with pre-write conflict check against Google Sheet
  const handleDeleteItem = async (category: string, rowIndex: number, itemName: string) => {
    const currentSheet = activeSheetRef.current;
    if (!currentSheet || syncLockRef.current) return;

    syncLockRef.current = true;
    setIsMutating(true);
    try {
      if (!isDemoModeRef.current) {
        const verification = await verifySheetMatchesBaselineBeforeWrite(currentSheet);
        if (verification.networkError) {
          throw new Error(verification.networkError);
        }
        if (!verification.canProceed) {
          return;
        }

        await sheetsService.deleteItem(
          currentSheet.id,
          category,
          rowIndex,
          currentSheet.scriptUrl
        );
      }

      const base = baselineSnapshotRef.current;
      const sourceItemsMap = base ? base.itemsByCategory : itemsByCategory;
      const sourceCategories = base ? base.categories : categories;
      const list = sourceItemsMap[category] || [];

      const nextItemsMap = {
        ...sourceItemsMap,
        [category]: list.filter(it => it.rowIndex !== rowIndex),
      };
      await commitMutationToLocal(currentSheet.id, nextItemsMap, sourceCategories);

      Alert.alert(
        'Item Deleted',
        isDemoModeRef.current
          ? `"${itemName}" was removed.`
          : `"${itemName}" was removed from Google Sheet. All formulas preserved.`
      );
    } catch (err: any) {
      Alert.alert('Delete Error', err?.message || 'Could not delete item from Google Sheet.');
    } finally {
      syncLockRef.current = false;
      setIsMutating(false);
    }
  };

  // Restock single item to its maxLimit
  const handleRestockItem = async (item: LowStockItem, newStock: number) => {
    const catItems =
      baselineSnapshotRef.current?.itemsByCategory[item.category] ||
      itemsByCategory[item.category] ||
      [];
    const target = catItems.find(it => it.name === item.name);
    const rowIndex = target?.rowIndex || item.sheetRowIndex || 7;

    await handleUpdateStock(
      item.category,
      rowIndex,
      newStock,
      item.name,
      item.unit,
      item.minLimit,
      item.maxLimit
    );
  };

  // Restock all low items with single upfront pre-write conflict check
  const handleRestockAll = async () => {
    const currentSheet = activeSheetRef.current;
    if (!currentSheet || syncLockRef.current || lowStockItems.length === 0) return;

    syncLockRef.current = true;
    setIsMutating(true);
    try {
      if (!isDemoModeRef.current) {
        const verification = await verifySheetMatchesBaselineBeforeWrite(currentSheet);
        if (verification.networkError) {
          Alert.alert('Sync Failed', verification.networkError);
          return;
        }
        if (!verification.canProceed) {
          return;
        }
      }

      const base = baselineSnapshotRef.current;
      const nextItemsMap = { ...(base ? base.itemsByCategory : itemsByCategory) };
      const sourceCategories = base ? base.categories : categories;

      for (const item of lowStockItems) {
        const catList = [...(nextItemsMap[item.category] || [])];
        const target = catList.find(it => it.name === item.name);
        const rowIndex = target?.rowIndex || item.sheetRowIndex || 7;

        if (!isDemoModeRef.current) {
          await sheetsService.updateCurrentStock(
            currentSheet.id,
            item.category,
            rowIndex,
            item.maxLimit,
            currentSheet.scriptUrl
          );
        }

        nextItemsMap[item.category] = catList.map(it => {
          if (it.rowIndex !== rowIndex) return it;
          const nextStatus = calculateStockStatus(
            item.maxLimit,
            it.minLimit,
            it.maxLimit,
            it.name
          );
          return {
            ...it,
            currentStock: item.maxLimit,
            stockStatus: nextStatus,
            restockQty: calculateRestockQty(item.maxLimit, it.minLimit, it.maxLimit),
            percentOfMax: calculatePercentOfMax(item.maxLimit, it.maxLimit),
          };
        });
      }

      await commitMutationToLocal(currentSheet.id, nextItemsMap, sourceCategories);
      Alert.alert('Restocked!', 'All items updated to Maximum Stock limits in Google Sheets.');
    } catch (err: any) {
      Alert.alert('Restock Failed', err?.message || 'Could not restock all items.');
    } finally {
      syncLockRef.current = false;
      setIsMutating(false);
    }
  };

  // Add or Edit item with pre-write conflict check against Google Sheet
  const handleSaveItem = async (data: {
    name: string;
    unit: string;
    maxLimit: number;
    minLimit: number;
    currentStock: number;
  }) => {
    const currentSheet = activeSheetRef.current;
    if (!currentSheet || syncLockRef.current) return;

    syncLockRef.current = true;
    setIsMutating(true);
    try {
      if (!isDemoModeRef.current) {
        const verification = await verifySheetMatchesBaselineBeforeWrite(currentSheet);
        if (verification.networkError) {
          throw new Error(verification.networkError);
        }
        if (!verification.canProceed) {
          setEditingItem(null);
          return;
        }
      }

      const base = baselineSnapshotRef.current;
      const sourceItemsMap = base ? base.itemsByCategory : itemsByCategory;
      const sourceCategories = base ? base.categories : categories;
      const targetCategory = selectedCategoryRef.current;

      if (editingItem) {
        if (!isDemoModeRef.current) {
          await sheetsService.updateItem(
            currentSheet.id,
            targetCategory,
            editingItem.rowIndex,
            data,
            currentSheet.scriptUrl
          );
        }
        const updatedList = (sourceItemsMap[targetCategory] || []).map(it => {
          if (it.rowIndex !== editingItem.rowIndex) return it;
          return {
            ...it,
            ...data,
            stockStatus: calculateStockStatus(
              data.currentStock,
              data.minLimit,
              data.maxLimit,
              data.name
            ),
            restockQty: calculateRestockQty(data.currentStock, data.minLimit, data.maxLimit),
            percentOfMax: calculatePercentOfMax(data.currentStock, data.maxLimit),
          };
        });
        await commitMutationToLocal(
          currentSheet.id,
          { ...sourceItemsMap, [targetCategory]: updatedList },
          sourceCategories
        );
        setEditingItem(null);
      } else {
        let newRowIndex = 7;
        let capacityWarning: string | undefined;

        if (!isDemoModeRef.current) {
          const res = await sheetsService.addItem(
            currentSheet.id,
            targetCategory,
            data,
            currentSheet.scriptUrl
          );
          newRowIndex = res.rowIndex;
          capacityWarning = res.capacityWarning;
        } else {
          const used = new Set((sourceItemsMap[targetCategory] || []).map(it => it.rowIndex));
          for (let r = 7; r <= 18; r++) {
            if (!used.has(r)) {
              newRowIndex = r;
              break;
            }
          }
        }

        const newItem: InventoryItem = {
          id: `${targetCategory}_${newRowIndex}`,
          category: targetCategory,
          rowIndex: newRowIndex,
          ...data,
          stockStatus: calculateStockStatus(
            data.currentStock,
            data.minLimit,
            data.maxLimit,
            data.name
          ),
          restockQty: calculateRestockQty(data.currentStock, data.minLimit, data.maxLimit),
          percentOfMax: calculatePercentOfMax(data.currentStock, data.maxLimit),
        };

        await commitMutationToLocal(
          currentSheet.id,
          {
            ...sourceItemsMap,
            [targetCategory]: [...(sourceItemsMap[targetCategory] || []), newItem],
          },
          sourceCategories
        );

        if (capacityWarning) {
          Alert.alert('Category Notice', capacityWarning);
        }
      }
    } finally {
      syncLockRef.current = false;
      setIsMutating(false);
    }
  };

  // Add New Category with pre-write conflict check
  const handleAddCategory = async (catName: string) => {
    const currentSheet = activeSheetRef.current;
    if (!currentSheet || syncLockRef.current) return;

    syncLockRef.current = true;
    setIsMutating(true);
    try {
      if (!isDemoModeRef.current) {
        const verification = await verifySheetMatchesBaselineBeforeWrite(currentSheet);
        if (verification.networkError) {
          throw new Error(verification.networkError);
        }
        if (!verification.canProceed) {
          return;
        }
      }

      const base = baselineSnapshotRef.current;
      const sourceItemsMap = base ? base.itemsByCategory : itemsByCategory;
      const sourceCategories = base ? base.categories : categories;

      let dashboardRow = 10 + sourceCategories.length;
      if (!isDemoModeRef.current) {
        const res = await sheetsService.addCategory(
          currentSheet.id,
          catName,
          currentSheet.scriptUrl
        );
        dashboardRow = res.dashboardRow;
      }

      const newSummary: CategorySummary = {
        category: catName,
        rowIndex: dashboardRow,
        totalItems: 0,
        okCount: 0,
        belowMinCount: 0,
        aboveMaxCount: 0,
        percentHealthy: 1.0,
        avgPercentOfMax: 0,
        categoryHealth: '—',
      };

      await commitMutationToLocal(
        currentSheet.id,
        { ...sourceItemsMap, [catName]: [] },
        [...sourceCategories, newSummary]
      );
      selectedCategoryRef.current = catName;
      setSelectedCategory(catName);
      setActiveTab('inventory');
      Alert.alert(
        'Category Added',
        `Tab "${catName}" created from template and linked to Dashboard!A${dashboardRow}.`
      );
    } finally {
      syncLockRef.current = false;
      setIsMutating(false);
    }
  };

  // Switching active sheet cleanly resets state and downloads fresh data for that sheet
  const handleSwitchSheet = async (sheetId: string) => {
    const found = savedSheets.find(s => s.id === sheetId);
    if (found) {
      isDemoModeRef.current = false;
      await StorageService.saveUserSettings({ activeSheetId: sheetId, isDemoMode: false });
      setUserSettings(prev => ({ ...prev, activeSheetId: sheetId, isDemoMode: false }));

      activeSheetRef.current = found;
      baselineSnapshotRef.current = null;
      setActiveSheet(found);
      setKpis(EMPTY_KPIS);
      setCategories([]);
      setItemsByCategory({});
      setLowStockItems([]);
      await StorageService.setActiveSheetId(sheetId);
      setLoadingMessage(`Downloading "${found.label}"...`);
      setIsLoading(true);
      try {
        await downloadSheetToLocal(found);
      } finally {
        setIsLoading(false);
      }
      Alert.alert('Switched Sheet', `Now syncing with "${found.label}".`);
    }
  };

  const handleSignOut = async () => {
    await AuthService.signOut();
    isDemoModeRef.current = false;
    activeSheetRef.current = null;
    baselineSnapshotRef.current = null;
    setUserAccount(null);
    setActiveSheet(null);
    setKpis(EMPTY_KPIS);
    setCategories([]);
    setItemsByCategory({});
    setLowStockItems([]);
    setShowConnectModal(true);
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
      <SafeAreaProvider>
        <ExpoStatusBar style="dark" />
        <ConnectSheetScreen
          initialSheet={activeSheet}
          onConnected={async sheet => {
            isDemoModeRef.current = false;
            setUserSettings(prev => ({
              ...prev,
              activeSheetId: sheet.id,
              isDemoMode: false,
              defaultScriptUrl: sheet.scriptUrl,
            }));
            activeSheetRef.current = sheet;
            baselineSnapshotRef.current = null;
            setActiveSheet(sheet);
            setSavedSheets(prev => [...prev.filter(s => s.id !== sheet.id), sheet]);
            setKpis(EMPTY_KPIS);
            setCategories([]);
            setItemsByCategory({});
            setLowStockItems([]);
            setShowConnectModal(false);
            setLoadingMessage('Downloading Kitchen Sheet...');
            setIsLoading(true);
            try {
              await downloadSheetToLocal(sheet);
            } finally {
              setIsLoading(false);
            }
          }}
          onExploreDemo={() => {
            loadDemoData();
          }}
        />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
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
          isSyncing={isRefreshing || isMutating}
          onRefresh={() =>
            activeSheetRef.current &&
            !isDemoModeRef.current &&
            downloadSheetToLocal(activeSheetRef.current, { isPullRefresh: true })
          }
          onOpenSettings={() => setActiveTab('settings')}
        />

        {/* Tab Screens */}
        <View style={styles.screenContainer}>
          {activeTab === 'dashboard' && (
            <DashboardScreen
              kpis={kpis}
              categories={categories}
              isRefreshing={isRefreshing}
              onRefresh={() =>
                activeSheetRef.current &&
                !isDemoModeRef.current &&
                downloadSheetToLocal(activeSheetRef.current, { isPullRefresh: true })
              }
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
              items={itemsByCategory[selectedCategory] || []}
              isRefreshing={isRefreshing}
              isSyncing={isMutating}
              onRefresh={() =>
                activeSheetRef.current &&
                !isDemoModeRef.current &&
                downloadSheetToLocal(activeSheetRef.current, { isPullRefresh: true })
              }
              onUpdateStock={handleUpdateStock}
              onEditItem={item => {
                setEditingItem(item);
                setAddItemModalVisible(true);
              }}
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
              lowStockItems={lowStockItems}
              isRefreshing={isRefreshing}
              onRefresh={() =>
                activeSheetRef.current &&
                !isDemoModeRef.current &&
                downloadSheetToLocal(activeSheetRef.current, { isPullRefresh: true })
              }
              onRestockItem={handleRestockItem}
              onRestockAll={handleRestockAll}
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
              onSheetUpdated={async updatedSheet => {
                activeSheetRef.current = updatedSheet;
                setActiveSheet(updatedSheet);
                setSavedSheets(prev => [
                  ...prev.filter(s => s.id !== updatedSheet.id),
                  updatedSheet,
                ]);
                if (!isDemoModeRef.current) {
                  await downloadSheetToLocal(updatedSheet);
                }
              }}
              onSwitchSheet={handleSwitchSheet}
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
            onPress={() => setActiveTab('dashboard')}
          >
            <Ionicons
              name={activeTab === 'dashboard' ? 'home' : 'home-outline'}
              size={22}
              color={activeTab === 'dashboard' ? Colors.primary : Colors.textMuted}
            />
            <Text style={[styles.navText, activeTab === 'dashboard' && styles.navTextActive]}>
              Dashboard
            </Text>
          </TouchableOpacity>

          {/* Inventory Tab */}
          <TouchableOpacity
            style={styles.navItem}
            onPress={() => setActiveTab('inventory')}
          >
            <Ionicons
              name={activeTab === 'inventory' ? 'nutrition' : 'nutrition-outline'}
              size={22}
              color={activeTab === 'inventory' ? Colors.primary : Colors.textMuted}
            />
            <Text style={[styles.navText, activeTab === 'inventory' && styles.navTextActive]}>
              Inventory
            </Text>
          </TouchableOpacity>

          {/* Shopping Restock Tab */}
          <TouchableOpacity
            style={styles.navItem}
            onPress={() => setActiveTab('shopping')}
          >
            <View style={{ position: 'relative' }}>
              <Ionicons
                name={activeTab === 'shopping' ? 'cart' : 'cart-outline'}
                size={22}
                color={activeTab === 'shopping' ? Colors.primary : Colors.textMuted}
              />
              {lowStockItems.length > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{lowStockItems.length}</Text>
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
            onPress={() => setActiveTab('settings')}
          >
            <Ionicons
              name={activeTab === 'settings' ? 'settings' : 'settings-outline'}
              size={22}
              color={activeTab === 'settings' ? Colors.primary : Colors.textMuted}
            />
            <Text style={[styles.navText, activeTab === 'settings' && styles.navTextActive]}>
              Settings
            </Text>
          </TouchableOpacity>
        </View>

        {/* Add / Edit Item Modal */}
        <AddEditItemModal
          visible={addItemModalVisible}
          item={editingItem}
          category={selectedCategory}
          onClose={() => {
            setAddItemModalVisible(false);
            setEditingItem(null);
          }}
          onSave={handleSaveItem}
          onDelete={async it => {
            await handleDeleteItem(it.category, it.rowIndex, it.name);
          }}
        />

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
    paddingVertical: 8,
    paddingBottom: 12,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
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
    top: -4,
    right: -10,
    backgroundColor: Colors.dangerText,
    borderRadius: 9,
    minWidth: 18,
    height: 18,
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
