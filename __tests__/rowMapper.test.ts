import {
  parseCategoryRows,
  getCategoryCapacity,
  parseDashboardCategories,
  parseDashboardKPIs,
  parseLowStockList,
  findNextCategoryRow,
  SHEET_CONSTANTS,
} from '../utils/rowMapper';

describe('Row Mapper and Spreadsheet Schema Integration', () => {
  const sampleSpicesRawRows = [
    ['Turmeric Powder', 'g', 250, 50, 180, 'OK', 0, 0.72, ''],
    ['Cumin Seeds', 'g', 200, 40, 25, 'Below Min', 175, 0.125, 1],
    ['Black Peppercorns', 'g', 150, 30, 110, 'OK', 0, 0.733, ''],
    ['Red Chili Powder', 'g', 250, 50, 300, 'Above Max', -50, 1.2, ''],
    ['Sea Salt', 'g', 1000, 200, 650, 'OK', 0, 0.65, ''],
    ['', '', '', '', '', '', '', '', ''],
    ['', '', '', '', '', '', '', '', ''],
  ];

  test('parses category items from raw rows 7 to 18 correctly', () => {
    const items = parseCategoryRows('Spices', sampleSpicesRawRows);
    expect(items.length).toBe(5);

    expect(items[0]).toEqual({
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
    });

    expect(items[1].name).toBe('Cumin Seeds');
    expect(items[1].rowIndex).toBe(8);
    expect(items[1].stockStatus).toBe('Below Min');
    expect(items[1].restockQty).toBe(175);
    expect(items[1].lowIdx).toBe(1);
  });

  test('calculates category capacity and next unoccupied row', () => {
    const items = parseCategoryRows('Spices', sampleSpicesRawRows);
    const capacity = getCategoryCapacity('Spices', items);

    expect(capacity.totalRows).toBe(SHEET_CONSTANTS.ITEM_MAX_COUNT); // 12
    expect(capacity.occupiedRows).toBe(5);
    expect(capacity.availableRows).toBe(7);
    expect(capacity.isFull).toBe(false);
    expect(capacity.nextRowIndex).toBe(12); // Rows 7, 8, 9, 10, 11 occupied -> row 12 is next
  });

  test('identifies when category reaches 12 items full capacity', () => {
    const fullItems = Array.from({ length: 12 }, (_, i) => ({
      id: `Spices_${7 + i}`,
      category: 'Spices',
      rowIndex: 7 + i,
      name: `Spice ${i + 1}`,
      unit: 'g',
      maxLimit: 100,
      minLimit: 20,
      currentStock: 50,
      stockStatus: 'OK' as const,
      restockQty: 0,
      percentOfMax: 0.5,
    }));

    const capacity = getCategoryCapacity('Spices', fullItems);
    expect(capacity.occupiedRows).toBe(12);
    expect(capacity.availableRows).toBe(0);
    expect(capacity.isFull).toBe(true);
    expect(capacity.nextRowIndex).toBeUndefined();
  });

  test('parses Dashboard KPIs from Row 20 (Dashboard!B20:E20)', () => {
    const kpiRow = [35, 23, 7, 5];
    const kpis = parseDashboardKPIs(kpiRow);

    expect(kpis.totalItems).toBe(35);
    expect(kpis.optimal).toBe(23);
    expect(kpis.belowMin).toBe(7);
    expect(kpis.aboveMax).toBe(5);
  });

  test('parses Dashboard category summaries from Dashboard!A10:H19', () => {
    const rawCategories = [
      ['Spices', 5, 3, 1, 1, 0.6, 0.686, 'Restock Needed'],
      ['Vegetables', 5, 3, 2, 0, 0.6, 0.455, 'Restock Needed'],
      ['Fruits', 5, 5, 0, 0, 1.0, 0.631, 'All Optimal'],
      ['Total / Overall', 35, 23, 7, 5, 0.65, 0.64, '7 to Restock'], // ignored
      ['', '', '', '', '', '', '', ''], // empty expansion slot
    ];

    const summaries = parseDashboardCategories(rawCategories);
    expect(summaries.length).toBe(3);
    expect(summaries[0].category).toBe('Spices');
    expect(summaries[0].rowIndex).toBe(10);
    expect(summaries[0].categoryHealth).toBe('Restock Needed');
    expect(summaries[2].category).toBe('Fruits');
    expect(summaries[2].rowIndex).toBe(12);
    expect(summaries[2].categoryHealth).toBe('All Optimal');
  });

  test('parses Low Stock list from Dashboard!A45:H56', () => {
    const rawLowStock = [
      ['Spices', 'Cumin Seeds', 'g', 25, 40, 200, 175, 'Below Min'],
      ['Vegetables', 'Tomatoes', 'kg', 0.3, 0.5, 2, 1.7, 'Below Min'],
      ['', '', '', '', '', '', '', ''],
    ];

    const lowStock = parseLowStockList(rawLowStock);
    expect(lowStock.length).toBe(2);
    expect(lowStock[0].category).toBe('Spices');
    expect(lowStock[0].name).toBe('Cumin Seeds');
    expect(lowStock[0].qtyToRestock).toBe(175);
    expect(lowStock[0].sheetRowIndex).toBe(45);
    expect(lowStock[1].name).toBe('Tomatoes');
    expect(lowStock[1].sheetRowIndex).toBe(46);
  });

  test('finds next available category expansion row in A10:A19', () => {
    const existing = [
      { category: 'Spices', rowIndex: 10, totalItems: 5, okCount: 3, belowMinCount: 1, aboveMaxCount: 1, percentHealthy: 0.6, avgPercentOfMax: 0.68, categoryHealth: 'Restock Needed' },
      { category: 'Vegetables', rowIndex: 11, totalItems: 5, okCount: 3, belowMinCount: 2, aboveMaxCount: 0, percentHealthy: 0.6, avgPercentOfMax: 0.45, categoryHealth: 'Restock Needed' },
    ];

    const nextRow = findNextCategoryRow(existing);
    expect(nextRow).toBe(12);
  });
});
