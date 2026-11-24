import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { InventoryItem } from '../types';
import { UNIT_OPTIONS, DEFAULT_UNIT } from '../constants/units';
import { formatStockValue } from '../utils/smartStepper';

interface AddEditItemModalProps {
  visible: boolean;
  item: InventoryItem | null; // null if adding new item
  category: string;
  onClose: () => void;
  onSave: (data: {
    name: string;
    unit: string;
    maxLimit: number;
    minLimit: number;
    currentStock: number;
  }) => Promise<void>;
  onDelete?: (item: InventoryItem) => Promise<void>;
}

export const AddEditItemModal: React.FC<AddEditItemModalProps> = ({
  visible,
  item,
  category,
  onClose,
  onSave,
  onDelete,
}) => {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState(DEFAULT_UNIT);
  const [isCustomUnit, setIsCustomUnit] = useState(false);
  const [customUnitText, setCustomUnitText] = useState('');
  const [maxLimit, setMaxLimit] = useState('');
  const [minLimit, setMinLimit] = useState('');
  const [currentStock, setCurrentStock] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (item) {
      setName(item.name);
      const isKnown = UNIT_OPTIONS.some(u => u.value === item.unit);
      if (isKnown) {
        setUnit(item.unit);
        setIsCustomUnit(false);
      } else {
        setIsCustomUnit(true);
        setCustomUnitText(item.unit);
      }
      setMaxLimit(formatStockValue(item.maxLimit));
      setMinLimit(formatStockValue(item.minLimit));
      setCurrentStock(formatStockValue(item.currentStock));
    } else {
      // New item defaults
      setName('');
      setUnit(DEFAULT_UNIT);
      setIsCustomUnit(false);
      setCustomUnitText('');
      setMaxLimit('5');
      setMinLimit('1');
      setCurrentStock('2');
    }
  }, [item, visible]);

  const handleSubmit = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      Alert.alert('Validation Error', 'Item name is required.');
      return;
    }

    const finalUnit = isCustomUnit ? customUnitText.trim() : unit;
    if (!finalUnit) {
      Alert.alert('Validation Error', 'Unit of measure is required.');
      return;
    }

    const max = parseFloat(maxLimit);
    const min = parseFloat(minLimit);
    const cur = parseFloat(currentStock);

    if (isNaN(max) || max <= 0) {
      Alert.alert('Validation Error', 'Maximum Limit must be greater than 0.');
      return;
    }

    if (isNaN(min) || min < 0) {
      Alert.alert('Validation Error', 'Minimum Limit cannot be negative.');
      return;
    }

    if (isNaN(cur) || cur < 0) {
      Alert.alert('Validation Error', 'Current Stock cannot be negative.');
      return;
    }

    if (min > max) {
      Alert.alert('Validation Error', 'Minimum Limit cannot be greater than Maximum Limit.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSave({
        name: trimmedName,
        unit: finalUnit,
        maxLimit: max,
        minLimit: min,
        currentStock: cur,
      });
      onClose();
    } catch (e: any) {
      Alert.alert('Save Error', e?.message || 'Failed to save item to Google Sheets.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = () => {
    if (!item || !onDelete) return;
    Alert.alert(
      'Delete Item',
      `Are you sure you want to delete "${item.name}" from Google Sheet? This will clear rows A:E while preserving all formula columns.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setIsSubmitting(true);
            try {
              await onDelete(item);
              onClose();
            } catch (e: any) {
              Alert.alert('Delete Error', e?.message || 'Failed to delete item from Google Sheet.');
            } finally {
              setIsSubmitting(false);
            }
          },
        },
      ]
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheetContainer}>
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.headerTitle}>
                {item ? 'Edit Food Item' : 'Add Food Item'}
              </Text>
              <Text style={styles.headerSubtitle}>
                Category: <Text style={styles.bold}>{category}</Text> (Writes to Cols A:E)
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.formScroll} showsVerticalScrollIndicator={false}>
            {/* Item Name */}
            <View style={styles.formGroup}>
              <Text style={styles.label}>Item Name *</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Basmati Rice, Whole Milk"
                value={name}
                onChangeText={setName}
                placeholderTextColor={Colors.textMuted}
              />
            </View>

            {/* Unit Selector */}
            <View style={styles.formGroup}>
              <Text style={styles.label}>Unit of Measure *</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.unitPillsRow}
              >
                {UNIT_OPTIONS.map(opt => {
                  const isSelected = !isCustomUnit && unit === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        styles.unitPill,
                        isSelected && styles.unitPillSelected,
                      ]}
                      onPress={() => {
                        setIsCustomUnit(false);
                        setUnit(opt.value);
                      }}
                    >
                      <Text
                        style={[
                          styles.unitPillText,
                          isSelected && styles.unitPillTextSelected,
                        ]}
                      >
                        {opt.value}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                <TouchableOpacity
                  style={[
                    styles.unitPill,
                    isCustomUnit && styles.unitPillSelected,
                  ]}
                  onPress={() => setIsCustomUnit(true)}
                >
                  <Text
                    style={[
                      styles.unitPillText,
                      isCustomUnit && styles.unitPillTextSelected,
                    ]}
                  >
                    Custom
                  </Text>
                </TouchableOpacity>
              </ScrollView>

              {isCustomUnit && (
                <TextInput
                  style={[styles.input, { marginTop: 8 }]}
                  placeholder="Enter custom unit (e.g. carton, bag, tub)"
                  value={customUnitText}
                  onChangeText={setCustomUnitText}
                  placeholderTextColor={Colors.textMuted}
                />
              )}
            </View>

            {/* Limits Row */}
            <View style={styles.row}>
              <View style={[styles.formGroup, { flex: 1 }]}>
                <Text style={styles.label}>Minimum Limit *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. 1"
                  value={minLimit}
                  onChangeText={setMinLimit}
                  keyboardType="decimal-pad"
                  placeholderTextColor={Colors.textMuted}
                />
                <Text style={styles.hint}>Triggers Low Stock alert</Text>
              </View>

              <View style={[styles.formGroup, { flex: 1 }]}>
                <Text style={styles.label}>Maximum Limit *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. 5"
                  value={maxLimit}
                  onChangeText={setMaxLimit}
                  keyboardType="decimal-pad"
                  placeholderTextColor={Colors.textMuted}
                />
                <Text style={styles.hint}>Full capacity target</Text>
              </View>
            </View>

            {/* Current Stock */}
            <View style={styles.formGroup}>
              <Text style={styles.label}>Current Available Stock *</Text>
              <TextInput
                style={[styles.input, styles.stockInput]}
                placeholder="e.g. 2.5"
                value={currentStock}
                onChangeText={setCurrentStock}
                keyboardType="decimal-pad"
                placeholderTextColor={Colors.textMuted}
              />
              <Text style={styles.hint}>
                Written directly to Column E (Formula Columns F:I are preserved!)
              </Text>
            </View>
          </ScrollView>

          {/* Delete Button (Only when editing existing item) */}
          {item && onDelete && (
            <TouchableOpacity
              style={styles.deleteButton}
              onPress={handleDelete}
              disabled={isSubmitting}
            >
              <Text style={styles.deleteButtonText}>Delete Item from Sheet</Text>
            </TouchableOpacity>
          )}

          {/* Action Footer */}
          <View style={styles.footer}>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={onClose}
              disabled={isSubmitting}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.submitButton, isSubmitting && styles.btnDisabled]}
              onPress={handleSubmit}
              disabled={isSubmitting}
            >
              <Text style={styles.submitButtonText}>
                {isSubmitting ? 'Saving to Sheets...' : item ? 'Save Changes' : 'Add Item'}
              </Text>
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
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    maxHeight: '90%',
    padding: Spacing.xl,
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  headerTitle: {
    fontSize: Typography.fontSizes.xl,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  headerSubtitle: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  bold: {
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primary,
  },
  closeBtn: {
    padding: 6,
  },
  closeBtnText: {
    fontSize: 20,
    color: Colors.textMuted,
  },
  formScroll: {
    marginBottom: Spacing.md,
  },
  formGroup: {
    marginBottom: Spacing.md,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  label: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.semibold,
    color: Colors.textPrimary,
    marginBottom: 6,
  },
  input: {
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: Typography.fontSizes.md,
    color: Colors.textPrimary,
  },
  stockInput: {
    fontSize: Typography.fontSizes.lg,
    fontWeight: Typography.fontWeights.bold,
    borderColor: Colors.primary,
  },
  hint: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textMuted,
    marginTop: 4,
  },
  unitPillsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
  },
  unitPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  unitPillSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  unitPillText: {
    fontSize: Typography.fontSizes.sm,
    color: Colors.textSecondary,
    fontWeight: Typography.fontWeights.medium,
  },
  unitPillTextSelected: {
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
  },
  deleteButton: {
    paddingVertical: 10,
    backgroundColor: '#FDECEC',
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: '#F5C6CB',
  },
  deleteButtonText: {
    color: Colors.dangerText,
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.bold,
  },
  footer: {
    flexDirection: 'row',
    gap: 12,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  cancelButton: {
    flex: 1,
    height: 48,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelButtonText: {
    fontSize: Typography.fontSizes.md,
    color: Colors.textSecondary,
    fontWeight: Typography.fontWeights.semibold,
  },
  submitButton: {
    flex: 2,
    height: 48,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButtonText: {
    fontSize: Typography.fontSizes.md,
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
  },
  btnDisabled: {
    opacity: 0.6,
  },
});
