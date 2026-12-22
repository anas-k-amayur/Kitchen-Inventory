import {
  haveCategoryItemsChanged,
  haveSheetSnapshotsChanged,
  recomputeDerivedSummaries,
  SheetSnapshotData,
} from '../utils/syncConflict';
import { CategorySummary, InventoryItem } from '../types';

const makeItem = (overrides: Partial<InventoryItem> = {}): InventoryItem => ({
  id: 'Spices_7',
  category: 'Spices',
  rowIndex: 7,
  name: 'Turmeric Powder',
  unit: 'g',
  maxLimit: 250,
  minLimit: 50,
  currentStock: 180,
  stockStatus: 'OK',
  restockQty: 0,
  percentOfMax: 0.72,
  lowIdx: null,
  ...overrides,
});

const makeCategory = (overrides: Partial<CategorySummary> = {}): CategorySummary => ({
  category: 'Spices',
  rowIndex: 10,
  totalItems: 1,
  okCount: 1,
  belowMinCount: 0,
  aboveMaxCount: 0,
  percentHealthy: 1,
  avgPercentOfMax: 0.72,
  categoryHealth: 'All Optimal',
  ...overrides,
});

describe('Sync Conflict Detection and Baseline Comparison', () => {
  test('reports no change when items match regardless of array ordering or formula fields', () => {
    const a1 = makeItem({ rowIndex: 7, name: 'Turmeric', currentStock: 180, stockStatus: 'OK' });
    const a2 = makeItem({ rowIndex: 8, name: 'Cumin', currentStock: 25 });

    const b1 = makeItem({ rowIndex: 8, name: ' Cumin ', currentStock: 25 });
    const b2 = makeItem({
      rowIndex: 7,
      name: 'Turmeric',
      currentStock: 180,
      // Formula-derived values differing shouldn't trigger false conflicts
      percentOfMax: 0.720001,
    });

    expect(haveCategoryItemsChanged([a1, a2], [b1, b2])).toBe(false);
  });

  test('detects when stock, name, unit, limits, or rows change on Google Sheet', () => {
    const base = [makeItem({ rowIndex: 7, name: 'Turmeric', currentStock: 180 })];

    expect(
      haveCategoryItemsChanged(base, [makeItem({ rowIndex: 7, name: 'Turmeric', currentStock: 150 })])
    ).toBe(true);

    expect(
      haveCategoryItemsChanged(base, [makeItem({ rowIndex: 7, name: 'Sea Salt', currentStock: 180 })])
    ).toBe(true);

    expect(
      haveCategoryItemsChanged(base, [makeItem({ rowIndex: 7, name: 'Turmeric', minLimit: 60 })])
    ).toBe(true);

    expect(haveCategoryItemsChanged(base, [])).toBe(true);
  });

  test('treats implicit defaults as normal and detects changes to priority, membership, or group names', () => {
    const id = 'cf22f3b5-2217-4661-9615-cbf3e741f8fc';
    const ungrouped = makeItem();
    expect(haveCategoryItemsChanged([ungrouped], [{ ...ungrouped, restockPriority: 'normal', substituteGroupId: null }])).toBe(false);
    expect(haveCategoryItemsChanged([ungrouped], [{ ...ungrouped, restockPriority: 'notRequired' }])).toBe(true);
    expect(haveCategoryItemsChanged([ungrouped], [{ ...ungrouped, substituteGroupId: id }])).toBe(true);

    const baseline: SheetSnapshotData = {
      sheetId: 'sheet-1', downloadedAt: 1000, lowStock: [], categories: [], itemsByCategory: {},
      kpis: { totalItems: 0, optimal: 0, belowMin: 0, aboveMax: 0 },
      substituteGroups: [{ id, name: 'Whole spices' }],
    };
    expect(haveSheetSnapshotsChanged(baseline, { ...baseline, substituteGroups: [{ id, name: 'Spices' }] })).toMatchObject({
      changed: true, reason: 'Substitute groups changed on Google Sheet.',
    });
  });

  test('detects changes across any category or category list in full sheet snapshot', () => {
    const baseline: SheetSnapshotData = {
      sheetId: 'sheet-1',
      kpis: { totalItems: 2, optimal: 2, belowMin: 0, aboveMax: 0 },
      categories: [
        makeCategory({ category: 'Spices', rowIndex: 10 }),
        makeCategory({ category: 'Dairy', rowIndex: 11 }),
      ],
      itemsByCategory: {
        Spices: [makeItem({ category: 'Spices', rowIndex: 7, name: 'Salt', currentStock: 500 })],
        Dairy: [makeItem({ category: 'Dairy', rowIndex: 7, name: 'Milk', unit: 'L', maxLimit: 4, minLimit: 1, currentStock: 2 })],
      },
      lowStock: [],
      downloadedAt: 1000,
    };

    // Exact match
    expect(
      haveSheetSnapshotsChanged(baseline, {
        categories: baseline.categories,
        itemsByCategory: baseline.itemsByCategory,
      }).changed
    ).toBe(false);

    // Change in Dairy while user is on Spices is still detected
    const liveDairyChanged = {
      categories: baseline.categories,
      itemsByCategory: {
        ...baseline.itemsByCategory,
        Dairy: [makeItem({ category: 'Dairy', rowIndex: 7, name: 'Milk', unit: 'L', maxLimit: 4, minLimit: 1, currentStock: 0.5 })],
      },
    };
    const conflict = haveSheetSnapshotsChanged(baseline, liveDairyChanged);
    expect(conflict.changed).toBe(true);
    expect(conflict.reason).toContain('Dairy');

    // New category added remotely
    const liveCatAdded = {
      categories: [...baseline.categories, makeCategory({ category: 'Snacks', rowIndex: 12 })],
      itemsByCategory: { ...baseline.itemsByCategory, Snacks: [] },
    };
    expect(haveSheetSnapshotsChanged(baseline, liveCatAdded).changed).toBe(true);
  });

  test('recomputeDerivedSummaries updates KPIs, CategoryHealth, and LowStock list accurately', () => {
    const cats = [
      makeCategory({ category: 'Spices', rowIndex: 10 }),
      makeCategory({ category: 'Dairy', rowIndex: 11 }),
    ];
    const itemsByCategory: Record<string, InventoryItem[]> = {
      Spices: [
        makeItem({ rowIndex: 7, name: 'Turmeric', maxLimit: 200, minLimit: 50, currentStock: 100 }), // OK (0.5)
        makeItem({ rowIndex: 8, name: 'Cumin', maxLimit: 200, minLimit: 50, currentStock: 20 }), // Below Min (0.1)
      ],
      Dairy: [
        makeItem({ category: 'Dairy', rowIndex: 7, name: 'Butter', unit: 'packs', maxLimit: 4, minLimit: 1, currentStock: 5 }), // Above Max (1.25)
      ],
    };

    const result = recomputeDerivedSummaries(cats, itemsByCategory);

    expect(result.kpis).toEqual({
      totalItems: 3,
      optimal: 1,
      belowMin: 1,
      aboveMax: 1,
    });
    expect(result.lowStock).toHaveLength(1);
    expect(result.lowStock[0]).toMatchObject({
      category: 'Spices',
      name: 'Cumin',
      qtyToRestock: 180,
    });
    expect(result.categories[0].categoryHealth).toBe('Restock Needed');
    expect(result.categories[0].belowMinCount).toBe(1);
    expect(result.categories[1].categoryHealth).toBe('Overstocked');
    expect(result.categories[1].aboveMaxCount).toBe(1);
  });
});
