import {
  calculateStockStatus,
  calculateRestockQty,
  calculatePercentOfMax,
  calculateCategoryHealth,
} from '../utils/statusCalculator';

describe('Stock Status and Health Calculations', () => {
  describe('calculateStockStatus', () => {
    test('returns "Below Min" when stock is strictly less than minLimit', () => {
      expect(calculateStockStatus(0.5, 1.0, 4.0, 'Whole Milk')).toBe('Below Min');
      expect(calculateStockStatus(25, 40, 200, 'Cumin Seeds')).toBe('Below Min');
    });

    test('returns "Above Max" when stock is strictly greater than maxLimit', () => {
      expect(calculateStockStatus(300, 50, 250, 'Red Chili Powder')).toBe('Above Max');
      expect(calculateStockStatus(8, 2, 6, 'Dry Pasta')).toBe('Above Max');
    });

    test('returns "OK" when stock is within min and max limits', () => {
      expect(calculateStockStatus(180, 50, 250, 'Turmeric Powder')).toBe('OK');
      expect(calculateStockStatus(1.0, 1.0, 4.0, 'Milk at boundary')).toBe('OK');
      expect(calculateStockStatus(4.0, 1.0, 4.0, 'Milk at max boundary')).toBe('OK');
    });

    test('returns "Empty" when item name is missing', () => {
      expect(calculateStockStatus(0, 1, 5, '')).toBe('Empty');
      expect(calculateStockStatus(0, 1, 5, '   ')).toBe('Empty');
    });
  });

  describe('calculateRestockQty', () => {
    test('returns positive qty to restock when Below Min (maxLimit - currentStock)', () => {
      // e.g. Cumin Seeds: max 200, current 25 -> restock 175
      expect(calculateRestockQty(25, 40, 200)).toBe(175);
      // Tomatoes: max 2.0, min 0.5, current 0.3 -> restock 1.7
      expect(calculateRestockQty(0.3, 0.5, 2.0)).toBe(1.7);
    });

    test('returns negative excess qty when Above Max (maxLimit - currentStock)', () => {
      // Red Chili: max 250, min 50, current 300 -> excess -50
      expect(calculateRestockQty(300, 50, 250)).toBe(-50);
      // Dry Pasta: max 6, min 2, current 8 -> excess -2
      expect(calculateRestockQty(8, 2, 6)).toBe(-2);
    });

    test('returns 0 when status is OK', () => {
      expect(calculateRestockQty(180, 50, 250)).toBe(0);
    });
  });

  describe('calculatePercentOfMax', () => {
    test('calculates correct percentage formatted cleanly', () => {
      expect(calculatePercentOfMax(180, 250)).toBe(0.72);
      expect(calculatePercentOfMax(25, 200)).toBe(0.125);
      expect(calculatePercentOfMax(300, 250)).toBe(1.2);
    });

    test('safely handles 0 maxLimit', () => {
      expect(calculatePercentOfMax(5, 0)).toBe(0);
    });
  });

  describe('calculateCategoryHealth', () => {
    test('returns "Restock Needed" if belowMinCount > 0', () => {
      expect(calculateCategoryHealth(5, 1, 0)).toBe('Restock Needed');
      expect(calculateCategoryHealth(5, 2, 1)).toBe('Restock Needed');
    });

    test('returns "Overstocked" if belowMinCount == 0 and aboveMaxCount > 0', () => {
      expect(calculateCategoryHealth(5, 0, 2)).toBe('Overstocked');
    });

    test('returns "All Optimal" if belowMinCount == 0 and aboveMaxCount == 0 and totalItems > 0', () => {
      expect(calculateCategoryHealth(5, 0, 0)).toBe('All Optimal');
    });

    test('returns "—" if totalItems == 0', () => {
      expect(calculateCategoryHealth(0, 0, 0)).toBe('—');
    });
  });
});
