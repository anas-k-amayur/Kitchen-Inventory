import { UNIT_OPTIONS } from '../constants/units';

/**
 * Returns the smart step size for a given unit:
 * - 0.5 for kg, L, dozen
 * - 50 for g, ml
 * - 1 for pcs, packs, cans, jars, bottles, bunches, loaves, or custom text
 */
export function getStepSizeForUnit(unit: string): number {
  if (!unit) return 1;
  const normalized = unit.trim().toLowerCase();
  
  if (normalized === 'kg' || normalized === 'l' || normalized === 'liter' || normalized === 'liters' || normalized === 'dozen') {
    return 0.5;
  }
  if (normalized === 'g' || normalized === 'gram' || normalized === 'grams' || normalized === 'ml') {
    return 50;
  }
  
  const found = UNIT_OPTIONS.find(u => u.value.toLowerCase() === normalized);
  if (found) {
    return found.stepSize;
  }

  return 1;
}

/**
 * Cleanly increments or decrements stock, respecting step size, minimum 0, and precision.
 */
export function calculateNextStock(
  current: number,
  direction: 'increment' | 'decrement',
  unit: string
): number {
  const step = getStepSizeForUnit(unit);
  let next = direction === 'increment' ? current + step : current - step;

  // Never drop below 0
  if (next < 0) {
    next = 0;
  }

  // Handle JavaScript IEEE-754 precision issues (e.g. 0.1 + 0.2 = 0.30000000000000004)
  if (step < 1) {
    return Math.round(next * 100) / 100;
  }
  return Math.round(next * 10) / 10;
}

/**
 * Format numeric stock display cleanly (e.g. 0.5, 50, 1)
 */
export function formatStockValue(val: number): string {
  if (isNaN(val) || val === null || val === undefined) return '0';
  // If integer, display as integer
  if (Number.isInteger(val)) {
    return val.toString();
  }
  // Otherwise up to 2 decimal places, trimming trailing zeros
  return parseFloat(val.toFixed(2)).toString();
}
