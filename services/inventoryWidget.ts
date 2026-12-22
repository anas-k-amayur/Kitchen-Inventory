import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import type { CategorySummary, InventoryItem, RestockEntry } from '../types';
import { formatStockValue } from '../utils/smartStepper';

interface InventoryWidgetModule {
  setSnapshot(payload: string): Promise<void>;
}

const nativeWidget = Platform.OS === 'android'
  ? requireOptionalNativeModule<InventoryWidgetModule>('InventoryWidget')
  : null;
const MAX_PREVIEW_ROWS = 3;
let pendingUpdate = Promise.resolve();

function updateWidget(payload: string): void {
  const widget = nativeWidget;
  if (!widget) return;
  // Preserve the order of updates when switching sheets or making consecutive edits.
  pendingUpdate = pendingUpdate
    .then(() => widget.setSnapshot(payload))
    .catch(() => console.warn('Could not update the inventory widget.'));
}

function quantityLabel(quantity: number, unit: string, name: string): string {
  return [formatStockValue(quantity), unit].filter(Boolean).join(' ') + ' · ' + name;
}

export function publishInventoryWidget(
  categories: CategorySummary[],
  itemsByCategory: Record<string, InventoryItem[]>,
  restock: readonly RestockEntry[],
): void {
  if (!nativeWidget) return;

  const items = categories.flatMap(({ category }) =>
    (itemsByCategory[category] ?? []).filter(item => item.name.trim() && item.restockPriority !== 'notRequired')
  );
  const restockRows = restock.slice(0, MAX_PREVIEW_ROWS).map(entry => {
    const label = entry.type === 'group' ? `${entry.group.name} · Buy any one` :
      quantityLabel(entry.item.qtyToRestock, entry.item.unit, entry.item.name);
    return entry.priority === 'emergency' ? `Emergency · ${label}` : label;
  });

  updateWidget(JSON.stringify({
    dashboard: {
      summary: items.length + ' items · ' + restock.length + ' to buy',
      rows: restockRows,
      totalRows: restock.length,
    },
    inventory: {
      summary: items.length + ' items in stock list',
      rows: items.slice(0, MAX_PREVIEW_ROWS)
        .map(item => quantityLabel(item.currentStock, item.unit, item.name)),
      totalRows: items.length,
    },
    restock: {
      summary: restock.length ? restock.length + ' to buy' : 'Nothing to restock',
      rows: restockRows,
      totalRows: restock.length,
    },
  }));
}

export function clearInventoryWidget(): void {
  updateWidget('');
}
