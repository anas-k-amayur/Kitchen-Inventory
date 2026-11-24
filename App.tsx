import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  ActivityIndicator,
  Alert,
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
import { calculateCategoryHealth, calculateStockStatus } from './utils/statusCalculator';
import { Ionicons } from '@expo/vector-icons';

type Tab = 'dashboard' | 'inventory' | 'shopping' | 'settings';

export default function App() {
  const [isLoading, setIsLoading] = useState(true);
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

  // Core Data
  const [kpis, setKpis] = useState<DashboardKPIs>(INITIAL_MOCK_KPIS);
  const [categories, setCategories] = useState<CategorySummary[]>(INITIAL_MOCK_CATEGORIES);
  const [selectedCategory, setSelectedCategory] = useState<string>('Spices');
  const [itemsByCategory, setItemsByCategory] = useState<Record<string, InventoryItem[]>>(INITIAL_MOCK_ITEMS);
  const [lowStockItems, setLowStockItems] = useState<LowStockItem[]>(INITIAL_MOCK_LOW_STOCK);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncedTime, setLastSyncedTime] = useState<string>('');

  // Modals
  const [addItemModalVisible, setAddItemModalVisible] = useState(false);
  const [addCategoryModalVisible, setAddCategoryModalVisible] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);

  // App initialization
  useEffect(() => {
    async function setupApp() {
      try {
        const account = await AuthService.init();
        setUserAccount(account);

        const settings = await StorageService.getUserSettings();
        setUserSettings(settings);

        const sheets = await StorageService.getSavedSheets();
        setSavedSheets(sheets);

        const activeId = await StorageService.getActiveSheetId();
        if (activeId) {
          const found = sheets.find(s => s.id === activeId);
          if (found) {
            setActiveSheet(found);
            await loadSheetData(activeId);
          } else if (settings.isDemoMode) {
            loadDemoData();
          } else {
            setShowConnectModal(true);
          }
        } else if (settings.isDemoMode) {
          loadDemoData();
        } else {
          // First launch: show Connect Sheet Screen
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

  const loadDemoData = () => {
    const demoSheet: ConnectedSheet = {
      id: 'demo-kitchen-sheet-12345',
      title: 'Home Kitchen Inventory (Demo)',
      url: 'https://docs.google.com/spreadsheets/d/demo-kitchen-sheet-12345/edit',
      label: 'Home Kitchen',
      lastSynced: 'Just now',
      isEditor: true,
    };
    setActiveSheet(demoSheet);
    setKpis(INITIAL_MOCK_KPIS);
    setCategories(INITIAL_MOCK_CATEGORIES);
    setItemsByCategory(INITIAL_MOCK_ITEMS);
    setLowStockItems(INITIAL_MOCK_LOW_STOCK);
    setSelectedCategory('Spices');
    setLastSyncedTime('Just now (Demo)');
    setShowConnectModal(false);
  };

  const loadSheetData = async (sheetId: string) => {
    setIsRefreshing(true);
    try {
      const currentSheet = savedSheets.find(s => s.id === sheetId) || activeSheet;
      const scriptUrl = currentSheet?.scriptUrl;
      const { kpis: newKpis, categories: newCats, lowStock: newLow } =
        await sheetsService.fetchDashboardData(sheetId, scriptUrl);

      setKpis(newKpis);
      setCategories(newCats);
      setLowStockItems(newLow);

      if (newCats.length > 0 && !newCats.some(c => c.category === selectedCategory)) {
        setSelectedCategory(newCats[0].category);
      }

      // Fetch items for the active category
      const activeCat = selectedCategory || (newCats[0] ? newCats[0].category : 'Spices');
      const catItems = await sheetsService.fetchCategoryItems(sheetId, activeCat, scriptUrl);
      setItemsByCategory(prev => ({ ...prev, [activeCat]: catItems }));

      const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setLastSyncedTime(nowStr);

      // Save offline snapshot
      await StorageService.saveSnapshot(newKpis, newCats, { ...itemsByCategory, [activeCat]: catItems }, newLow);
    } catch (err: any) {
      console.warn('Could not sync with Google Sheets, loading local cache:', err);
      const cached = await StorageService.getSnapshot();
      setKpis(cached.kpis);
      setCategories(cached.categories);
      setItemsByCategory(cached.itemsByCategory);
      setLowStockItems(cached.lowStock);
      setLastSyncedTime('Offline cache');
    } finally {
      setIsRefreshing(false);
    }
  };

  // Re-fetch items whenever selected category changes
  const handleSelectCategory = async (catName: string) => {
    setSelectedCategory(catName);
    setActiveTab('inventory');

    if (activeSheet && !userSettings.isDemoMode) {
      if (!itemsByCategory[catName] || itemsByCategory[catName].length === 0) {
        try {
          const items = await sheetsService.fetchCategoryItems(activeSheet.id, catName, activeSheet.scriptUrl);
          setItemsByCategory(prev => ({ ...prev, [catName]: items }));
        } catch (e) {
          console.warn('Failed to load items for category:', e);
        }
      }
    }
  };

  // Fast 1-tap stock update: Col E write-back with optimistic UI
  const handleUpdateStock = async (
    category: string,
    rowIndex: number,
    newStock: number,
    itemName: string,
    unit: string,
    minLimit: number,
    maxLimit: number
  ) => {
    // 1. Optimistic UI update
    setItemsByCategory(prev => {
      const list = prev[category] || [];
      const updated = list.map(it => {
        if (it.rowIndex === rowIndex) {
          const nextStatus = calculateStockStatus(newStock, minLimit, maxLimit, itemName);
          return {
            ...it,
            currentStock: newStock,
            stockStatus: nextStatus,
            restockQty: nextStatus === 'Below Min' ? maxLimit - newStock : 0,
            percentOfMax: maxLimit > 0 ? Math.round((newStock / maxLimit) * 1000) / 1000 : 0,
          };
        }
        return it;
      });
      return { ...prev, [category]: updated };
    });

    // Check instant notification alerts
    await NotificationService.checkAndTriggerInstantAlert(itemName, unit, newStock, minLimit, maxLimit);

    // 2. Perform write to Col E in Google Sheets
    if (activeSheet && !userSettings.isDemoMode) {
      try {
        await sheetsService.updateCurrentStock(
          activeSheet.id,
          category,
          rowIndex,
          newStock,
          activeSheet.scriptUrl
        );
      } catch (err: any) {
        Alert.alert('Sheet Sync Notice', 'Stock updated locally. Change queued to sync once connected.');
      }
    }

    // Refresh KPIs and summary locally
    recalculateLocalSummary();
  };

  // Delete item from active category (clears Cols A:E in Google Sheet, keeps formulas safe!)
  const handleDeleteItem = async (category: string, rowIndex: number, itemName: string) => {
    if (!activeSheet) return;

    // 1. Optimistic local update
    setItemsByCategory(prev => {
      const list = prev[category] || [];
      const updated = list.filter(it => it.rowIndex !== rowIndex);
      return { ...prev, [category]: updated };
    });

    // 2. Perform clear in Google Sheets
    if (activeSheet && !userSettings.isDemoMode) {
      try {
        await sheetsService.deleteItem(activeSheet.id, category, rowIndex, activeSheet.scriptUrl);
        Alert.alert('Item Deleted', `"${itemName}" was removed from Google Sheet. All formulas preserved.`);
      } catch (err: any) {
        Alert.alert('Sheet Sync Notice', `Item removed locally, but could not sync: ${err?.message || 'Check connection'}`);
      }
    } else {
      Alert.alert('Item Deleted', `"${itemName}" was removed.`);
    }

    // 3. Recalculate summary & update snapshot
    recalculateLocalSummary();
  };

  // Recalculates KPIs and Low Stock list from current items
  const recalculateLocalSummary = () => {
    let total = 0;
    let opt = 0;
    let below = 0;
    let above = 0;
    const newLowList: LowStockItem[] = [];

    Object.entries(itemsByCategory).forEach(([catName, list]) => {
      list.forEach(item => {
        total++;
        if (item.stockStatus === 'OK') opt++;
        else if (item.stockStatus === 'Below Min') {
          below++;
          newLowList.push({
            category: catName,
            name: item.name,
            unit: item.unit,
            currentStock: item.currentStock,
            minLimit: item.minLimit,
            maxLimit: item.maxLimit,
            qtyToRestock: item.maxLimit - item.currentStock,
            status: 'Below Min',
            sheetRowIndex: item.rowIndex,
          });
        } else if (item.stockStatus === 'Above Max') above++;
      });
    });

    setKpis({ totalItems: total, optimal: opt, belowMin: below, aboveMax: above });
    setLowStockItems(newLowList);
  };

  // Restock single item to its maxLimit
  const handleRestockItem = async (item: LowStockItem, newStock: number) => {
    const catItems = itemsByCategory[item.category] || [];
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

  // Restock all low items
  const handleRestockAll = async () => {
    for (const item of lowStockItems) {
      await handleRestockItem(item, item.maxLimit);
    }
    Alert.alert('Restocked!', 'All items updated to Maximum Stock limits in Google Sheets.');
  };

  // Add Item to active category
  const handleSaveItem = async (data: {
    name: string;
    unit: string;
    maxLimit: number;
    minLimit: number;
    currentStock: number;
  }) => {
    if (!activeSheet) return;

    if (editingItem) {
      // Update item
      await sheetsService.updateItem(
        activeSheet.id,
        selectedCategory,
        editingItem.rowIndex,
        data,
        activeSheet.scriptUrl
      );
      setItemsByCategory(prev => {
        const list = prev[selectedCategory] || [];
        const updated = list.map(it => (it.rowIndex === editingItem.rowIndex ? { ...it, ...data } : it));
        return { ...prev, [selectedCategory]: updated };
      });
      setEditingItem(null);
    } else {
      // Add new item
      const res = await sheetsService.addItem(
        activeSheet.id,
        selectedCategory,
        data,
        activeSheet.scriptUrl
      );
      const newItem: InventoryItem = {
        id: `${selectedCategory}_${res.rowIndex}`,
        category: selectedCategory,
        rowIndex: res.rowIndex,
        ...data,
        stockStatus: calculateStockStatus(data.currentStock, data.minLimit, data.maxLimit, data.name),
        restockQty: data.currentStock < data.minLimit ? data.maxLimit - data.currentStock : 0,
        percentOfMax: data.maxLimit > 0 ? data.currentStock / data.maxLimit : 0,
      };

      setItemsByCategory(prev => ({
        ...prev,
        [selectedCategory]: [...(prev[selectedCategory] || []), newItem],
      }));

      if (res.capacityWarning) {
        Alert.alert('Category Notice', res.capacityWarning);
      }
    }

    recalculateLocalSummary();
  };

  // Add New Category (duplicates Category Template)
  const handleAddCategory = async (catName: string) => {
    if (!activeSheet) return;
    const res = await sheetsService.addCategory(activeSheet.id, catName, activeSheet.scriptUrl);

    const newSummary: CategorySummary = {
      category: catName,
      rowIndex: res.dashboardRow,
      totalItems: 0,
      okCount: 0,
      belowMinCount: 0,
      aboveMaxCount: 0,
      percentHealthy: 1.0,
      avgPercentOfMax: 0,
      categoryHealth: '—',
    };

    setCategories(prev => [...prev, newSummary]);
    setItemsByCategory(prev => ({ ...prev, [catName]: [] }));
    setSelectedCategory(catName);
    setActiveTab('inventory');
    Alert.alert('Category Added', `Tab "${catName}" created from template and linked to Dashboard!A${res.dashboardRow}.`);
  };

  // Switching active sheet
  const handleSwitchSheet = async (sheetId: string) => {
    const found = savedSheets.find(s => s.id === sheetId);
    if (found) {
      setActiveSheet(found);
      await StorageService.setActiveSheetId(sheetId);
      await loadSheetData(sheetId);
      Alert.alert('Switched Sheet', `Now syncing with "${found.label}".`);
    }
  };

  const handleSignOut = async () => {
    await AuthService.signOut();
    setUserAccount(null);
    setActiveSheet(null);
    setShowConnectModal(true);
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={styles.loadingText}>Connecting to Kitchen Sheet...</Text>
      </View>
    );
  }

  // If first launch or switching sheet
  if (showConnectModal || !activeSheet) {
    return (
      <SafeAreaProvider>
        <ExpoStatusBar style="dark" />
        <ConnectSheetScreen
          initialSheet={activeSheet}
          onConnected={sheet => {
            setActiveSheet(sheet);
            setSavedSheets(prev => [...prev.filter(s => s.id !== sheet.id), sheet]);
            setShowConnectModal(false);
            loadSheetData(sheet.id);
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
          isSyncing={isRefreshing}
          onRefresh={() => activeSheet && loadSheetData(activeSheet.id)}
          onOpenSettings={() => setActiveTab('settings')}
        />

        {/* Tab Screens */}
        <View style={styles.screenContainer}>
          {activeTab === 'dashboard' && (
            <DashboardScreen
              kpis={kpis}
              categories={categories}
              isRefreshing={isRefreshing}
              onRefresh={() => activeSheet && loadSheetData(activeSheet.id)}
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
              onRefresh={() => activeSheet && loadSheetData(activeSheet.id)}
              onUpdateStock={handleUpdateStock}
              onEditItem={item => {
                setEditingItem(item);
                setAddItemModalVisible(true);
              }}
              onDeleteItem={handleDeleteItem}
              onAddItem={cat => {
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
              onRefresh={() => activeSheet && loadSheetData(activeSheet.id)}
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
