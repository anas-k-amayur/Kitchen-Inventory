import {
  CategorySummary,
  DashboardKPIs,
  InventoryItem,
  LowStockItem,
  StockPurchase,
  SubstituteGroup,
} from '../types';
import { toLowStockItem } from './restock';
import {
  calculateCategoryHealth,
  calculatePercentOfMax,
  calculateStockStatus,
} from './statusCalculator';

export interface SheetSnapshotData {
  sheetId: string;
  kpis: DashboardKPIs;
  categories: CategorySummary[];
  itemsByCategory: Record<string, InventoryItem[]>;
  lowStock: LowStockItem[];
  downloadedAt: number;
  purchases?: StockPurchase[];
  purchaseHistorySupported?: boolean;
  purchaseEditingSupported?: boolean;
  purchaseUnitAndDeleteSupported?: boolean;
  itemMoveSupported?: boolean;
  categoryItemLimit?: number;
  substituteGroups?: SubstituteGroup[];
  restockPlanningSupported?: boolean;
}

export interface ConflictCheckResult {
  changed: boolean;
  reason?: string;
}

function numbersEqual(a: number, b: number): boolean {
  const na = Number.isFinite(a) ? a : 0;
  const nb = Number.isFinite(b) ? b : 0;
  return Math.abs(na - nb) <= 1e-6;
}

function normalizeText(s: string | undefined | null): string {
  return (s ?? '').trim();
}

/**
 * Compares item values and restock settings, ignoring derived formula values.
 */
export function haveCategoryItemsChanged(
  baselineItems: InventoryItem[] = [],
  liveItems: InventoryItem[] = []
): boolean {
  const sortByRow = (arr: InventoryItem[]) =>
    [...arr].sort((a, b) => a.rowIndex - b.rowIndex);

  const baseSorted = sortByRow(baselineItems);
  const liveSorted = sortByRow(liveItems);

  if (baseSorted.length !== liveSorted.length) {
    return true;
  }

  for (let i = 0; i < baseSorted.length; i++) {
    const a = baseSorted[i];
    const b = liveSorted[i];

    if (
      a.rowIndex !== b.rowIndex ||
      normalizeText(a.name) !== normalizeText(b.name) ||
      normalizeText(a.unit) !== normalizeText(b.unit) ||
      !numbersEqual(a.maxLimit, b.maxLimit) ||
      !numbersEqual(a.minLimit, b.minLimit) ||
      !numbersEqual(a.currentStock, b.currentStock) ||
      (a.restockPriority ?? 'normal') !== (b.restockPriority ?? 'normal') ||
      (a.substituteGroupId ?? null) !== (b.substituteGroupId ?? null)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Compares the downloaded local baseline snapshot against the live Google Sheet snapshot.
 * Checks categories, editable item fields, and substitute groups.
 */
export function haveSheetSnapshotsChanged(
  baseline: SheetSnapshotData | null,
  live: Pick<SheetSnapshotData, 'categories' | 'itemsByCategory' | 'substituteGroups'>
): ConflictCheckResult {
  if (!baseline) {
    return { changed: true, reason: 'No local baseline snapshot loaded.' };
  }

  const baseCatNames = baseline.categories.map(c => normalizeText(c.category));
  const liveCatNames = live.categories.map(c => normalizeText(c.category));

  if (baseCatNames.length !== liveCatNames.length) {
    return { changed: true, reason: 'Category list changed on Google Sheet.' };
  }

  for (let i = 0; i < baseCatNames.length; i++) {
    if (baseCatNames[i] !== liveCatNames[i]) {
      return { changed: true, reason: `Category "${baseCatNames[i]}" changed on Google Sheet.` };
    }
  }

  for (const catName of liveCatNames) {
    const baseItems = baseline.itemsByCategory[catName] || [];
    const liveItems = live.itemsByCategory[catName] || [];
    if (haveCategoryItemsChanged(baseItems, liveItems)) {
      return {
        changed: true,
        reason: `Items in "${catName}" were modified on Google Sheet.`,
      };
    }
  }

  const baseGroups = baseline.substituteGroups ?? [];
  const liveGroups = new Map(live.substituteGroups?.map(group => [group.id, group.name]));
  if (baseGroups.length !== liveGroups.size || baseGroups.some(group => liveGroups.get(group.id) !== group.name)) {
    return { changed: true, reason: 'Substitute groups changed on Google Sheet.' };
  }

  return { changed: false };
}

/**
 * Recomputes KPIs, Category Summaries, and Low Stock list deterministically
 * from itemsByCategory and the category metadata list.
 */
export function recomputeDerivedSummaries(
  existingCategories: CategorySummary[],
  itemsByCategory: Record<string, InventoryItem[]>
): {
  kpis: DashboardKPIs;
  categories: CategorySummary[];
  lowStock: LowStockItem[];
} {
  let totalItems = 0;
  let optimal = 0;
  let belowMin = 0;
  let aboveMax = 0;
  const lowStock: LowStockItem[] = [];

  const categories: CategorySummary[] = existingCategories.map(catSummary => {
    const items = itemsByCategory[catSummary.category] || [];
    let catTotal = 0;
    let catOk = 0;
    let catBelow = 0;
    let catAbove = 0;
    let pctSum = 0;

    for (const item of items) {
      const status = calculateStockStatus(
        item.currentStock,
        item.minLimit,
        item.maxLimit,
        item.name
      );
      if (status === 'Empty') continue;

      catTotal++;
      totalItems++;
      pctSum += calculatePercentOfMax(item.currentStock, item.maxLimit);

      if (status === 'OK') {
        catOk++;
        optimal++;
      } else if (status === 'Below Min') {
        catBelow++;
        belowMin++;
        lowStock.push(toLowStockItem(item));
      } else if (status === 'Above Max') {
        catAbove++;
        aboveMax++;
      }
    }

    return {
      ...catSummary,
      totalItems: catTotal,
      okCount: catOk,
      belowMinCount: catBelow,
      aboveMaxCount: catAbove,
      percentHealthy: catTotal > 0 ? Math.round((catOk / catTotal) * 1000) / 1000 : 1,
      avgPercentOfMax: catTotal > 0 ? Math.round((pctSum / catTotal) * 1000) / 1000 : 0,
      categoryHealth: calculateCategoryHealth(catTotal, catBelow, catAbove),
    };
  });

  return {
    kpis: { totalItems, optimal, belowMin, aboveMax },
    categories,
    lowStock,
  };
}
