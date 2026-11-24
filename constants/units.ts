export interface UnitOption {
  value: string;
  label: string;
  stepSize: number;
  category: 'weight' | 'volume' | 'count' | 'other';
}

export const UNIT_OPTIONS: UnitOption[] = [
  // Weights
  { value: 'kg', label: 'Kilograms (kg)', stepSize: 0.5, category: 'weight' },
  { value: 'g', label: 'Grams (g)', stepSize: 50, category: 'weight' },

  // Volumes
  { value: 'L', label: 'Liters (L)', stepSize: 0.5, category: 'volume' },
  { value: 'ml', label: 'Milliliters (ml)', stepSize: 50, category: 'volume' },

  // Counts / Packages
  { value: 'pcs', label: 'Pieces (pcs)', stepSize: 1, category: 'count' },
  { value: 'packs', label: 'Packs (packs)', stepSize: 1, category: 'count' },
  { value: 'cans', label: 'Cans (cans)', stepSize: 1, category: 'count' },
  { value: 'jars', label: 'Jars (jars)', stepSize: 1, category: 'count' },
  { value: 'bottles', label: 'Bottles (bottles)', stepSize: 1, category: 'count' },
  { value: 'bunches', label: 'Bunches (bunches)', stepSize: 1, category: 'count' },
  { value: 'loaves', label: 'Loaves (loaves)', stepSize: 1, category: 'count' },
  { value: 'dozen', label: 'Dozen (dozen)', stepSize: 0.5, category: 'count' },
];

export const DEFAULT_UNIT = 'pcs';
