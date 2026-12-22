import React from 'react';
import { Pressable, View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { InventoryItem, StockPurchase } from '../types';
import { StatusBadge } from './StatusBadge';
import { ProgressBar } from './ProgressBar';
import { formatStockValue } from '../utils/smartStepper';
import { Ionicons } from '@expo/vector-icons';
import { formatPurchasePrice, formatPurchaseQuantity } from './PurchaseHistory';

interface ItemStockCardProps {
  item: InventoryItem;
  lastPurchase?: StockPurchase;
  onIncrement: () => void;
  onDecrement: () => void;
  onTapNumber: () => void;
  onEdit: () => void;
  onDelete?: () => void;
  disabled?: boolean;
}

export const ItemStockCard: React.FC<ItemStockCardProps> = ({
  item,
  lastPurchase,
  onIncrement,
  onDecrement,
  onTapNumber,
  onEdit,
  onDelete,
  disabled = false,
}) => {
  const pricePerUnit = lastPurchase ? lastPurchase.price / lastPurchase.quantity : null;
  return (
    <View style={styles.card}>
      {/* Keep the edit target behind, and separate from, stock and delete actions. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit ${item.name}`}
        accessibilityHint="Opens item details and price history"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onEdit}
        style={({ pressed }) => [styles.editTarget, pressed && styles.editTargetPressed]}
      />

      <View pointerEvents="box-none" style={styles.topRow}>
        <View pointerEvents="none" style={styles.titleArea}>
          <Text style={styles.itemName} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.unitText}>
            {item.unit}
            {item.restockPriority === 'emergency' && <Text style={styles.emergencyText}> · Emergency</Text>}
            {item.restockPriority === 'notRequired' && ' · Not Required'}
          </Text>
        </View>

        <View pointerEvents="none">
          <StatusBadge status={item.stockStatus} size="small" />
        </View>

        {onDelete && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Delete ${item.name}`}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={onDelete}
            style={[styles.deleteButton, disabled && styles.btnDisabled]}
            activeOpacity={0.65}
          >
            <View pointerEvents="none" style={styles.deleteGlyph}>
              <Ionicons name="trash-bin-outline" size={18} color={Colors.dangerText} />
            </View>
          </TouchableOpacity>
        )}
      </View>

      {lastPurchase && (
        <View pointerEvents="none" style={styles.lastPurchase}>
          <Ionicons name="receipt-outline" size={16} color={Colors.primary} />
          <View style={styles.lastPurchaseDetails}>
            <Text style={styles.lastPurchaseText}>
              Last purchase · {formatPurchasePrice(lastPurchase.price)} paid for{' '}
              {formatPurchaseQuantity(lastPurchase.quantity)} {lastPurchase.unit}
            </Text>
            {pricePerUnit !== null && Number.isFinite(pricePerUnit) && (
              <Text style={styles.lastPurchaseRate}>
                {formatPurchasePrice(pricePerUnit)} per {lastPurchase.unit}
              </Text>
            )}
          </View>
        </View>
      )}

      {/* Progress Bar (Current vs Min & Max) */}
      <View pointerEvents="none">
        <ProgressBar current={item.currentStock} min={item.minLimit} max={item.maxLimit} unit={item.unit} />
      </View>

      {/* Stepper Control & Quick Update Row */}
      <View pointerEvents="box-none" style={styles.stepperContainer}>
        <View pointerEvents="none">
          <Text style={styles.stepHint}>Tap number to type exact amount</Text>
        </View>

        <View pointerEvents="box-none" style={styles.controlsRow}>
          {/* Decrement Button */}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Decrease ${item.name} stock`}
            style={[styles.stepBtn, disabled && styles.btnDisabled]}
            onPress={onDecrement}
            disabled={disabled || item.currentStock <= 0}
            activeOpacity={0.7}
          >
            <Ionicons name="remove" size={20} color={Colors.primary} />
          </TouchableOpacity>

          {/* Tappable Stock Number */}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Set ${item.name} stock. Current stock is ${formatStockValue(item.currentStock)} ${item.unit}`}
            style={[styles.numberButton, disabled && styles.btnDisabled]}
            onPress={onTapNumber}
            disabled={disabled}
            activeOpacity={0.6}
          >
            <Text style={styles.numberText}>{formatStockValue(item.currentStock)}</Text>
            <Text style={styles.numberUnit}>{item.unit}</Text>
          </TouchableOpacity>

          {/* Increment Button */}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Increase ${item.name} stock`}
            style={[styles.stepBtn, disabled && styles.btnDisabled]}
            onPress={onIncrement}
            disabled={disabled}
            activeOpacity={0.7}
          >
            <Ionicons name="add" size={20} color={Colors.primary} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  emergencyText: { color: Colors.dangerText, fontWeight: Typography.fontWeights.semibold },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  editTarget: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: BorderRadius.lg,
  },
  editTargetPressed: {
    backgroundColor: Colors.primaryTint,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  titleArea: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  itemName: {
    fontSize: Typography.fontSizes.md,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  unitText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textMuted,
    marginTop: 1,
  },
  lastPurchase: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    padding: Spacing.xs,
    marginTop: Spacing.xs,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.primaryTint,
  },
  lastPurchaseDetails: {
    flex: 1,
    gap: 2,
  },
  lastPurchaseText: {
    color: Colors.primaryDark,
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.semibold,
  },
  lastPurchaseRate: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
  },
  deleteButton: {
    width: 44,
    height: 44,
    marginLeft: Spacing.xs,
    marginRight: -7,
    marginTop: -7,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteGlyph: {
    width: 30,
    height: 30,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperContainer: {
    marginTop: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    paddingTop: Spacing.xs,
  },
  stepHint: {
    fontSize: 10,
    color: Colors.textMuted,
    textAlign: 'center',
    marginBottom: 4,
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.primaryTint,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnDisabled: {
    opacity: 0.4,
  },
  numberButton: {
    minWidth: 100,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  numberText: {
    fontSize: Typography.fontSizes.lg,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  numberUnit: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    fontWeight: Typography.fontWeights.medium,
  },
});
