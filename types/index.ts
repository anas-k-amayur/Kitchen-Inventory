export type StockStatus = 'OK' | 'Below Min' | 'Above Max' | 'Empty';

export type RestockPriority = 'emergency' | 'normal' | 'notRequired';

export interface SubstituteGroup {
  id: string;
  name: string;
}

export type CategoryHealth = 'All Optimal' | 'Restock Needed' | 'Overstocked' | string;

export interface InventoryItem {
  id: string; // e.g., 'Spices_7'
  category: string;
  rowIndex: number; // 7 to 18
  name: string; // Col A
  unit: string; // Col B
  maxLimit: number; // Col C
  minLimit: number; // Col D
  currentStock: number; // Col E
  stockStatus: StockStatus; // Col F
  restockQty: number; // Col G: Restock (+) or Excess (-)
  percentOfMax: number; // Col H: 0.0 - 1.0+
  lowIdx?: number | null; // Col I
  restockPriority?: RestockPriority;
  substituteGroupId?: string | null;
}

export interface StockPurchase {
  id: string;
  category: string;
  rowIndex: number; // 0 for a purchase archived after its item was deleted
  name: string;
  unit: string;
  purchasedAt: string;
  quantity: number;
  price: number;
  place: string;
}

export interface CategorySummary {
  category: string;
  rowIndex: number; // 10 to 19
  totalItems: number;
  okCount: number;
  belowMinCount: number;
  aboveMaxCount: number;
  percentHealthy: number;
  avgPercentOfMax: number;
  categoryHealth: CategoryHealth;
}

export interface DashboardKPIs {
  totalItems: number;
  optimal: number;
  belowMin: number;
  aboveMax: number;
}

export interface LowStockItem {
  category: string;
  name: string;
  unit: string;
  currentStock: number;
  minLimit: number;
  maxLimit: number;
  qtyToRestock: number;
  status: string;
  sheetRowIndex?: number;
}

export type RestockEntry =
  | { type: 'item'; priority: Exclude<RestockPriority, 'notRequired'>; item: LowStockItem }
  | {
      type: 'group'; priority: Exclude<RestockPriority, 'notRequired'>;
      group: SubstituteGroup; alternatives: LowStockItem[];
    };

export interface ConnectedSheet {
  id: string;
  title: string;
  url: string;
  label: string; // e.g. "Home Kitchen", "Vacation Home"
  lastSynced: string;
  isEditor: boolean;
  scriptUrl?: string; // Apps Script deployment endpoint without its private token
  secureSync?: boolean; // Owner-managed private connection
}

export interface UserSettings {
  lowStockAlerts: boolean;
  overstockAlerts: boolean;
  dailyDigest: boolean;
  dailyDigestTime: string; // "09:00"
  activeSheetId: string | null;
  sheets: ConnectedSheet[];
  isDemoMode: boolean;
  customGoogleClientId?: string; // User-provided Google Cloud OAuth Client ID
  defaultScriptUrl?: string; // Default Google Apps Script URL
}

export interface UserAccount {
  email: string;
  name: string;
  photoUrl?: string;
  accessToken: string | null;
  refreshToken?: string | null;
  expiresAt?: number;
}

export interface SheetVerificationResult {
  valid: boolean;
  title?: string;
  isEditor?: boolean;
  hasDashboardTab?: boolean;
  hasCategoryTemplateTab?: boolean;
  errorMessage?: string;
}

export interface CategoryCapacity {
  category: string;
  totalRows: number;
  occupiedRows: number;
  availableRows: number;
  isFull: boolean;
  nextRowIndex?: number; // 7..18
}
