import {
  getStepSizeForUnit,
  calculateNextStock,
  formatStockValue,
} from '../utils/smartStepper';

describe('Smart Stepper and Unit Helpers', () => {
  test('returns 0.5 step size for kg, L, dozen', () => {
    expect(getStepSizeForUnit('kg')).toBe(0.5);
    expect(getStepSizeForUnit('KG')).toBe(0.5);
    expect(getStepSizeForUnit('L')).toBe(0.5);
    expect(getStepSizeForUnit('liter')).toBe(0.5);
    expect(getStepSizeForUnit('dozen')).toBe(0.5);
  });

  test('returns 50 step size for g, ml', () => {
    expect(getStepSizeForUnit('g')).toBe(50);
    expect(getStepSizeForUnit('G')).toBe(50);
    expect(getStepSizeForUnit('grams')).toBe(50);
    expect(getStepSizeForUnit('ml')).toBe(50);
  });

  test('returns 1 step size for pcs, packs, cans, jars, bottles, bunches, loaves or custom text', () => {
    expect(getStepSizeForUnit('pcs')).toBe(1);
    expect(getStepSizeForUnit('packs')).toBe(1);
    expect(getStepSizeForUnit('cans')).toBe(1);
    expect(getStepSizeForUnit('jars')).toBe(1);
    expect(getStepSizeForUnit('bottles')).toBe(1);
    expect(getStepSizeForUnit('bunches')).toBe(1);
    expect(getStepSizeForUnit('loaves')).toBe(1);
    expect(getStepSizeForUnit('tub')).toBe(1);
  });

  test('increments and decrements cleanly avoiding floating point errors', () => {
    // 0.3 + 0.5 in floating point is 0.8000000000000001
    expect(calculateNextStock(0.3, 'increment', 'kg')).toBe(0.8);
    // 0.8 - 0.5 = 0.3
    expect(calculateNextStock(0.8, 'decrement', 'kg')).toBe(0.3);

    // 25 + 50 = 75
    expect(calculateNextStock(25, 'increment', 'g')).toBe(75);
    // 75 - 50 = 25
    expect(calculateNextStock(75, 'decrement', 'g')).toBe(25);
  });

  test('never drops below 0 when decrementing', () => {
    expect(calculateNextStock(0.2, 'decrement', 'kg')).toBe(0);
    expect(calculateNextStock(0, 'decrement', 'pcs')).toBe(0);
  });

  test('formats stock values cleanly', () => {
    expect(formatStockValue(5)).toBe('5');
    expect(formatStockValue(0.5)).toBe('0.5');
    expect(formatStockValue(0.25)).toBe('0.25');
    expect(formatStockValue(180)).toBe('180');
    expect(formatStockValue(0)).toBe('0');
  });
});
