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
import { InventoryItem, RestockPriority, StockPurchase, SubstituteGroup } from '../types';
import { UNIT_OPTIONS, DEFAULT_UNIT } from '../constants/units';
import { PurchaseDetails, PurchaseHistory } from '../components/PurchaseHistory';

const PRIORITY_OPTIONS: readonly { value: RestockPriority; label: string }[] = [
  { value: 'emergency', label: 'Emergency' },
  { value: 'normal', label: 'Normal' },
  { value: 'notRequired', label: 'Not Required' },
];

interface AddEditItemModalProps {
  visible: boolean;
  item: InventoryItem | null; // null if adding new item
  category: string;
  categories: readonly string[];
  unavailableCategories?: readonly string[];
  categoryMoveUpgradeRequired?: boolean;
  substituteGroups: readonly SubstituteGroup[];
  restockSettingsUpgradeRequired?: boolean;
  onCreateGroup: (name: string) => Promise<SubstituteGroup>;
  onClose: () => void;
  onSave: (data: {
    category: string;
    name: string;
    unit: string;
    maxLimit: number;
    minLimit: number;
    currentStock: number;
    restockPriority: RestockPriority;
    substituteGroupId: string | null;
  }) => Promise<void>;
  onDelete?: (item: InventoryItem) => Promise<void>;
  purchases: readonly StockPurchase[];
  purchaseUpgradeRequired?: boolean;
  purchaseEditUpgradeRequired?: boolean;
  purchaseUnitAndDeleteUpgradeRequired?: boolean;
  onRecordPurchase: (item: InventoryItem, details: PurchaseDetails, stockAdded?: number) => Promise<void>;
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
  substituteGroups,
  restockSettingsUpgradeRequired = false,
  onCreateGroup,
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
  const [restockPriority, setRestockPriority] = useState<RestockPriority>('normal');
  const [substituteGroupId, setSubstituteGroupId] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const [isSavingPurchase, setIsSavingPurchase] = useState(false);
  const busy = isSubmitting || isCreatingGroup || isSavingPurchase;
  const restockSettingsDisabled = busy || restockSettingsUpgradeRequired;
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
    setRestockPriority(item?.restockPriority ?? 'normal');
    setSubstituteGroupId(item?.substituteGroupId ?? null);
    setNewGroupName(null);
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
    } else {
      // New item defaults
      setName('');
      setUnit(DEFAULT_UNIT);
      setIsCustomUnit(false);
      setCustomUnitText('');
      setMaxLimit('5');
      setMinLimit('1');
    }
  }, [item?.id, visible]);

  useEffect(() => {
    setCurrentStock(item ? String(item.currentStock) : '2');
  }, [item?.id, item?.currentStock, visible]);

  const createGroup = async () => {
    const groupName = newGroupName?.trim();
    if (!groupName || restockSettingsDisabled) return;
    setIsCreatingGroup(true);
    try {
      const group = await onCreateGroup(groupName);
      setSubstituteGroupId(group.id);
      setNewGroupName(null);
    } catch (error) {
      Alert.alert('Could Not Create Group', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setIsCreatingGroup(false);
    }
  };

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
        restockPriority,
        substituteGroupId,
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
                <Text style={styles.hint}>Restock threshold</Text>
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
            <View style={styles.formGroup}>
              <Text style={styles.label}>Restock Priority</Text>
              <View accessibilityRole="radiogroup" accessibilityLabel="Restock priority" style={styles.categoryPills}>
                {PRIORITY_OPTIONS.map(({ value, label }) => {
                  const checked = value === restockPriority;
                  return (
                    <TouchableOpacity
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked, disabled: restockSettingsDisabled }}
                      disabled={restockSettingsDisabled}
                      onPress={() => setRestockPriority(value)}
                      style={[styles.unitPill, styles.categoryPill, checked && styles.unitPillSelected]}
                    >
                      <Text style={[styles.unitPillText, checked && styles.unitPillTextSelected]}>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Substitute Group (optional)</Text>
              <View accessibilityRole="radiogroup" accessibilityLabel="Substitute group" style={styles.categoryPills}>
                {[{ id: null, name: 'Independent' }, ...substituteGroups].map(group => {
                  const checked = group.id === substituteGroupId;
                  return (
                    <TouchableOpacity
                      key={group.id ?? 'independent'}
                      accessibilityRole="radio"
                      accessibilityState={{ checked, disabled: restockSettingsDisabled }}
                      disabled={restockSettingsDisabled}
                      onPress={() => setSubstituteGroupId(group.id)}
                      style={[styles.unitPill, styles.categoryPill, checked && styles.unitPillSelected]}
                    >
                      <Text style={[styles.unitPillText, styles.categoryPillText, checked && styles.unitPillTextSelected]}>
                        {group.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {restockSettingsUpgradeRequired ? (
                <Text style={styles.hint}>Update the Google Sheets connection script to change restock settings.</Text>
              ) : newGroupName === null ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => setNewGroupName('')}
                  style={styles.newGroupButton}
                >
                  <Ionicons name="add-circle-outline" size={18} color={Colors.primary} />
                  <Text style={styles.newGroupLabel}>Create New Group</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.newGroupForm}>
                  <TextInput
                    accessibilityLabel="New substitute group name"
                    editable={!busy}
                    maxLength={80}
                    value={newGroupName}
                    onChangeText={setNewGroupName}
                    placeholder="e.g. Cooking Oil"
                    placeholderTextColor={Colors.textMuted}
                    style={styles.input}
                  />
                  <View style={styles.categoryPills}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel="Cancel creating group"
                      disabled={busy}
                      onPress={() => setNewGroupName(null)}
                      style={styles.unitPill}
                    >
                      <Text style={styles.unitPillText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      disabled={busy || !newGroupName.trim()}
                      onPress={createGroup}
                      style={[styles.unitPill, styles.unitPillSelected, (busy || !newGroupName.trim()) && styles.btnDisabled]}
                    >
                      <Text style={[styles.unitPillText, styles.unitPillTextSelected]}>
                        {isCreatingGroup ? 'Creating Group…' : 'Create Group'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
            {visible && item && (
              <PurchaseHistory
                unit={item.unit}
                purchases={purchases.filter(purchase =>
                  purchase.category === item.category && purchase.rowIndex === item.rowIndex
                )}
                disabled={isSubmitting || isCreatingGroup}
                upgradeRequired={purchaseUpgradeRequired}
                editUpgradeRequired={purchaseEditUpgradeRequired}
                unitAndDeleteUpgradeRequired={purchaseUnitAndDeleteUpgradeRequired}
                addStockByDefault={Boolean(item.substituteGroupId)}
                onRecord={(details, stockAdded) => savePurchase(() => onRecordPurchase(item, details, stockAdded))}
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
  newGroupButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  newGroupLabel: {
    color: Colors.primary,
    fontWeight: Typography.fontWeights.semibold,
  },
  newGroupForm: {
    gap: Spacing.sm,
    marginTop: Spacing.sm,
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
