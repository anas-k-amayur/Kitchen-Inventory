import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { InventoryItem } from '../types';
import { StatusBadge } from './StatusBadge';
import { ProgressBar } from './ProgressBar';
import { formatStockValue, getStepSizeForUnit } from '../utils/smartStepper';
import { Ionicons } from '@expo/vector-icons';

interface ItemStockCardProps {
  item: InventoryItem;
  onIncrement: () => void;
  onDecrement: () => void;
  onTapNumber: () => void;
  onEdit: () => void;
  onDelete?: () => void;
  disabled?: boolean;
}

export const ItemStockCard: React.FC<ItemStockCardProps> = ({
  item,
  onIncrement,
  onDecrement,
  onTapNumber,
  onEdit,
  onDelete,
  disabled = false,
}) => {
  const stepSize = getStepSizeForUnit(item.unit);

  return (
    <View style={styles.card}>
      {/* Top Header Row */}
      <View style={styles.topRow}>
        <View style={styles.titleArea}>
          <Text style={styles.itemName} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.unitText}>{item.unit}</Text>
        </View>

        <View style={styles.badgeAndEdit}>
          <StatusBadge status={item.stockStatus} size="small" />
          <TouchableOpacity
            style={[styles.editButton, disabled && styles.btnDisabled]}
            onPress={onEdit}
            disabled={disabled}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="create-outline" size={18} color={Colors.textSecondary} />
          </TouchableOpacity>
          {onDelete && (
            <TouchableOpacity
              style={[styles.deleteButton, disabled && styles.btnDisabled]}
              onPress={onDelete}
              disabled={disabled}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="trash-outline" size={17} color={Colors.dangerText} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Progress Bar (Current vs Min & Max) */}
      <ProgressBar
        current={item.currentStock}
        min={item.minLimit}
        max={item.maxLimit}
        unit={item.unit}
      />

      {/* Stepper Control & Quick Update Row */}
      <View style={styles.stepperContainer}>
        <Text style={styles.stepHint}>Tap number to type exact amount</Text>

        <View style={styles.controlsRow}>
          {/* Decrement Button */}
          <TouchableOpacity
            style={[styles.stepBtn, disabled && styles.btnDisabled]}
            onPress={onDecrement}
            disabled={disabled || item.currentStock <= 0}
            activeOpacity={0.7}
          >
            <Ionicons name="remove" size={20} color={Colors.primary} />
          </TouchableOpacity>

          {/* Tappable Stock Number */}
          <TouchableOpacity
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
  badgeAndEdit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  editButton: {
    padding: 4,
  },
  deleteButton: {
    padding: 4,
    backgroundColor: '#FDECEC',
    borderRadius: BorderRadius.sm,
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
