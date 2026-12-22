import type { InventoryItem, LowStockItem, RestockEntry, SubstituteGroup } from '../types';
import { calculateRestockQty } from './statusCalculator';

export function toLowStockItem(item: InventoryItem): LowStockItem {
  return {
    category: item.category,
    name: item.name,
    unit: item.unit,
    currentStock: item.currentStock,
    minLimit: item.minLimit,
    maxLimit: item.maxLimit,
    qtyToRestock: calculateRestockQty(item.currentStock, item.minLimit, item.maxLimit),
    status: 'Below Min',
    sheetRowIndex: item.rowIndex,
  };
}

export function calculateRestockEntries(
  itemsByCategory: Record<string, InventoryItem[]>,
  groups: readonly SubstituteGroup[] = [],
): RestockEntry[] {
  const entries: RestockEntry[] = [];
  const groupMembers = new Map(groups.map(group => [group.id, [] as InventoryItem[]]));

  for (const item of Object.values(itemsByCategory).flat()) {
    if (!item.name.trim() || item.restockPriority === 'notRequired') continue;

    const members = item.substituteGroupId ? groupMembers.get(item.substituteGroupId) : undefined;
    if (members) {
      members.push(item);
    } else if (item.currentStock < item.minLimit) {
      entries.push({
        type: 'item',
        priority: item.restockPriority === 'emergency' ? 'emergency' : 'normal',
        item: toLowStockItem(item),
      });
    }
  }

  for (const group of groups) {
    const members = groupMembers.get(group.id);
    if (!members?.length || !members.every(item => item.currentStock < item.minLimit)) continue;
    entries.push({
      type: 'group',
      priority: members.some(item => item.restockPriority === 'emergency') ? 'emergency' : 'normal',
      group,
      alternatives: members.map(toLowStockItem),
    });
  }

  return entries.sort((a, b) => Number(b.priority === 'emergency') - Number(a.priority === 'emergency'));
}

export function getRestockItemIds(entries: readonly RestockEntry[]): Set<string> {
  return new Set(entries.flatMap(entry => (entry.type === 'group' ? entry.alternatives : [entry.item])
    .map(item => `${item.category}_${item.sheetRowIndex}`)));
}
