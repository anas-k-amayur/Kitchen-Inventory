import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PurchaseDetails, PurchaseEntryForm } from '../components/PurchaseHistory';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { LowStockItem, RestockEntry } from '../types';
import { formatStockValue } from '../utils/smartStepper';

interface ShoppingListScreenProps {
  restockEntries: readonly RestockEntry[];
  isRefreshing: boolean;
  onRefresh: () => void;
  onEditItem: (item: LowStockItem) => void;
  onRestockItem: (item: LowStockItem, newStock: number) => Promise<void>;
  onPurchaseRestock: (item: LowStockItem, details: PurchaseDetails, stockAdded: number) => Promise<void>;
  onManageGroups: () => void;
  purchaseRestockUpgradeRequired?: boolean;
  purchaseUnitAndDeleteUpgradeRequired?: boolean;
}

function itemKey(item: LowStockItem): string {
  return JSON.stringify([item.category, item.sheetRowIndex ?? item.name]);
}

function PriorityBadge({ emergency, group = false }: { emergency: boolean; group?: boolean }) {
  return (
    <View style={[styles.lowBadge, emergency && styles.emergencyBadge]}>
      {emergency && <Ionicons name="warning-outline" size={14} color={Colors.textLight} />}
      <Text style={[styles.lowBadgeText, emergency && styles.emergencyBadgeText]}>
        {emergency ? 'Emergency' : group ? 'Normal' : 'Below Min'}
      </Text>
    </View>
  );
}

export const ShoppingListScreen: React.FC<ShoppingListScreenProps> = ({
  restockEntries,
  isRefreshing,
  onRefresh,
  onEditItem,
  onRestockItem,
  onPurchaseRestock,
  onManageGroups,
  purchaseRestockUpgradeRequired = false,
  purchaseUnitAndDeleteUpgradeRequired = false,
}) => {
  const [restockingId, setRestockingId] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const [purchasingItem, setPurchasingItem] = useState<LowStockItem | null>(null);
  const [savingPurchase, setSavingPurchase] = useState(false);

  const handleRestockSingle = async (item: LowStockItem) => {
    setRestockingId(itemKey(item));
    try {
      await onRestockItem(item, item.maxLimit);
    } catch (error) {
      Alert.alert('Restock Error', error instanceof Error ? error.message : 'Could not update stock to max limit.');
    } finally {
      setRestockingId(null);
    }
  };

  const toggleGroup = (id: string) => setExpandedGroups(current => {
    const expanded = new Set(current);
    if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);
    return expanded;
  });

  const renderItem = (item: LowStockItem, emergency: boolean, grouped: boolean) => {
    const key = itemKey(item);
    const hasItemRow = item.sheetRowIndex !== undefined;
    const isBusy = restockingId === key;
    return (
      <View key={key} style={grouped ? styles.alternative : [styles.card, emergency && styles.emergencyCard]}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={'Edit ' + item.name + ' in ' + item.category}
          accessibilityValue={{
            text: 'Current stock ' + formatStockValue(item.currentStock) + ' ' + item.unit +
              '. Need to buy ' + formatStockValue(item.qtyToRestock) + ' ' + item.unit + '.',
          }}
          onPress={() => onEditItem(item)}
          disabled={!hasItemRow}
          activeOpacity={0.7}
        >
          <View style={styles.cardHeader}>
            <View style={styles.categoryTag}>
              <Text style={styles.categoryTagText}>{item.category}</Text>
            </View>
            {!grouped && <PriorityBadge emergency={emergency} />}
          </View>
          <View style={styles.mainInfoRow}>
            <View style={styles.itemDetails}>
              <View style={styles.itemNameRow}>
                <Text style={styles.itemName}>{item.name}</Text>
                {hasItemRow && <Ionicons name="create-outline" size={16} color={Colors.primaryDark} />}
              </View>
              <Text style={styles.stockDetails}>
                Current stock <Text style={styles.boldRed}>{formatStockValue(item.currentStock)}</Text> {item.unit}
              </Text>
              <Text style={styles.stockDetails}>
                Min {formatStockValue(item.minLimit)} · Max {formatStockValue(item.maxLimit)}
              </Text>
            </View>
            <View style={styles.qtyBox}>
              <Text style={styles.qtyLabel}>Need to buy</Text>
              <Text style={styles.qtyValue}>
                +{formatStockValue(item.qtyToRestock)} <Text style={styles.qtyUnit}>{item.unit}</Text>
              </Text>
            </View>
          </View>
        </TouchableOpacity>
        <View style={styles.cardFooter}>
          {!grouped && (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.restockButton, (!hasItemRow || isBusy) && styles.btnDisabled]}
              onPress={() => void handleRestockSingle(item)}
              disabled={!hasItemRow || restockingId !== null}
            >
              <Ionicons name="checkbox-outline" size={18} color={Colors.primaryDark} />
              <Text style={styles.restockButtonText}>
                {isBusy ? 'Updating stock…' : 'Mark Restocked (Set to ' + formatStockValue(item.maxLimit) + ' ' + item.unit + ')'}
              </Text>
            </TouchableOpacity>
          )}
          {(grouped || !purchaseRestockUpgradeRequired) && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={(grouped ? 'Restock ' : 'Record purchase for ') + item.name}
              style={[styles.restockButton, (!hasItemRow || purchaseRestockUpgradeRequired) && styles.btnDisabled]}
              onPress={() => setPurchasingItem(item)}
              disabled={!hasItemRow || purchaseRestockUpgradeRequired || restockingId !== null}
            >
              <Ionicons name="cart-outline" size={18} color={Colors.primaryDark} />
              <Text style={styles.restockButtonText}>{grouped ? 'Restock' : 'Record Purchase'}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <Text style={styles.summaryTitle}>
          {restockEntries.length} {restockEntries.length === 1 ? 'Item' : 'Items'} to Buy
        </Text>
        <TouchableOpacity accessibilityRole="button" onPress={onManageGroups} style={styles.manageButton}>
          <Ionicons name="layers-outline" size={18} color={Colors.primary} />
          <Text style={styles.restockButtonText}>Manage Groups</Text>
        </TouchableOpacity>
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
        {purchaseRestockUpgradeRequired && restockEntries.some(entry => entry.type === 'group') && (
          <Text style={styles.upgradeText}>Update the Google Sheets connection script to restock substitute groups.</Text>
        )}
        {restockEntries.map(entry => {
          const emergency = entry.priority === 'emergency';
          if (entry.type === 'item') return renderItem(entry.item, emergency, false);
          const { group, alternatives } = entry;
          const expanded = expandedGroups.has(group.id);
          return (
            <View key={group.id} style={[styles.card, emergency && styles.emergencyCard]}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={group.name + ', Buy Any One, ' + (emergency ? 'Emergency' : 'Normal')}
                accessibilityState={{ expanded }}
                onPress={() => toggleGroup(group.id)}
                style={styles.groupHeader}
              >
                <View style={styles.itemDetails}>
                  <Text style={styles.itemName}>{group.name}</Text>
                  <Text style={styles.stockDetails}>
                    Buy Any One · {alternatives.length} {alternatives.length === 1 ? 'alternative' : 'alternatives'}
                  </Text>
                </View>
                <PriorityBadge emergency={emergency} group />
                <Ionicons name={expanded ? 'chevron-up-outline' : 'chevron-down-outline'} size={20} color={Colors.primary} />
              </TouchableOpacity>
              {expanded && alternatives.map(item => renderItem(item, false, true))}
            </View>
          );
        })}
        {restockEntries.length === 0 && (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="checkmark-circle" size={48} color={Colors.optimalText} />
            </View>
            <Text style={styles.emptyTitle}>Nothing to Restock</Text>
          </View>
        )}
      </ScrollView>
      <Modal
        visible={purchasingItem !== null}
        transparent
        animationType="slide"
        onRequestClose={() => !savingPurchase && setPurchasingItem(null)}
      >
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {purchasingItem && (
            <View style={styles.sheet}>
              <Text style={styles.summaryTitle}>Restock {purchasingItem.name}</Text>
              <ScrollView keyboardShouldPersistTaps="handled">
                <PurchaseEntryForm
                  key={itemKey(purchasingItem)}
                  unit={purchasingItem.unit}
                  canChangeUnit={!purchaseUnitAndDeleteUpgradeRequired}
                  stockUpdate="required"
                  onCancel={() => setPurchasingItem(null)}
                  onSavingChange={setSavingPurchase}
                  onSubmit={async (details, stockAdded) => {
                    if (stockAdded === undefined) throw new Error('Enter the stock quantity received.');
                    await onPurchaseRestock(purchasingItem, details, stockAdded);
                    setPurchasingItem(null);
                  }}
                />
              </ScrollView>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  topBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  summaryTitle: {
    fontSize: Typography.fontSizes.lg,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  manageButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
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
    borderLeftColor: Colors.border,
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  emergencyCard: { borderLeftColor: Colors.dangerText },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: Spacing.sm,
  },
  alternative: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: Spacing.md,
    marginTop: Spacing.md,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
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
  emergencyBadge: { backgroundColor: Colors.dangerText },
  emergencyBadgeText: { color: Colors.textLight },
  mainInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 4,
  },
  itemDetails: {
    flex: 1,
  },
  itemNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  itemName: {
    flexShrink: 1,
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
    gap: Spacing.xs,
  },
  restockButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primaryTint,
    paddingVertical: 8,
    paddingHorizontal: Spacing.sm,
    minHeight: 44,
    borderRadius: BorderRadius.md,
  },
  restockButtonText: {
    flexShrink: 1,
    textAlign: 'center',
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
  upgradeText: {
    color: Colors.textSecondary,
    marginBottom: Spacing.md,
  },
  overlay: { flex: 1, backgroundColor: 'rgba(26, 41, 32, 0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    padding: Spacing.xl,
    gap: Spacing.sm,
    maxHeight: '90%',
  },
});
