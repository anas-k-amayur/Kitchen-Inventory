import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  AccessibilityInfo,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  RefreshControl,
  Alert,
  type LayoutRectangle,
} from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { InventoryItem, RestockEntry, StockPurchase, StockStatus } from '../types';
import { ItemStockCard } from '../components/ItemStockCard';
import { purchaseDateKey } from '../components/PurchaseHistory';
import { QuickEditStockModal } from '../components/QuickEditStockModal';
import { calculateNextStock } from '../utils/smartStepper';
import { getCategoryCapacity } from '../utils/rowMapper';
import { getRestockItemIds } from '../utils/restock';
import { Ionicons } from '@expo/vector-icons';
import PagerView from 'react-native-pager-view';

const PAGE_MARGIN = 8;

interface PagerPosition {
  key: string;
  index: number;
  selected: number;
  target: number | null;
  userSwipe: boolean;
}

interface InventoryScreenProps {
  categories: string[];
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  itemsByCategory: Record<string, InventoryItem[]>;
  restockEntries: readonly RestockEntry[];
  purchases?: readonly StockPurchase[];
  isRefreshing: boolean;
  isSyncing?: boolean;
  onRefresh: () => void;
  onUpdateStock: (category: string, rowIndex: number, newStock: number, itemName: string, unit: string, minLimit: number, maxLimit: number, expectedStock: number) => Promise<void>;
  onEditItem: (item: InventoryItem) => void;
  onDeleteItem: (item: InventoryItem) => Promise<void>;
  onAddItem: (category: string) => void;
}

export const InventoryScreen: React.FC<InventoryScreenProps> = ({
  categories,
  selectedCategory,
  onSelectCategory,
  itemsByCategory,
  restockEntries,
  purchases,
  isRefreshing,
  isSyncing = false,
  onRefresh,
  onUpdateStock,
  onEditItem,
  onDeleteItem,
  onAddItem,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Needs Restock' | 'Above Max' | 'OK'>('All');
  const [quickEditItem, setQuickEditItem] = useState<InventoryItem | null>(null);
  const restockItemIds = useMemo(() => getRestockItemIds(restockEntries), [restockEntries]);

  const activeIndex = Math.max(0, categories.indexOf(selectedCategory));
  const pagerKey = JSON.stringify(categories);
  const pager = useRef<PagerView>(null);
  const pagerPosition = useRef<PagerPosition>({
    key: pagerKey,
    index: activeIndex,
    selected: activeIndex,
    target: null,
    userSwipe: false,
  });
  const reduceMotion = useRef(false);
  const categoryTabs = useRef<ScrollView>(null);
  const tabLayouts = useRef(new Map<string, LayoutRectangle>());
  const tabViewportWidth = useRef(0);
  const tabScrollX = useRef(0);

  const moveToPage = useCallback((index: number) => {
    const position = pagerPosition.current;
    position.userSwipe = false;
    if (!pager.current || position.target === index ||
      (position.target === null && position.index === index)) return;

    position.target = index;
    if (reduceMotion.current) {
      pager.current.setPageWithoutAnimation(index);
    } else {
      pager.current.setPage(index);
    }
  }, []);

  useLayoutEffect(() => {
    const position = pagerPosition.current;
    if (position.key !== pagerKey) {
      pagerPosition.current = {
        key: pagerKey,
        index: activeIndex,
        selected: activeIndex,
        target: null,
        userSwipe: false,
      };
      return;
    }
    if (position.selected === activeIndex) return;
    position.selected = activeIndex;
    moveToPage(activeIndex);
  }, [activeIndex, moveToPage, pagerKey]);

  useEffect(() => {
    let listening = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (listening) reduceMotion.current = value;
    }).catch(() => undefined);
    const preference = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      reduceMotion.current = value;
    });
    return () => {
      listening = false;
      preference.remove();
    };
  }, []);

  const revealTab = useCallback((category: string) => {
    const tab = tabLayouts.current.get(category);
    const width = tabViewportWidth.current;
    if (!tab || !width) return;

    const left = tab.x - Spacing.md;
    const right = tab.x + tab.width + Spacing.md;
    const x = tabScrollX.current;
    if (left < x) {
      categoryTabs.current?.scrollTo({ x: Math.max(left, 0), animated: !reduceMotion.current });
    } else if (right > x + width) {
      categoryTabs.current?.scrollTo({ x: right - width, animated: !reduceMotion.current });
    }
  }, []);

  useEffect(() => {
    revealTab(selectedCategory);
  }, [revealTab, selectedCategory]);

  const selectTab = (index: number) => {
    const category = categories[index];
    if (!category) return;
    pagerPosition.current.selected = index;
    moveToPage(index);
    onSelectCategory(category);
  };

  const handleNativeSelection: NonNullable<React.ComponentProps<typeof PagerView>['onPageSelected']> =
    ({ nativeEvent }) => {
      const position = pagerPosition.current;
      const index = nativeEvent.position;
      if (position.key !== pagerKey || !categories[index]) return;
      position.index = index;
      if (position.target === index) position.target = null;

      // Initial and programmatic selections only acknowledge the pager's position.
      if (!position.userSwipe) return;
      position.userSwipe = false;
      if (position.selected === index) return;
      position.selected = index;
      onSelectCategory(categories[index]);
    };

  const handleNativeScrollState: NonNullable<React.ComponentProps<typeof PagerView>['onPageScrollStateChanged']> =
    ({ nativeEvent }) => {
      const position = pagerPosition.current;
      if (position.key !== pagerKey || nativeEvent.pageScrollState !== 'dragging') return;
      position.userSwipe = true;
      position.target = null;
    };

  const recentPurchases = useMemo(() => {
    const byCategory = new Map<string, Map<number, StockPurchase>>();
    for (const purchase of purchases ?? []) {
      const byRow = byCategory.get(purchase.category) ?? new Map<number, StockPurchase>();
      const current = byRow.get(purchase.rowIndex);
      if (!current || purchaseDateKey(purchase.purchasedAt) >= purchaseDateKey(current.purchasedAt)) {
        byRow.set(purchase.rowIndex, purchase);
      }
      byCategory.set(purchase.category, byRow);
    }
    return byCategory;
  }, [purchases]);

  const capacity = getCategoryCapacity(selectedCategory, itemsByCategory[selectedCategory] || []);
  const canAddItem = categories.includes(selectedCategory) && !capacity.isFull;
  const filters: { value: typeof statusFilter; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
    { value: 'All', label: 'All', icon: 'apps-outline' },
    { value: 'Needs Restock', label: 'Needs Restock', icon: 'alert-circle-outline' },
    { value: 'Above Max', label: 'Above Max', icon: 'arrow-up-circle-outline' },
    { value: 'OK', label: 'OK', icon: 'checkmark-circle-outline' },
  ];

  const handleStepStock = async (item: InventoryItem, direction: 'increment' | 'decrement') => {
    const nextStock = calculateNextStock(item.currentStock, direction, item.unit);
    try {
      await onUpdateStock(
        item.category,
        item.rowIndex,
        nextStock,
        item.name,
        item.unit,
        item.minLimit,
        item.maxLimit,
        item.currentStock
      );
    } catch (err: any) {
      Alert.alert('Update Failed', err?.message || 'Could not update stock level.');
    }
  };

  const handleSaveExactStock = async (newStock: number) => {
    if (!quickEditItem) return;
    try {
      await onUpdateStock(
        quickEditItem.category,
        quickEditItem.rowIndex,
        newStock,
        quickEditItem.name,
        quickEditItem.unit,
        quickEditItem.minLimit,
        quickEditItem.maxLimit,
        quickEditItem.currentStock
      );
    } catch (err: any) {
      Alert.alert('Update Failed', err?.message || 'Could not update stock level.');
    }
  };

  const renderCategory = (category: string, isSelected: boolean) => {
    const pageItems = itemsByCategory[category] || [];
    const query = searchQuery.trim().toLowerCase();
    const filteredItems = pageItems.filter(item =>
      item.name.toLowerCase().includes(query) &&
      (statusFilter === 'All' || item.stockStatus === statusFilter ||
        (statusFilter === 'Needs Restock' && restockItemIds.has(item.id)))
    );
    return (
      <ScrollView
        style={styles.pageList}
        contentContainerStyle={styles.listContent}
        scrollEnabled={isSelected}
        refreshControl={isSelected ? (
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
            colors={[Colors.primary]}
          />
        ) : undefined}
        showsVerticalScrollIndicator={false}
      >
        {filteredItems.map(item => (
          <ItemStockCard
            key={item.id}
            item={item}
            lastPurchase={recentPurchases.get(category)?.get(item.rowIndex)}
            disabled={!isSelected || isRefreshing || isSyncing}
            onIncrement={() => handleStepStock(item, 'increment')}
            onDecrement={() => handleStepStock(item, 'decrement')}
            onTapNumber={() => setQuickEditItem(item)}
            onEdit={() => onEditItem(item)}
            onDelete={() => {
              Alert.alert(
                'Delete Item',
                `Are you sure you want to delete "${item.name}" from ${item.category}? This will clear it from Google Sheet while keeping all formula columns intact.`,
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                      try {
                        await onDeleteItem(item);
                      } catch (error: any) {
                        Alert.alert('Delete Failed', error?.message || 'The item could not be deleted.');
                      }
                    },
                  },
                ]
              );
            }}
          />
        ))}

        {filteredItems.length === 0 && (
          <View style={styles.emptyContainer}>
            <Ionicons name="nutrition-outline" size={48} color={Colors.textMuted} />
            <Text style={styles.emptyTitle}>No items found</Text>
            <Text style={styles.emptySubtitle}>
              {searchQuery
                ? `No items matching "${searchQuery}" in ${category}.`
                : statusFilter === 'All'
                  ? `No items in ${category} yet.`
                  : statusFilter === 'Needs Restock'
                  ? `Nothing in ${category} needs restocking.`
                  : `No items match this filter in ${category}.`}
            </Text>
          </View>
        )}
      </ScrollView>
    );
  };

  return (
    <View style={styles.container}>
      {/* Horizontal Category Tabs */}
      <View style={styles.tabsWrapper}>
        <ScrollView
          ref={categoryTabs}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsScroll}
          onLayout={({ nativeEvent }) => {
            tabViewportWidth.current = nativeEvent.layout.width;
            revealTab(selectedCategory);
          }}
          onScroll={({ nativeEvent }) => {
            tabScrollX.current = nativeEvent.contentOffset.x;
          }}
          scrollEventThrottle={16}
        >
          {categories.map((cat, index) => {
            const isSelected = cat === selectedCategory;
            return (
              <TouchableOpacity
                key={cat}
                accessibilityRole="tab"
                accessibilityState={{ selected: isSelected }}
                style={[styles.tabPill, isSelected && styles.tabPillSelected]}
                onLayout={({ nativeEvent }) => {
                  tabLayouts.current.set(cat, nativeEvent.layout);
                  if (isSelected) revealTab(cat);
                }}
                onPress={() => selectTab(index)}
              >
                <Text style={[styles.tabText, isSelected && styles.tabTextSelected]}>
                  {cat}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Search Bar + Capacity Counter */}
      <View style={styles.searchSection}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color={Colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder={`Search items in ${selectedCategory}...`}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholderTextColor={Colors.textMuted}
          />
          {searchQuery ? (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Capacity and add action */}
        <View style={styles.capacityRow}>
          <View style={[styles.capacityBadge, capacity.isFull && styles.capacityBadgeFull]}>
            <Ionicons
              name={capacity.isFull ? 'alert-circle' : 'layers-outline'}
              size={14}
              color={capacity.isFull ? Colors.dangerText : Colors.primaryDark}
            />
            <Text
              style={[
                styles.capacityText,
                capacity.isFull && { color: Colors.dangerText, fontWeight: '700' },
              ]}
            >
              {capacity.occupiedRows} / {capacity.totalRows} items used
            </Text>
          </View>
          {canAddItem && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Add item in ${selectedCategory}`}
              style={styles.addItemButton}
              onPress={() => onAddItem(selectedCategory)}
              activeOpacity={0.8}
            >
              <Ionicons name="add" size={20} color={Colors.textLight} />
              <Text style={styles.addItemText}>Add Item</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Status Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.statusPillsRow}
        >
          {filters.map(({ value, label, icon }) => {
            const isSelected = statusFilter === value;
            return (
              <TouchableOpacity
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={[styles.filterPill, isSelected && styles.filterPillSelected]}
                onPress={() => setStatusFilter(value)}
              >
                <Ionicons name={icon} size={14} color={isSelected ? Colors.textLight : Colors.textSecondary} />
                <Text style={[styles.filterText, isSelected && styles.filterTextSelected]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Inventory category pages */}
      {categories.length > 0 ? (
        <PagerView
          key={pagerKey}
          ref={pager}
          style={styles.listViewport}
          initialPage={activeIndex}
          pageMargin={PAGE_MARGIN}
          offscreenPageLimit={1}
          overScrollMode="never"
          scrollEnabled={categories.length > 1}
          onPageSelected={handleNativeSelection}
          onPageScrollStateChanged={handleNativeScrollState}
        >
          {categories.map((category, index) => {
            const isSelected = index === activeIndex;
            return (
              <View
                key={category}
                collapsable={false}
                style={styles.categoryPage}
                accessibilityElementsHidden={!isSelected}
                importantForAccessibility={isSelected ? 'auto' : 'no-hide-descendants'}
              >
                {renderCategory(category, isSelected)}
              </View>
            );
          })}
        </PagerView>
      ) : <View style={styles.listViewport} />}

      {/* Quick Edit Exact Number Modal */}
      <QuickEditStockModal
        visible={quickEditItem !== null}
        item={quickEditItem}
        onClose={() => setQuickEditItem(null)}
        onSave={handleSaveExactStock}
      />

    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  tabsWrapper: {
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    paddingVertical: Spacing.sm,
  },
  tabsScroll: {
    paddingHorizontal: Spacing.md,
    gap: 8,
  },
  tabPill: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  tabPillSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  tabText: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.medium,
    color: Colors.textSecondary,
  },
  tabTextSelected: {
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
  },
  searchSection: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xs,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    height: 40,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: Typography.fontSizes.sm,
    color: Colors.textPrimary,
  },
  capacityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  capacityBadge: {
    flexDirection: 'row',
    flexShrink: 1,
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primaryTint,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.sm,
  },
  capacityBadgeFull: {
    backgroundColor: Colors.dangerBg,
  },
  capacityText: {
    flexShrink: 1,
    fontSize: Typography.fontSizes.xs,
    color: Colors.primaryDark,
    fontWeight: Typography.fontWeights.medium,
  },
  addItemButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    minHeight: 44,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    backgroundColor: Colors.primary,
  },
  addItemText: {
    flexShrink: 1,
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textLight,
  },
  statusPillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginVertical: Spacing.sm,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  filterPillSelected: {
    backgroundColor: Colors.primaryDark,
    borderColor: Colors.primaryDark,
  },
  filterText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    fontWeight: Typography.fontWeights.medium,
  },
  filterTextSelected: {
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
  },
  listViewport: { flex: 1 },
  categoryPage: { width: '100%', height: '100%' },
  pageList: { flex: 1 },
  listContent: {
    paddingTop: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xxxl,
  },
  emptyTitle: {
    fontSize: Typography.fontSizes.md,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
    marginTop: Spacing.md,
  },
  emptySubtitle: {
    fontSize: Typography.fontSizes.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 240,
  },
});
