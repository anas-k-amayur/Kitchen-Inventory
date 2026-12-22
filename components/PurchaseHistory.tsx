import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BorderRadius, Colors, Spacing, Typography } from '../constants/theme';
import { StockPurchase } from '../types';

export type PurchaseDetails = Pick<StockPurchase, 'quantity' | 'price' | 'place' | 'purchasedAt' | 'unit'>;

interface PurchaseHistoryProps {
  unit: string;
  purchases: readonly StockPurchase[];
  disabled: boolean;
  upgradeRequired: boolean;
  editUpgradeRequired?: boolean;
  unitAndDeleteUpgradeRequired?: boolean;
  addStockByDefault?: boolean;
  onRecord: (details: PurchaseDetails, stockAdded?: number) => Promise<void>;
  onEdit: (purchase: StockPurchase, details: PurchaseDetails) => Promise<void>;
  onDelete: (purchase: StockPurchase) => Promise<void>;
}

const PAGE_SIZE = 10;
const MAX_BUYING_UNIT_LENGTH = 200;

interface PurchaseForm {
  date: string;
  unit: string;
  quantity: string;
  price: string;
  place: string;
  stockQuantity: string;
}

export function formatPurchasePrice(amount: number): string {
  return amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatPurchaseQuantity(quantity: number): string {
  return quantity.toLocaleString(undefined, { maximumFractionDigits: 15 });
}

function parseAmount(value: string): number {
  const text = value.trim();
  return /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(text) ? Number(text.replace(',', '.')) : NaN;
}

function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${String(now.getFullYear()).padStart(4, '0')}-${month}-${day}`;
}

function purchaseDateIso(input: string): string | null {
  const date = input.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000-')) return null;
  const iso = `${date}T12:00:00.000Z`;
  const parsed = new Date(iso);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === iso ? iso : null;
}

export function purchaseDateKey(purchasedAt: string): string {
  // Preserve the stored calendar day for both legacy timestamps and edited purchase dates.
  const date = purchasedAt.slice(0, 10);
  return purchaseDateIso(date) ? date : '';
}

function editableAmount(value: number): string {
  const text = String(value);
  const [significand, exponent] = text.split('e-');
  if (!exponent) return text;
  return `0.${'0'.repeat(Number(exponent) - 1)}${significand.replace('.', '')}`;
}

interface PurchaseEntryFormProps {
  unit: string;
  purchase?: StockPurchase;
  disabled?: boolean;
  canChangeUnit?: boolean;
  stockUpdate?: 'optional' | 'required';
  onCancel: () => void;
  onSavingChange?: (saving: boolean) => void;
  onSubmit: (details: PurchaseDetails, stockAdded?: number) => Promise<void>;
}

export function PurchaseEntryForm({
  unit, purchase, disabled = false, canChangeUnit = true, stockUpdate,
  onCancel, onSavingChange, onSubmit,
}: PurchaseEntryFormProps) {
  const [form, setForm] = useState<PurchaseForm>(() => ({
    date: purchase ? purchaseDateKey(purchase.purchasedAt) : localToday(),
    unit: purchase?.unit ?? unit,
    quantity: purchase ? editableAmount(purchase.quantity) : '',
    price: purchase ? editableAmount(purchase.price) : '',
    place: purchase?.place ?? '',
    stockQuantity: '',
  }));
  const [addStock, setAddStock] = useState(Boolean(stockUpdate));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const isBusy = disabled || saving;
  const formUnit = canChangeUnit ? form.unit.trim() : purchase?.unit ?? unit;
  const differentStockUnit = formUnit.toLowerCase() !== unit.trim().toLowerCase();

  const updateField = (field: keyof PurchaseForm, value: string) => {
    setForm(current => ({ ...current, [field]: value }));
  };

  const submit = async () => {
    if (isBusy) return;
    const canonicalDate = purchaseDateIso(form.date);
    const buyingUnit = canChangeUnit ? form.unit.trim() : purchase?.unit ?? unit;
    const quantity = parseAmount(form.quantity);
    const price = parseAmount(form.price);
    const place = form.place.trim();

    if (!canonicalDate) {
      setError('Enter a valid purchase date using YYYY-MM-DD.');
      return;
    }
    if (!buyingUnit) {
      setError('Enter the unit you bought it in, such as kg or packs.');
      return;
    }
    if (buyingUnit.length > MAX_BUYING_UNIT_LENGTH) {
      setError(`Use ${MAX_BUYING_UNIT_LENGTH} characters or fewer for the buying unit.`);
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError('Enter a quantity greater than zero.');
      return;
    }
    if (!Number.isFinite(price) || price < 0 || /[.,]\d{3}/.test(form.price.trim())) {
      setError('Enter the total price paid with up to two decimal places.');
      return;
    }
    if (!place) {
      setError('Enter the store or place you bought it.');
      return;
    }

    const stockAdded = addStock ? (differentStockUnit ? parseAmount(form.stockQuantity) : quantity) : undefined;
    if (stockAdded !== undefined && (!Number.isFinite(stockAdded) || stockAdded <= 0)) {
      setError('Enter the stock quantity received in ' + unit + '.');
      return;
    }

    setError('');
    setSaving(true);
    onSavingChange?.(true);
    const originalDate = purchase?.purchasedAt;
    const purchasedAt = originalDate && purchaseDateKey(originalDate) === canonicalDate.slice(0, 10)
      ? originalDate
      : canonicalDate;
    const details = { purchasedAt, quantity, price, place, unit: buyingUnit };
    try {
      await onSubmit(details, stockAdded);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The purchase could not be saved.');
    } finally {
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  return (
    <View style={styles.form}>
      <Text style={styles.label}>Purchase date</Text>
      <TextInput
        accessibilityLabel="Purchase date"
        accessibilityHint="Use four-digit year, two-digit month, and two-digit day."
        style={styles.input}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="YYYY-MM-DD"
        placeholderTextColor={Colors.textMuted}
        value={form.date}
        onChangeText={value => updateField('date', value)}
        maxLength={10}
        editable={!isBusy}
      />
      <Text style={styles.label}>Buying unit</Text>
      <TextInput
        accessibilityLabel="Buying unit"
        accessibilityHint={canChangeUnit ? 'Enter the unit on your receipt, such as kg or packs.' : undefined}
        style={[styles.input, !canChangeUnit && styles.readOnlyInput]}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="kg, pcs, packs"
        placeholderTextColor={Colors.textMuted}
        value={canChangeUnit ? form.unit : formUnit}
        onChangeText={value => updateField('unit', value)}
        maxLength={MAX_BUYING_UNIT_LENGTH}
        editable={canChangeUnit && !isBusy}
      />
      <Text style={styles.label}>{formUnit ? `Quantity bought (${formUnit})` : 'Quantity bought'}</Text>
      <TextInput
        accessibilityLabel={formUnit ? `Quantity bought in ${formUnit}` : 'Quantity bought'}
        style={styles.input}
        keyboardType="decimal-pad"
        value={form.quantity}
        onChangeText={value => updateField('quantity', value)}
        editable={!isBusy}
      />
      <Text style={styles.label}>Total price paid</Text>
      <TextInput
        accessibilityLabel="Total price paid"
        style={styles.input}
        keyboardType="decimal-pad"
        value={form.price}
        onChangeText={value => updateField('price', value)}
        editable={!isBusy}
      />
      <Text style={styles.label}>Store or place</Text>
      <TextInput
        accessibilityLabel="Store or place"
        style={styles.input}
        autoCapitalize="words"
        value={form.place}
        onChangeText={value => updateField('place', value)}
        maxLength={200}
        editable={!isBusy}
      />
      {stockUpdate === 'optional' && (
        <TouchableOpacity
          accessibilityRole="checkbox"
          accessibilityState={{ checked: addStock, disabled: isBusy }}
          disabled={isBusy}
          onPress={() => setAddStock(current => !current)}
          style={styles.toggleButton}
        >
          <Ionicons name={addStock ? 'checkbox-outline' : 'square-outline'} size={20} color={Colors.primary} />
          <Text style={styles.action}>Add this purchase to current stock</Text>
        </TouchableOpacity>
      )}
      {addStock && differentStockUnit && (
        <>
          <Text style={styles.label}>{'Quantity received (' + unit + ')'}</Text>
          <TextInput
            accessibilityLabel={'Quantity received in ' + unit}
            style={styles.input}
            keyboardType="decimal-pad"
            value={form.stockQuantity}
            onChangeText={value => updateField('stockQuantity', value)}
            editable={!isBusy}
          />
        </>
      )}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <View style={styles.formActions}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ disabled: saving }}
          disabled={saving}
          onPress={onCancel}
          style={[styles.cancelButton, saving && styles.disabled]}
        >
          <Text style={styles.action}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ busy: saving, disabled: isBusy }}
          disabled={isBusy}
          onPress={submit}
          style={[styles.saveButton, isBusy && styles.disabled]}
        >
          <Ionicons name="checkmark" size={18} color={Colors.textLight} />
          <Text style={styles.saveLabel}>
            {saving ? 'Saving purchase...' : purchase ? 'Save changes' : addStock ? 'Save purchase and stock' : 'Save purchase'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export function PurchaseHistory({
  unit, purchases, disabled, upgradeRequired, editUpgradeRequired = false, addStockByDefault = false,
  unitAndDeleteUpgradeRequired = false, onRecord, onEdit, onDelete,
}: PurchaseHistoryProps) {
  const [form, setForm] = useState<{ purchase: StockPurchase | null } | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteFailure, setDeleteFailure] = useState<{ id: string; message: string } | null>(null);
  const isBusy = disabled || saving || deletingId !== null;
  const canEdit = !upgradeRequired && !editUpgradeRequired;
  const canChangeUnitAndDelete = !upgradeRequired && !unitAndDeleteUpgradeRequired;
  const { sorted, averages } = useMemo(() => {
    const totals = new Map<string, { unit: string; quantity: number; price: number }>();
    for (const purchase of purchases) {
      const buyingUnit = purchase.unit.trim();
      if (!buyingUnit || !(purchase.quantity > 0) || !Number.isFinite(purchase.price)) continue;
      const key = buyingUnit.toLowerCase();
      const total = totals.get(key) ?? { unit: buyingUnit, quantity: 0, price: 0 };
      total.quantity += purchase.quantity;
      total.price += purchase.price;
      totals.set(key, total);
    }

    return {
      // Stable sort keeps later appended purchases first when calendar dates match.
      sorted: [...purchases].reverse().sort((left, right) =>
        purchaseDateKey(right.purchasedAt).localeCompare(purchaseDateKey(left.purchasedAt))
      ),
      averages: [...totals.entries()]
        .map(([key, total]) => ({ key, unit: total.unit, price: total.price / total.quantity }))
        .filter(average => Number.isFinite(average.price)),
    };
  }, [purchases]);

  const closeForm = () => setForm(null);

  const confirmDelete = (purchase: StockPurchase) => {
    if (isBusy || !canChangeUnitAndDelete) return;
    Alert.alert(
      'Delete purchase?',
      `Remove the purchase at ${purchase.place} from price history?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeleteFailure(null);
            setDeletingId(purchase.id);
            try {
              await onDelete(purchase);
              if (form?.purchase?.id === purchase.id) closeForm();
            } catch (failure) {
              setDeleteFailure({
                id: purchase.id,
                message: failure instanceof Error ? failure.message : 'The purchase could not be deleted.',
              });
            } finally {
              setDeletingId(null);
            }
          },
        },
      ]
    );
  };

  const recording = form !== null && !form.purchase;
  return (
    <View style={styles.section}>
      <View style={styles.titleRow}>
        <Ionicons name="receipt-outline" size={20} color={Colors.primary} />
        <Text style={styles.title}>Price history</Text>
      </View>
      {averages.map(average => (
        <Text key={average.key} style={styles.average}>
          Average price {formatPurchasePrice(average.price)} per {average.unit}
        </Text>
      ))}

      {upgradeRequired ? (
        <Text style={styles.muted}>Update the Google Sheets connection script to enable purchase tracking.</Text>
      ) : !recording && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ disabled: isBusy }}
          disabled={isBusy}
          onPress={() => setForm({ purchase: null })}
          style={[styles.toggleButton, isBusy && styles.disabled]}
        >
          <Ionicons name="add-circle-outline" size={19} color={Colors.primary} />
          <Text style={styles.action}>Record purchase</Text>
        </TouchableOpacity>
      )}

      {recording && !upgradeRequired && (
        <PurchaseEntryForm
          unit={unit}
          disabled={disabled || deletingId !== null}
          canChangeUnit={canChangeUnitAndDelete}
          stockUpdate={addStockByDefault ? 'optional' : undefined}
          onCancel={closeForm}
          onSavingChange={setSaving}
          onSubmit={async (details, stockAdded) => {
            await onRecord(details, stockAdded);
            setVisibleCount(PAGE_SIZE);
            closeForm();
          }}
        />
      )}
      {!upgradeRequired && unitAndDeleteUpgradeRequired && (
        <Text style={styles.muted}>
          {editUpgradeRequired
            ? 'Update the Google Sheets connection script to edit or delete purchases and choose buying units.'
            : 'Update the Google Sheets connection script to change buying units or delete purchases.'}
        </Text>
      )}
      {!upgradeRequired && !unitAndDeleteUpgradeRequired && editUpgradeRequired && sorted.length > 0 && (
        <Text style={styles.muted}>Update the Google Sheets connection script to edit recorded purchases.</Text>
      )}

      {!sorted.length && !upgradeRequired && <Text style={styles.muted}>No purchases recorded yet.</Text>}
      {sorted.slice(0, visibleCount).map(purchase => {
        const date = purchaseDateKey(purchase.purchasedAt);
        const pricePerUnit = purchase.price / purchase.quantity;
        const editing = form?.purchase?.id === purchase.id;

        return (
          <View key={purchase.id} style={styles.purchase}>
            <View style={styles.purchaseHeader}>
              <Text style={styles.purchaseValue}>
                {formatPurchasePrice(purchase.price)} paid for {formatPurchaseQuantity(purchase.quantity)} {purchase.unit}
              </Text>
              {canEdit && !editing && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Edit purchase from ${purchase.place}${date ? ` on ${date}` : ''}`}
                  accessibilityState={{ disabled: isBusy }}
                  disabled={isBusy}
                  onPress={() => setForm({ purchase })}
                  style={[styles.editButton, isBusy && styles.disabled]}
                >
                  <Ionicons name="create-outline" size={17} color={Colors.primary} />
                  <Text style={styles.action}>Edit</Text>
                </TouchableOpacity>
              )}
              {canChangeUnitAndDelete && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Delete purchase from ${purchase.place}${date ? ` on ${date}` : ''}`}
                  accessibilityState={{ busy: deletingId === purchase.id, disabled: isBusy }}
                  disabled={isBusy}
                  onPress={() => confirmDelete(purchase)}
                  style={[styles.deleteButton, isBusy && styles.disabled]}
                >
                  <Ionicons name="trash-bin-outline" size={18} color={Colors.dangerText} />
                </TouchableOpacity>
              )}
            </View>
            {Number.isFinite(pricePerUnit) && (
              <Text style={styles.unitPrice}>{formatPurchasePrice(pricePerUnit)} per {purchase.unit}</Text>
            )}
            <Text style={styles.muted}>{purchase.place}</Text>
            <Text style={styles.muted}>{date || 'Date unavailable'}</Text>
            {deleteFailure?.id === purchase.id && (
              <Text accessibilityRole="alert" style={styles.error}>{deleteFailure.message}</Text>
            )}
            {editing && canEdit && (
              <PurchaseEntryForm
                purchase={purchase}
                unit={unit}
                disabled={disabled || deletingId !== null}
                canChangeUnit={canChangeUnitAndDelete}
                onCancel={closeForm}
                onSavingChange={setSaving}
                onSubmit={async details => {
                  await onEdit(purchase, details);
                  closeForm();
                }}
              />
            )}
          </View>
        );
      })}
      {sorted.length > visibleCount && (
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => setVisibleCount(count => count + PAGE_SIZE)}
          style={styles.toggleButton}
        >
          <Ionicons name="chevron-down-outline" size={18} color={Colors.primary} />
          <Text style={styles.action}>Show more purchases</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: Spacing.sm, paddingTop: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.border },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginBottom: Spacing.sm },
  title: { color: Colors.textPrimary, fontSize: Typography.fontSizes.lg, fontWeight: Typography.fontWeights.bold },
  average: { color: Colors.primaryDark, fontWeight: Typography.fontWeights.semibold, marginBottom: Spacing.xs },
  muted: { color: Colors.textSecondary, fontSize: Typography.fontSizes.sm },
  toggleButton: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, minHeight: 44 },
  action: { flexShrink: 1, color: Colors.primary, fontWeight: Typography.fontWeights.semibold },
  form: { backgroundColor: Colors.surfaceSubtle, borderRadius: BorderRadius.md, padding: Spacing.md, gap: Spacing.xs, marginBottom: Spacing.sm },
  label: { color: Colors.textPrimary, fontWeight: Typography.fontWeights.semibold, marginTop: Spacing.xs },
  input: { color: Colors.textPrimary, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.md, minHeight: 42, paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs },
  readOnlyInput: { backgroundColor: Colors.surfaceSubtle, color: Colors.textSecondary },
  error: { color: Colors.dangerText },
  formActions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.sm },
  cancelButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.md, borderRadius: BorderRadius.md, backgroundColor: Colors.primaryTint },
  saveButton: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, minHeight: 44, paddingHorizontal: Spacing.sm, backgroundColor: Colors.primary, borderRadius: BorderRadius.md },
  saveLabel: { flexShrink: 1, color: Colors.textLight, fontWeight: Typography.fontWeights.bold },
  disabled: { opacity: 0.6 },
  purchase: { paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: Colors.borderLight, gap: 2 },
  purchaseHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  purchaseValue: { flex: 1, color: Colors.textPrimary, fontWeight: Typography.fontWeights.semibold },
  unitPrice: { color: Colors.primaryDark, fontSize: Typography.fontSizes.sm },
  deleteButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.dangerBg, borderRadius: BorderRadius.md },
  editButton: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, minHeight: 44, paddingHorizontal: Spacing.sm, borderRadius: BorderRadius.md, backgroundColor: Colors.primaryTint },
});
