import { CategorySummary, InventoryItem, SubstituteGroup } from '../types';
import type { StockOperation } from '../services/stockSync';
import { isRestockPriority, isSubstituteGroupId, isSubstituteGroupName } from './restockMetadata';
import { SHEET_CONSTANTS } from './rowMapper';
import { recomputeDerivedSummaries, SheetSnapshotData } from './syncConflict';
import { calculatePercentOfMax, calculateRestockQty, calculateStockStatus } from './statusCalculator';

type ItemRestockFields = Pick<InventoryItem, 'restockPriority' | 'substituteGroupId'>;

function mergeRestockFields(
  existing: InventoryItem | undefined,
  changes: ItemRestockFields,
  substituteGroups: SubstituteGroup[] | undefined,
): ItemRestockFields {
  const { restockPriority: priorityChange, substituteGroupId: groupChange } = changes;
  if (priorityChange !== undefined && !isRestockPriority(priorityChange)) {
    throw new Error('Choose a valid restock priority.');
  }
  if (groupChange != null && !substituteGroups?.some(group => group.id === groupChange)) {
    throw new Error('This substitute group no longer exists.');
  }
  const restockPriority = priorityChange ?? existing?.restockPriority;
  const substituteGroupId = groupChange === undefined ? existing?.substituteGroupId : groupChange;
  return {
    ...(restockPriority !== undefined ? { restockPriority } : {}),
    ...(substituteGroupId !== undefined ? { substituteGroupId } : {}),
  };
}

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
  let substituteGroups = base.substituteGroups;
  for (const operation of operations) {
    if (operation.type === 'saveGroup') {
      const { id, create } = operation;
      const name = operation.name.trim();
      if (!isSubstituteGroupId(id) || !isSubstituteGroupName(name)) {
        throw new Error('Use a group name between 1 and 80 characters.');
      }
      const groups = substituteGroups ?? [];
      const existing = groups.find(group => group.id === id);
      if (create && existing) {
        if (existing.name === name) continue;
        throw new Error('This substitute group already exists.');
      }
      if (!create && !existing) throw new Error('This substitute group no longer exists.');
      if (groups.some(group => group.id !== id && group.name.toLowerCase() === name.toLowerCase())) {
        throw new Error('A substitute group with this name already exists.');
      }
      substituteGroups = existing ? groups.map(group => group.id === id ? { id, name } : group) : [...groups, { id, name }];
      continue;
    }
    if (operation.type === 'deleteGroup') {
      const { id } = operation;
      if (!substituteGroups?.some(group => group.id === id)) {
        throw new Error('This substitute group no longer exists.');
      }
      substituteGroups = substituteGroups.filter(group => group.id !== id);
      for (const [category, items] of Object.entries(itemsByCategory)) {
        itemsByCategory[category] = items.map(item => item.substituteGroupId === id
          ? { ...item, substituteGroupId: null }
          : item);
      }
      continue;
    }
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
    const restockFields = mergeRestockFields(existing, operation.type === 'stock' ? {} : operation, substituteGroups);
    if (operation.type === 'setRestockSettings') {
      if (!existing) throw new Error('This item has changed. Reopen it to update restock settings.');
      itemsByCategory[category] = items.map(item => item === existing ? { ...item, ...restockFields } : item);
      continue;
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
      ...restockFields,
    };
    itemsByCategory[targetCategory] = [...targetItems.filter(value => value.rowIndex !== targetRowIndex), item]
      .sort((a, b) => a.rowIndex - b.rowIndex);
  }
  return {
    ...base,
    ...recomputeDerivedSummaries(categories, itemsByCategory),
    itemsByCategory,
    ...(purchases ? { purchases } : {}),
    ...(substituteGroups ? { substituteGroups } : {}),
  };
}
