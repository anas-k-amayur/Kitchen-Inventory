import { CategoryCapacity, InventoryItem, CategorySummary, DashboardKPIs, LowStockItem } from '../types';
import { isRestockPriority, isSubstituteGroupId } from './restockMetadata';
import { calculateCategoryHealth, calculatePercentOfMax, calculateRestockQty, calculateStockStatus } from './statusCalculator';

const ITEM_START_ROW = 7;
const ITEM_MAX_COUNT = 100;

export const SHEET_CONSTANTS = {
  ITEM_START_ROW,
  ITEM_END_ROW: ITEM_START_ROW + ITEM_MAX_COUNT - 1,
  ITEM_MAX_COUNT,
  SUMMARY_ROW: ITEM_START_ROW + ITEM_MAX_COUNT,
  LEGACY_ITEM_END_ROW: 18,
  CATEGORY_START_ROW: 10,
  CATEGORY_END_ROW: 19,
  KPI_ROW: 20,
  LOW_STOCK_START_ROW: 45,
  LOW_STOCK_END_ROW: 56,
};

/**
 * Parses category rows A:I and the optional restock fields supplied by the private sync endpoint.
 */
export function parseCategoryRows(
  categoryName: string,
  rawRows: (string | number | null | undefined)[][],
  includeRestockMetadata = false
): InventoryItem[] {
  const items: InventoryItem[] = [];

  for (let i = 0; i < Math.min(rawRows.length, ITEM_MAX_COUNT); i++) {
    const rowNumber = SHEET_CONSTANTS.ITEM_START_ROW + i;
    const row = rawRows[i] || [];

    const name = row[0] ? String(row[0]).trim() : '';
    if (!name) {
      continue; // skip blank row
    }

    const unit = row[1] ? String(row[1]).trim() : 'pcs';
    const maxLimit = row[2] !== undefined && row[2] !== '' ? Number(row[2]) : 0;
    const minLimit = row[3] !== undefined && row[3] !== '' ? Number(row[3]) : 0;
    const currentStock = row[4] !== undefined && row[4] !== '' ? Number(row[4]) : 0;

    // Col F: Stock Status (if provided from sheet or computed fallback)
    const statusCol = row[5] ? String(row[5]).trim() : '';
    const stockStatus = (statusCol === 'OK' || statusCol === 'Below Min' || statusCol === 'Above Max')
      ? statusCol
      : calculateStockStatus(currentStock, minLimit, maxLimit, name);

    // Col G: Restock (+) / Excess (-)
    const restockQty = row[6] != null && row[6] !== ''
      ? Number(row[6])
      : calculateRestockQty(currentStock, minLimit, maxLimit);

    // Col H: % of Max Stock
    const percentOfMax = row[7] != null && row[7] !== ''
      ? Number(row[7])
      : calculatePercentOfMax(currentStock, maxLimit);

    // Col I: LowIdx helper
    const lowIdx = row[8] != null && row[8] !== '' ? Number(row[8]) : null;
    const restockPriority = row[9];
    const substituteGroupId = row[10];

    items.push({
      id: `${categoryName}_${rowNumber}`,
      category: categoryName,
      rowIndex: rowNumber,
      name,
      unit,
      maxLimit,
      minLimit,
      currentStock,
      stockStatus,
      restockQty,
      percentOfMax,
      lowIdx,
      ...(includeRestockMetadata && isRestockPriority(restockPriority) ? { restockPriority } : {}),
      ...(includeRestockMetadata && isSubstituteGroupId(substituteGroupId) ? { substituteGroupId } : {}),
    });
  }

  return items;
}

/**
 * Calculates category capacity and finds the first empty item row.
 */
export function getCategoryCapacity(
  categoryName: string,
  items: InventoryItem[]
): CategoryCapacity {
  const occupiedRows = items.length;
  const availableRows = SHEET_CONSTANTS.ITEM_MAX_COUNT - occupiedRows;
  const isFull = occupiedRows >= SHEET_CONSTANTS.ITEM_MAX_COUNT;

  const usedRowIndices = new Set(items.map(it => it.rowIndex));
  let nextRowIndex: number | undefined;

  for (let r = SHEET_CONSTANTS.ITEM_START_ROW; r <= SHEET_CONSTANTS.ITEM_END_ROW; r++) {
    if (!usedRowIndices.has(r)) {
      nextRowIndex = r;
      break;
    }
  }

  return {
    category: categoryName,
    totalRows: SHEET_CONSTANTS.ITEM_MAX_COUNT,
    occupiedRows,
    availableRows,
    isFull,
    nextRowIndex,
  };
}

/**
 * Parses Dashboard!A10:H19 category summary table
 */
export function parseDashboardCategories(
  rawRows: (string | number | null | undefined)[][]
): CategorySummary[] {
  const summaries: CategorySummary[] = [];

  rawRows.forEach((row, idx) => {
    const rowNumber = SHEET_CONSTANTS.CATEGORY_START_ROW + idx;
    const catName = row[0] ? String(row[0]).trim() : '';

    if (!catName || catName.toLowerCase().startsWith('total')) {
      return;
    }

    const totalItems = Number(row[1]) || 0;
    const okCount = Number(row[2]) || 0;
    const belowMinCount = Number(row[3]) || 0;
    const aboveMaxCount = Number(row[4]) || 0;
    const percentHealthy = Number(row[5]) || 0;
    const avgPercentOfMax = Number(row[6]) || 0;
    const categoryHealth = row[7] ? String(row[7]).trim() : calculateCategoryHealth(totalItems, belowMinCount, aboveMaxCount);

    summaries.push({
      category: catName,
      rowIndex: rowNumber,
      totalItems,
      okCount,
      belowMinCount,
      aboveMaxCount,
      percentHealthy,
      avgPercentOfMax,
      categoryHealth,
    });
  });

  return summaries;
}

/**
 * Parses Dashboard!B20:E20 KPIs
 */
export function parseDashboardKPIs(
  rowValues: (string | number | null | undefined)[]
): DashboardKPIs {
  return {
    totalItems: Number(rowValues[0]) || 0,
    optimal: Number(rowValues[1]) || 0,
    belowMin: Number(rowValues[2]) || 0,
    aboveMax: Number(rowValues[3]) || 0,
  };
}

/**
 * Parses Dashboard!A45:H56 Low Stock Restock List
 */
export function parseLowStockList(
  rawRows: (string | number | null | undefined)[][]
): LowStockItem[] {
  const lowStockItems: LowStockItem[] = [];

  rawRows.forEach((row, idx) => {
    const category = row[0] ? String(row[0]).trim() : '';
    const name = row[1] ? String(row[1]).trim() : '';

    if (!name || !category) {
      return;
    }

    const unit = row[2] ? String(row[2]).trim() : 'pcs';
    const currentStock = Number(row[3]) || 0;
    const minLimit = Number(row[4]) || 0;
    const maxLimit = Number(row[5]) || 0;
    const qtyToRestock = Number(row[6]) || (maxLimit - currentStock);
    const status = row[7] ? String(row[7]).trim() : 'Below Min';

    lowStockItems.push({
      category,
      name,
      unit,
      currentStock,
      minLimit,
      maxLimit,
      qtyToRestock,
      status,
      sheetRowIndex: SHEET_CONSTANTS.LOW_STOCK_START_ROW + idx,
    });
  });

  return lowStockItems;
}

/**
 * Finds the next empty category slot in Dashboard!A10:A19
 */
export function findNextCategoryRow(existingCategories: CategorySummary[]): number | null {
  const usedRows = new Set(existingCategories.map(c => c.rowIndex));
  for (let r = SHEET_CONSTANTS.CATEGORY_START_ROW; r <= SHEET_CONSTANTS.CATEGORY_END_ROW; r++) {
    if (!usedRows.has(r)) {
      return r;
    }
  }
  return null;
}
