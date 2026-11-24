import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Alert,
} from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { LowStockItem } from '../types';
import { formatStockValue } from '../utils/smartStepper';
import { Ionicons } from '@expo/vector-icons';

interface ShoppingListScreenProps {
  lowStockItems: LowStockItem[];
  isRefreshing: boolean;
  onRefresh: () => void;
  onRestockItem: (item: LowStockItem, newStock: number) => Promise<void>;
  onRestockAll: () => Promise<void>;
}

export const ShoppingListScreen: React.FC<ShoppingListScreenProps> = ({
  lowStockItems,
  isRefreshing,
  onRefresh,
  onRestockItem,
  onRestockAll,
}) => {
  const [restockingId, setRestockingId] = useState<string | null>(null);
  const [isRestockingAll, setIsRestockingAll] = useState(false);

  const handleRestockSingle = async (item: LowStockItem) => {
    const key = `${item.category}_${item.name}`;
    setRestockingId(key);
    try {
      // Restock to maximum limit
      await onRestockItem(item, item.maxLimit);
    } catch (err: any) {
      Alert.alert('Restock Error', err?.message || 'Could not update stock to max limit.');
    } finally {
      setRestockingId(null);
    }
  };

  const handleConfirmRestockAll = () => {
    if (lowStockItems.length === 0) return;
    Alert.alert(
      'Restock All Items?',
      `This will update all ${lowStockItems.length} items to their Maximum Limits in your shared Google Sheet.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restock All',
          style: 'default',
          onPress: async () => {
            setIsRestockingAll(true);
            try {
              await onRestockAll();
            } finally {
              setIsRestockingAll(false);
            }
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      {/* Top Banner & Quick Action */}
      <View style={styles.topBar}>
        <View style={styles.summaryTextGroup}>
          <Text style={styles.summaryTitle}>
            {lowStockItems.length} {lowStockItems.length === 1 ? 'Item' : 'Items'} to Buy
          </Text>
          <Text style={styles.summarySubtitle}>
            Synced live from Dashboard!A45:H56 and category sheets
          </Text>
        </View>

        {lowStockItems.length > 0 && (
          <TouchableOpacity
            style={[styles.restockAllBtn, isRestockingAll && styles.btnDisabled]}
            onPress={handleConfirmRestockAll}
            disabled={isRestockingAll}
          >
            <Ionicons name="checkmark-done" size={16} color={Colors.textLight} />
            <Text style={styles.restockAllBtnText}>Restock All</Text>
          </TouchableOpacity>
        )}
      </View>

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
        {lowStockItems.map((item, idx) => {
          const key = `${item.category}_${item.name}_${idx}`;
          const isBusy = restockingId === `${item.category}_${item.name}`;

          return (
            <View key={key} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.categoryTag}>
                  <Text style={styles.categoryTagText}>{item.category}</Text>
                </View>
                <View style={styles.lowBadge}>
                  <Text style={styles.lowBadgeText}>Below Min</Text>
                </View>
              </View>

              <View style={styles.mainInfoRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemName}>{item.name}</Text>
                  <Text style={styles.stockDetails}>
                    Current: <Text style={styles.boldRed}>{formatStockValue(item.currentStock)}</Text> {item.unit} (Min: {formatStockValue(item.minLimit)} | Max: {formatStockValue(item.maxLimit)})
                  </Text>
                </View>

                {/* Qty to Restock Pill */}
                <View style={styles.qtyBox}>
                  <Text style={styles.qtyLabel}>Need to buy</Text>
                  <Text style={styles.qtyValue}>
                    +{formatStockValue(item.qtyToRestock)} <Text style={styles.qtyUnit}>{item.unit}</Text>
                  </Text>
                </View>
              </View>

              {/* Action: Mark Restocked */}
              <View style={styles.cardFooter}>
                <TouchableOpacity
                  style={[styles.restockButton, isBusy && styles.btnDisabled]}
                  onPress={() => handleRestockSingle(item)}
                  disabled={isBusy}
                  activeOpacity={0.7}
                >
                  <Ionicons name="checkbox-outline" size={18} color={Colors.primaryDark} />
                  <Text style={styles.restockButtonText}>
                    {isBusy ? 'Updating Sheet...' : `Mark Restocked (Set to ${formatStockValue(item.maxLimit)} ${item.unit})`}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}

        {lowStockItems.length === 0 && (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="checkmark-circle" size={48} color={Colors.optimalText} />
            </View>
            <Text style={styles.emptyTitle}>Kitchen is Fully Stocked!</Text>
            <Text style={styles.emptySubtitle}>
              All supplies across every category are above their minimum limits. Nothing needs restocking today.
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  topBar: {
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryTextGroup: {
    flex: 1,
  },
  summaryTitle: {
    fontSize: Typography.fontSizes.lg,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  summarySubtitle: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  restockAllBtn: {
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: BorderRadius.md,
  },
  restockAllBtnText: {
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
    fontSize: Typography.fontSizes.xs,
  },
  listContent: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxxl,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
    borderLeftWidth: 4,
    borderLeftColor: Colors.dangerText,
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  categoryTag: {
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.sm,
  },
  categoryTagText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    fontWeight: Typography.fontWeights.semibold,
  },
  lowBadge: {
    backgroundColor: Colors.dangerBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  lowBadgeText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.dangerText,
    fontWeight: Typography.fontWeights.bold,
  },
  mainInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 4,
  },
  itemName: {
    fontSize: Typography.fontSizes.md,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  stockDetails: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    marginTop: 3,
  },
  boldRed: {
    fontWeight: Typography.fontWeights.bold,
    color: Colors.dangerText,
  },
  qtyBox: {
    backgroundColor: Colors.dangerBg,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
  },
  qtyLabel: {
    fontSize: 9,
    color: Colors.dangerText,
    textTransform: 'uppercase',
    fontWeight: Typography.fontWeights.bold,
  },
  qtyValue: {
    fontSize: Typography.fontSizes.md,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.dangerText,
  },
  qtyUnit: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.regular,
  },
  cardFooter: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    paddingTop: Spacing.sm,
    marginTop: Spacing.sm,
  },
  restockButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primaryTint,
    paddingVertical: 8,
    borderRadius: BorderRadius.md,
  },
  restockButtonText: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primaryDark,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: Spacing.xl,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: Colors.optimalBg,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  emptyTitle: {
    fontSize: Typography.fontSizes.xl,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  emptySubtitle: {
    fontSize: Typography.fontSizes.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
    lineHeight: 20,
  },
});
