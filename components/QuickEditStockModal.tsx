import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { InventoryItem } from '../types';
import { calculateNextStock, formatStockValue, getStepSizeForUnit } from '../utils/smartStepper';

interface QuickEditStockModalProps {
  visible: boolean;
  item: InventoryItem | null;
  onClose: () => void;
  onSave: (newStock: number) => void;
}

export const QuickEditStockModal: React.FC<QuickEditStockModalProps> = ({
  visible,
  item,
  onClose,
  onSave,
}) => {
  const [valStr, setValStr] = useState<string>('');

  useEffect(() => {
    if (item) {
      setValStr(formatStockValue(item.currentStock));
    }
  }, [item]);

  if (!item) return null;

  const currentNum = parseFloat(valStr) || 0;
  const stepSize = getStepSizeForUnit(item.unit);

  const handleStep = (direction: 'increment' | 'decrement') => {
    const next = calculateNextStock(currentNum, direction, item.unit);
    setValStr(formatStockValue(next));
  };

  const handleConfirm = () => {
    const num = parseFloat(valStr);
    if (!isNaN(num) && num >= 0) {
      onSave(num);
    }
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.dialog}>
          <Text style={styles.title}>Update Stock</Text>
          <Text style={styles.itemName}>
            {item.name} ({item.unit})
          </Text>

          <View style={styles.limitsRow}>
            <Text style={styles.limitText}>Min: {formatStockValue(item.minLimit)}</Text>
            <Text style={styles.limitText}>Max: {formatStockValue(item.maxLimit)}</Text>
          </View>

          {/* Stepper & Input Row */}
          <View style={styles.stepperRow}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Decrease stock amount"
              style={styles.stepButton}
              onPress={() => handleStep('decrement')}
            >
              <Ionicons name="remove" size={22} color={Colors.primary} />
            </TouchableOpacity>

            <TextInput
              style={styles.input}
              value={valStr}
              onChangeText={setValStr}
              keyboardType="decimal-pad"
              autoFocus
              selectTextOnFocus
            />

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Increase stock amount"
              style={styles.stepButton}
              onPress={() => handleStep('increment')}
            >
              <Ionicons name="add" size={22} color={Colors.primary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.helperText}>
            Step size for {item.unit}: ±{stepSize}
          </Text>

          {/* Action buttons */}
          <View style={styles.actionRow}>
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.button, styles.cancelButton]}
              onPress={onClose}
            >
              <Ionicons name="close" size={16} color={Colors.textSecondary} />
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.button, styles.saveButton]}
              onPress={handleConfirm}
            >
              <Ionicons name="checkmark" size={16} color={Colors.textLight} />
              <Text style={styles.saveButtonText}>Save Stock</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(26, 41, 32, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  dialog: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    padding: Spacing.xl,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 5,
  },
  title: {
    fontSize: Typography.fontSizes.lg,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  itemName: {
    fontSize: Typography.fontSizes.md,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  limitsRow: {
    flexDirection: 'row',
    gap: 16,
    marginVertical: Spacing.md,
  },
  limitText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textMuted,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginVertical: Spacing.sm,
  },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.primaryTint,
    justifyContent: 'center',
    alignItems: 'center',
  },
  input: {
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: BorderRadius.md,
    width: 100,
    height: 44,
    textAlign: 'center',
    fontSize: Typography.fontSizes.xl,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
    backgroundColor: Colors.surfaceSubtle,
  },
  helperText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textMuted,
    marginTop: 4,
    marginBottom: Spacing.lg,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  button: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    gap: Spacing.xs,
    padding: Spacing.sm,
    borderRadius: BorderRadius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelButton: {
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cancelButtonText: {
    flexShrink: 1,
    color: Colors.textSecondary,
    fontWeight: Typography.fontWeights.semibold,
  },
  saveButton: {
    backgroundColor: Colors.primary,
  },
  saveButtonText: {
    flexShrink: 1,
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
  },
});
