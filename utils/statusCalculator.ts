import { CategoryHealth, StockStatus } from '../types';

/**
 * Calculates stock status based on current stock and min/max limits.
 */
export function calculateStockStatus(
  currentStock: number,
  minLimit: number,
  maxLimit: number,
  itemName?: string
): StockStatus {
  if (!itemName || itemName.trim() === '') {
    return 'Empty';
  }

  if (currentStock < minLimit) {
    return 'Below Min';
  }

  if (currentStock > maxLimit) {
    return 'Above Max';
  }

  return 'OK';
}

/**
 * Calculates restock or excess quantity matching spreadsheet formula in Col G:
 * If Below Min: maxLimit - currentStock (positive qty needed)
 * If Above Max: maxLimit - currentStock (negative qty excess)
 * If OK: 0
 */
export function calculateRestockQty(
  currentStock: number,
  minLimit: number,
  maxLimit: number
): number {
  if (currentStock < minLimit) {
    const diff = maxLimit - currentStock;
    return Math.round(diff * 100) / 100;
  }
  if (currentStock > maxLimit) {
    const excess = maxLimit - currentStock; // negative
    return Math.round(excess * 100) / 100;
  }
  return 0;
}

/**
 * Calculates percentage of max stock (0.0 to 1.0+)
 */
export function calculatePercentOfMax(
  currentStock: number,
  maxLimit: number
): number {
  if (maxLimit <= 0) return 0;
  return Math.round((currentStock / maxLimit) * 1000) / 1000;
}

/**
 * Computes category health string matching spreadsheet Col H:
 * - "Restock Needed" if belowMinCount > 0
 * - "Overstocked" if aboveMaxCount > 0
 * - "All Optimal" if belowMinCount == 0 && aboveMaxCount == 0 && totalItems > 0
 * - "—" if totalItems == 0
 */
export function calculateCategoryHealth(
  totalItems: number,
  belowMinCount: number,
  aboveMaxCount: number
): CategoryHealth {
  if (totalItems === 0) return '—';
  if (belowMinCount > 0) return 'Restock Needed';
  if (aboveMaxCount > 0) return 'Overstocked';
  return 'All Optimal';
}
