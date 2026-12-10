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
import { Ionicons } from '@expo/vector-icons';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { InventoryItem, StockPurchase } from '../types';
import { UNIT_OPTIONS, DEFAULT_UNIT } from '../constants/units';
import { PurchaseDetails, PurchaseHistory } from '../components/PurchaseHistory';

interface AddEditItemModalProps {
  visible: boolean;
  item: InventoryItem | null; // null if adding new item
  category: string;
  categories: readonly string[];
  unavailableCategories?: readonly string[];
  categoryMoveUpgradeRequired?: boolean;
  onClose: () => void;
  onSave: (data: {
    category: string;
    name: string;
    unit: string;
    maxLimit: number;
    minLimit: number;
    currentStock: number;
  }) => Promise<void>;
  onDelete?: (item: InventoryItem) => Promise<void>;
  purchases: readonly StockPurchase[];
  purchaseUpgradeRequired?: boolean;
  purchaseEditUpgradeRequired?: boolean;
  purchaseUnitAndDeleteUpgradeRequired?: boolean;
  onRecordPurchase: (item: InventoryItem, details: PurchaseDetails) => Promise<void>;
  onEditPurchase: (purchase: StockPurchase, details: PurchaseDetails) => Promise<void>;
  onDeletePurchase: (purchase: StockPurchase) => Promise<void>;
}

export const AddEditItemModal: React.FC<AddEditItemModalProps> = ({
  visible,
  item,
  category,
  categories,
  unavailableCategories = [],
  categoryMoveUpgradeRequired = false,
  onClose,
  onSave,
  onDelete,
  purchases,
  purchaseUpgradeRequired = false,
  purchaseEditUpgradeRequired = false,
  purchaseUnitAndDeleteUpgradeRequired = false,
  onRecordPurchase,
  onEditPurchase,
  onDeletePurchase,
}) => {
  const originalCategory = item?.category ?? category;
  const [selectedCategory, setSelectedCategory] = useState(originalCategory);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState(DEFAULT_UNIT);
  const [isCustomUnit, setIsCustomUnit] = useState(false);
  const [customUnitText, setCustomUnitText] = useState('');
  const [maxLimit, setMaxLimit] = useState('');
  const [minLimit, setMinLimit] = useState('');
  const [currentStock, setCurrentStock] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingPurchase, setIsSavingPurchase] = useState(false);
  const busy = isSubmitting || isSavingPurchase;
  const categoryOptions = categories.includes(originalCategory)
    ? categories
    : [originalCategory, ...categories];

  const savePurchase = async (action: () => Promise<void>) => {
    setIsSavingPurchase(true);
    try {
      await action();
    } finally {
      setIsSavingPurchase(false);
    }
  };

  useEffect(() => {
    setSelectedCategory(originalCategory);
  }, [item?.id, originalCategory, visible]);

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
      setMaxLimit(String(item.maxLimit));
      setMinLimit(String(item.minLimit));
      setCurrentStock(String(item.currentStock));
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
    if (busy) return;
    const destination = item ? selectedCategory : category;
    if (item && destination !== originalCategory) {
      if (categoryMoveUpgradeRequired) {
        Alert.alert('Move Item', 'Update the Google Sheets connection script to move items between categories.');
        return;
      }
      if (!categories.includes(destination) || unavailableCategories.includes(destination)) {
        Alert.alert('Move Item', 'Choose a category with an available item slot.');
        return;
      }
    }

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
        category: destination,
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
      onRequestClose={() => {
        if (!busy) onClose();
      }}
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
                {item ? 'Current category ' : 'Category '}<Text style={styles.bold}>{originalCategory}</Text>
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close item form"
              onPress={onClose}
              disabled={busy}
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={20} color={Colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.formScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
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

            {item && (
              <View style={styles.formGroup}>
                <Text style={styles.label}>Category</Text>
                <View accessibilityRole="radiogroup" accessibilityLabel="Item category" style={styles.categoryPills}>
                  {categoryOptions.map(option => {
                    const checked = option === selectedCategory;
                    const full = option !== originalCategory && unavailableCategories.includes(option);
                    const disabled = busy || (option !== originalCategory && (full || categoryMoveUpgradeRequired));
                    return (
                      <TouchableOpacity
                        key={option}
                        accessibilityRole="radio"
                        accessibilityLabel={full ? `${option}, full` : option}
                        accessibilityState={{ checked, disabled }}
                        disabled={disabled}
                        onPress={() => setSelectedCategory(option)}
                        style={[
                          styles.unitPill,
                          styles.categoryPill,
                          checked && styles.unitPillSelected,
                          disabled && !checked && styles.btnDisabled,
                        ]}
                      >
                        {checked && <Ionicons name="checkmark" size={15} color={Colors.textLight} />}
                        <Text style={[styles.unitPillText, styles.categoryPillText, checked && styles.unitPillTextSelected]}>
                          {option}{full ? ' (Full)' : ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {categoryMoveUpgradeRequired && (
                  <Text style={styles.hint}>Update the Google Sheets connection script to move items between categories.</Text>
                )}
              </View>
            )}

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
            {visible && item && (
              <PurchaseHistory
                unit={item.unit}
                purchases={purchases.filter(purchase =>
                  purchase.category === item.category && purchase.rowIndex === item.rowIndex
                )}
                disabled={isSubmitting}
                upgradeRequired={purchaseUpgradeRequired}
                editUpgradeRequired={purchaseEditUpgradeRequired}
                unitAndDeleteUpgradeRequired={purchaseUnitAndDeleteUpgradeRequired}
                onRecord={details => savePurchase(() => onRecordPurchase(item, details))}
                onEdit={(purchase, details) => savePurchase(() => onEditPurchase(purchase, details))}
                onDelete={purchase => savePurchase(() => onDeletePurchase(purchase))}
              />
            )}
          </ScrollView>

          {/* Delete Button (Only when editing existing item) */}
          {item && onDelete && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Delete Item from Sheet"
              style={styles.deleteButton}
              onPress={handleDelete}
              disabled={busy}
            >
              <Ionicons name="trash-outline" size={16} color={Colors.dangerText} />
              <Text style={styles.deleteButtonText}>Delete Item from Sheet</Text>
            </TouchableOpacity>
          )}

          {/* Action Footer */}
          <View style={styles.footer}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              style={styles.cancelButton}
              onPress={onClose}
              disabled={busy}
            >
              <Ionicons name="close" size={16} color={Colors.textSecondary} />
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={isSubmitting ? 'Saving item' : item ? 'Save Changes' : 'Add Item'}
              accessibilityState={{ busy: isSubmitting, disabled: busy }}
              style={[styles.submitButton, busy && styles.btnDisabled]}
              onPress={handleSubmit}
              disabled={busy}
            >
              {!isSubmitting && (
                <Ionicons name={item ? 'checkmark' : 'add'} size={16} color={Colors.textLight} />
              )}
              <Text style={styles.submitButtonText}>
                {isSubmitting ? 'Saving item...' : item ? 'Save Changes' : 'Add Item'}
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
  categoryPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  categoryPill: {
    minHeight: 44,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  categoryPillText: {
    flexShrink: 1,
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
    flexDirection: 'row',
    gap: Spacing.xs,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: 10,
    backgroundColor: '#FDECEC',
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: '#F5C6CB',
  },
  deleteButtonText: {
    flexShrink: 1,
    textAlign: 'center',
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
    minHeight: 48,
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelButtonText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: Typography.fontSizes.md,
    color: Colors.textSecondary,
    fontWeight: Typography.fontWeights.semibold,
  },
  submitButton: {
    flex: 2,
    minHeight: 48,
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButtonText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: Typography.fontSizes.md,
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
  },
  btnDisabled: {
    opacity: 0.6,
  },
});
