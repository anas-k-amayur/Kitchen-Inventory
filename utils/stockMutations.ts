import { CategorySummary, InventoryItem } from '../types';
import type { StockOperation } from '../services/stockSync';
import { SHEET_CONSTANTS } from './rowMapper';
import { recomputeDerivedSummaries, SheetSnapshotData } from './syncConflict';
import { calculatePercentOfMax, calculateRestockQty, calculateStockStatus } from './statusCalculator';

export function applyStockOperations(
  base: SheetSnapshotData,
  operations: readonly StockOperation[]
): SheetSnapshotData {
  const itemsByCategory: Record<string, InventoryItem[]> = Object.assign(
    Object.create(null),
    base.itemsByCategory
  );
  const categories = [...base.categories];
  let purchases = base.purchases;
  for (const operation of operations) {
    if (operation.type === 'purchase') {
      const purchase = operation.purchase;
      const item = itemsByCategory[purchase.category]?.find(value => value.rowIndex === purchase.rowIndex);
      if (!item || item.name !== purchase.name) {
        throw new Error('This item has changed. Reopen it to record the purchase.');
      }
      if (purchases?.some(value => value.id === purchase.id)) {
        throw new Error('This purchase has already been recorded.');
      }
      purchases = [...(purchases ?? []), purchase];
      continue;
    }
    if (operation.type === 'editPurchase' || operation.type === 'deletePurchase') {
      const index = purchases?.findIndex(purchase => purchase.id === operation.id && purchase.rowIndex !== 0) ?? -1;
      if (!purchases || index === -1) {
        const action = operation.type === 'deletePurchase' ? 'delete' : 'edit';
        throw new Error(`This purchase is no longer available to ${action}.`);
      }
      purchases = [...purchases];
      if (operation.type === 'deletePurchase') {
        purchases.splice(index, 1);
      } else {
        const { purchasedAt, quantity, price, place, unit } = operation;
        const purchase = purchases[index];
        purchases[index] = { ...purchase, purchasedAt, quantity, price, place, unit: unit ?? purchase.unit };
      }
      continue;
    }
    if (operation.type === 'category') {
      const category: CategorySummary = {
        category: operation.categoryName,
        rowIndex: operation.dashboardRow,
        totalItems: 0,
        okCount: 0,
        belowMinCount: 0,
        aboveMaxCount: 0,
        percentHealthy: 1,
        avgPercentOfMax: 0,
        categoryHealth: '—',
      };
      categories.push(category);
      categories.sort((a, b) => a.rowIndex - b.rowIndex);
      itemsByCategory[category.category] = [];
      continue;
    }

    const { category, rowIndex } = operation;
    const items = itemsByCategory[category] || [];
    const existing = items.find(item => item.rowIndex === rowIndex);
    if (operation.type === 'delete') {
      itemsByCategory[category] = items.filter(item => item.rowIndex !== rowIndex);
      purchases = purchases?.map(purchase => purchase.category === category && purchase.rowIndex === rowIndex
        ? { ...purchase, rowIndex: 0 }
        : purchase);
      continue;
    }
    if (operation.type === 'stock' && !existing) {
      throw new Error('This item has changed. Reopen it to update the stock.');
    }
    let targetCategory = category;
    let targetRowIndex = rowIndex;
    let targetItems = items;
    if (operation.type === 'moveItem') {
      if (!existing) throw new Error('This item has changed. Reopen it before moving it.');
      const { destinationCategory, destinationRowIndex } = operation;
      const destinationItems = itemsByCategory[destinationCategory];
      if (!destinationItems || destinationCategory === category) {
        throw new Error('Choose a different inventory category.');
      }
      if (!Number.isInteger(destinationRowIndex) || destinationRowIndex < SHEET_CONSTANTS.ITEM_START_ROW ||
        destinationRowIndex > SHEET_CONSTANTS.ITEM_END_ROW ||
        destinationItems.some(item => item.rowIndex === destinationRowIndex)) {
        throw new Error('The destination slot is unavailable. Choose an empty slot.');
      }

      itemsByCategory[category] = items.filter(item => item.rowIndex !== rowIndex);
      purchases = purchases?.map(purchase => purchase.category === category && purchase.rowIndex === rowIndex
        ? { ...purchase, category: destinationCategory, rowIndex: destinationRowIndex }
        : purchase);
      targetCategory = destinationCategory;
      targetRowIndex = destinationRowIndex;
      targetItems = destinationItems;
    }
    const values = operation.type === 'stock'
      ? { ...existing!, currentStock: operation.newStock }
      : operation;
    const { name, unit, maxLimit, minLimit, currentStock } = values;
    const item: InventoryItem = {
      id: `${targetCategory}_${targetRowIndex}`,
      category: targetCategory,
      rowIndex: targetRowIndex,
      name,
      unit,
      maxLimit,
      minLimit,
      currentStock,
      stockStatus: calculateStockStatus(currentStock, minLimit, maxLimit, name),
      restockQty: calculateRestockQty(currentStock, minLimit, maxLimit),
      percentOfMax: calculatePercentOfMax(currentStock, maxLimit),
    };
    itemsByCategory[targetCategory] = [...targetItems.filter(value => value.rowIndex !== targetRowIndex), item]
      .sort((a, b) => a.rowIndex - b.rowIndex);
  }
  return {
    ...base,
    ...recomputeDerivedSummaries(categories, itemsByCategory),
    itemsByCategory,
    ...(purchases ? { purchases } : {}),
  };
}
