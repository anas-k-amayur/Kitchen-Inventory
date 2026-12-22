import type { InventoryItem, RestockPriority, SubstituteGroup } from '../types';
import type { SheetSnapshotData } from '../utils/syncConflict';
import { calculateRestockEntries, getRestockItemIds, toLowStockItem } from '../utils/restock';
import { applyStockOperations } from '../utils/stockMutations';

const group: SubstituteGroup = { id: '00000000-0000-4000-8000-000000000001', name: 'Cooking oil' };
const priorities: RestockPriority[] = ['normal', 'emergency', 'notRequired'];

function item(rowIndex: number, overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: `Pantry_${rowIndex}`, category: 'Pantry', rowIndex, name: `Oil ${rowIndex}`, unit: 'L',
    minLimit: 2, maxLimit: 5, currentStock: 0, stockStatus: 'Below Min', restockQty: 5, percentOfMax: 0,
    ...overrides,
  };
}

describe('restock calculation', () => {
  it('defaults older items to Normal and lists Emergency first', () => {
    const oldItem = item(7);
    const emergency = item(8, { restockPriority: 'emergency', currentStock: 1 });
    const ignored = item(9, { restockPriority: 'notRequired' });
    const stockedEmergency = item(10, { restockPriority: 'emergency', currentStock: 2 });
    expect(calculateRestockEntries({ Pantry: [oldItem, emergency, ignored, stockedEmergency] })).toEqual([
      { type: 'item', priority: 'emergency', item: toLowStockItem(emergency) },
      { type: 'item', priority: 'normal', item: toLowStockItem(oldItem) },
    ]);
  });

  it.each(priorities.flatMap(first => priorities.map(second => [first, second] as const)))(
    'combines eligible low alternatives with %s and %s priorities', (first, second) => {
      const alternatives = [
        item(7, { currentStock: 0.25, restockPriority: first, substituteGroupId: group.id }),
        item(8, { currentStock: 1.42, maxLimit: 2.75, restockPriority: second, substituteGroupId: group.id }),
      ];
      const eligible = alternatives.filter(entry => entry.restockPriority !== 'notRequired');
      const restock = calculateRestockEntries({ Pantry: alternatives }, [group]);
      expect(restock).toHaveLength(eligible.length ? 1 : 0);
      if (eligible.length) {
        expect(restock[0]).toEqual({
          type: 'group', priority: [first, second].includes('emergency') ? 'emergency' : 'normal', group,
          alternatives: eligible.map(entry => expect.objectContaining({
            sheetRowIndex: entry.rowIndex, qtyToRestock: entry.rowIndex === 7 ? 4.75 : 1.33,
          })),
        });
        expect(getRestockItemIds(restock)).toEqual(new Set(eligible.map(entry => entry.id)));
      }
    },
  );

  it('suppresses a group at the minimum across categories and ignores stocked Not Required members', () => {
    const sunflower = item(7, { restockPriority: 'emergency', substituteGroupId: group.id });
    const coconut = item(7, { id: 'Other_7', category: 'Other', currentStock: 2, substituteGroupId: group.id });
    expect(calculateRestockEntries({ Pantry: [sunflower], Other: [coconut] }, [group])).toEqual([]);
    expect(calculateRestockEntries({
      Pantry: [sunflower], Other: [{ ...coconut, restockPriority: 'notRequired' }],
    }, [group])).toEqual([
      { type: 'group', priority: 'emergency', group, alternatives: [toLowStockItem(sunflower)] },
    ]);
    expect(calculateRestockEntries({ Pantry: [] }, [group])).toEqual([]);
  });

  it('recalculates from partial purchases, consumption, priorities, and group deletion', () => {
    const sunflower = item(7, { restockPriority: 'emergency', substituteGroupId: group.id });
    const coconut = item(8, { currentStock: 0.5, substituteGroupId: group.id });
    const original: SheetSnapshotData = {
      sheetId: 'sheet1', downloadedAt: 1, categories: [], itemsByCategory: { Pantry: [sunflower, coconut] },
      substituteGroups: [group], lowStock: [], kpis: { totalItems: 2, optimal: 0, belowMin: 2, aboveMax: 0 },
    };
    const purchase = {
      id: 'purchase1', category: 'Pantry', rowIndex: 8, name: coconut.name, unit: 'bottle',
      purchasedAt: '2026-12-22T12:00:00.000Z', price: 3.25, place: 'Market', quantity: 1,
    };
    const partial = applyStockOperations(original, [
      { type: 'purchase', purchase },
      { type: 'stock', category: 'Pantry', rowIndex: 8, newStock: 1.5 },
    ]);
    const restockFor = (snapshot: SheetSnapshotData) =>
      calculateRestockEntries(snapshot.itemsByCategory, snapshot.substituteGroups);
    expect(restockFor(partial)).toHaveLength(1);
    expect(partial.itemsByCategory.Pantry[0]).toEqual(sunflower);
    expect(partial.purchases).toEqual([purchase]);

    const stocked = applyStockOperations(partial, [{ type: 'stock', category: 'Pantry', rowIndex: 8, newStock: 2 }]);
    expect(restockFor(stocked)).toEqual([]);
    const consumed = applyStockOperations(stocked, [{ type: 'stock', category: 'Pantry', rowIndex: 8, newStock: 1 }]);
    expect(restockFor(consumed)).toHaveLength(1);

    const skipped = applyStockOperations(consumed, [{ ...sunflower, type: 'item', restockPriority: 'notRequired' }]);
    expect(restockFor(skipped)[0]).toMatchObject({ type: 'group', priority: 'normal', alternatives: [{ sheetRowIndex: 8 }] });

    const independent = applyStockOperations(consumed, [{ type: 'deleteGroup', id: group.id }]);
    expect(restockFor(independent)).toMatchObject([
      { type: 'item', priority: 'emergency', item: { sheetRowIndex: 7 } },
      { type: 'item', priority: 'normal', item: { sheetRowIndex: 8 } },
    ]);
    expect(independent.purchases).toEqual([purchase]);
  });
});
