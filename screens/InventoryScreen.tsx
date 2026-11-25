import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  RefreshControl,
  Alert,
} from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { InventoryItem, StockStatus } from '../types';
import { ItemStockCard } from '../components/ItemStockCard';
import { QuickEditStockModal } from '../components/QuickEditStockModal';
import { calculateNextStock } from '../utils/smartStepper';
import { getCategoryCapacity } from '../utils/rowMapper';
import { Ionicons } from '@expo/vector-icons';

interface InventoryScreenProps {
  categories: string[];
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  items: InventoryItem[];
  isRefreshing: boolean;
  isSyncing?: boolean;
  onRefresh: () => void;
  onUpdateStock: (category: string, rowIndex: number, newStock: number, itemName: string, unit: string, minLimit: number, maxLimit: number) => Promise<void>;
  onEditItem: (item: InventoryItem) => void;
  onDeleteItem: (category: string, rowIndex: number, itemName: string) => Promise<void>;
  onAddItem: (category: string) => void;
}

export const InventoryScreen: React.FC<InventoryScreenProps> = ({
  categories,
  selectedCategory,
  onSelectCategory,
  items,
  isRefreshing,
  isSyncing = false,
  onRefresh,
  onUpdateStock,
  onEditItem,
  onDeleteItem,
  onAddItem,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Below Min' | 'Above Max' | 'OK'>('All');
  const [quickEditItem, setQuickEditItem] = useState<InventoryItem | null>(null);

  // Category capacity
  const capacity = getCategoryCapacity(selectedCategory, items);

  // Filter items
  const filteredItems = items.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'All' ? true : item.stockStatus === statusFilter;
    return matchesSearch && matchesStatus;
  });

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
        item.maxLimit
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
        quickEditItem.maxLimit
      );
    } catch (err: any) {
      Alert.alert('Update Failed', err?.message || 'Could not update stock level.');
    }
  };

  return (
    <View style={styles.container}>
      {/* Horizontal Category Tabs */}
      <View style={styles.tabsWrapper}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsScroll}
        >
          {categories.map(cat => {
            const isSelected = cat === selectedCategory;
            return (
              <TouchableOpacity
                key={cat}
                style={[styles.tabPill, isSelected && styles.tabPillSelected]}
                onPress={() => onSelectCategory(cat)}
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
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Capacity Indicator (Pre-formatted 12 rows max) */}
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
              {capacity.occupiedRows} / {capacity.totalRows} items used (Rows 7-18)
            </Text>
          </View>
        </View>

        {/* Status Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.statusPillsRow}
        >
          {(['All', 'Below Min', 'Above Max', 'OK'] as const).map(filter => {
            const isSelected = statusFilter === filter;
            return (
              <TouchableOpacity
                key={filter}
                style={[styles.filterPill, isSelected && styles.filterPillSelected]}
                onPress={() => setStatusFilter(filter)}
              >
                <Text style={[styles.filterText, isSelected && styles.filterTextSelected]}>
                  {filter === 'Below Min' ? 'Low Stock' : filter}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Items List */}
      <ScrollView
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
            colors={[Colors.primary]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {filteredItems.map(item => (
          <ItemStockCard
            key={item.id}
            item={item}
            disabled={isRefreshing || isSyncing}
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
                    onPress: () => onDeleteItem(item.category, item.rowIndex, item.name),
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
                ? `No items matching "${searchQuery}" in ${selectedCategory}.`
                : `No items in ${selectedCategory} yet.`}
            </Text>
            {!capacity.isFull && (
              <TouchableOpacity
                style={styles.emptyAddBtn}
                onPress={() => onAddItem(selectedCategory)}
              >
                <Ionicons name="add" size={16} color={Colors.textLight} />
                <Text style={styles.emptyAddBtnText}>Add First Item</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </ScrollView>

      {/* Quick Edit Exact Number Modal */}
      <QuickEditStockModal
        visible={quickEditItem !== null}
        item={quickEditItem}
        onClose={() => setQuickEditItem(null)}
        onSave={handleSaveExactStock}
      />

      {/* Floating Add Item Button */}
      {!capacity.isFull && (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => onAddItem(selectedCategory)}
          activeOpacity={0.8}
        >
          <Ionicons name="add" size={26} color={Colors.textLight} />
        </TouchableOpacity>
      )}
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
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  capacityBadge: {
    flexDirection: 'row',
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
    fontSize: Typography.fontSizes.xs,
    color: Colors.primaryDark,
    fontWeight: Typography.fontWeights.medium,
  },
  statusPillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginVertical: Spacing.sm,
  },
  filterPill: {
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
  listContent: {
    padding: Spacing.lg,
    paddingBottom: 80,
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
  emptyAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.lg,
  },
  emptyAddBtnText: {
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
    fontSize: Typography.fontSizes.sm,
  },
  fab: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 6,
  },
});
