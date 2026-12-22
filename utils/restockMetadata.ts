import type { RestockPriority } from '../types';

export function isRestockPriority(value: unknown): value is RestockPriority {
  return value === 'emergency' || value === 'normal' || value === 'notRequired';
}

export function isSubstituteGroupId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
}

export function isSubstituteGroupName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 80 &&
    value === value.trim() && !/[\x00-\x1f\x7f]/.test(value);
}
