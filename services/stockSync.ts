import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';

import type { InventoryItem, StockPurchase } from '../types';
import type { SheetSnapshotData } from '../utils/syncConflict';

type ItemRestockFields = Pick<InventoryItem, 'restockPriority' | 'substituteGroupId'>;

export type StockOperation =
  | { type: 'stock'; category: string; rowIndex: number; newStock: number }
  | (ItemRestockFields & { type: 'setRestockSettings'; category: string; rowIndex: number })
  | (ItemRestockFields & {
      type: 'item'; category: string; rowIndex: number; name: string; unit: string;
      maxLimit: number; minLimit: number; currentStock: number;
    })
  | (ItemRestockFields & {
      type: 'moveItem'; category: string; rowIndex: number; destinationCategory: string; destinationRowIndex: number;
      name: string; unit: string; maxLimit: number; minLimit: number; currentStock: number;
    })
  | { type: 'delete'; category: string; rowIndex: number }
  | { type: 'category'; categoryName: string; dashboardRow: number }
  | { type: 'saveGroup'; id: string; name: string; create?: boolean }
  | { type: 'deleteGroup'; id: string }
  | { type: 'purchase'; purchase: StockPurchase }
  | {
      type: 'editPurchase'; id: string; purchasedAt: string; quantity: number;
      price: number; place: string; unit?: string;
    }
  | { type: 'deletePurchase'; id: string };

export type StockRemoteSnapshot = Omit<SheetSnapshotData, 'sheetId' | 'downloadedAt'> & {
  revision: string;
};

interface StockPendingEdit {
  requestId: string;
  operations: readonly StockOperation[];
}

export interface StockCommitRequest extends StockPendingEdit {
  revision: string;
}

interface StockSyncTransport {
  read(): Promise<StockRemoteSnapshot>;
  commit(request: StockCommitRequest): Promise<{ revision: string }>;
}

type StockSyncStorage = Pick<typeof AsyncStorage, 'getItem' | 'setItem'>;

interface StockSyncOptions {
  storage?: StockSyncStorage;
  requestId?: () => string;
  now?: () => number;
}

export interface StockSyncFailure {
  code: string;
  message: string;
}

export interface StockSyncState {
  snapshot: SheetSnapshotData;
  revision: string;
  pending: readonly StockPendingEdit[];
  conflict: boolean;
  error: StockSyncFailure | null;
  retryAt: number | null;
  retryCount: number;
}

export interface StockSyncRecovery extends StockSyncState {
  archivedAt: number;
}

interface StockEditPlan {
  snapshot: SheetSnapshotData;
  operations: readonly StockOperation[];
}

interface StoredStockSync {
  state: StockSyncState;
  recovery?: StockSyncRecovery;
}

const storageTasks = new Map<string, Promise<void>>();
const networkTasks = new Map<string, Promise<void>>();
const manualRetryCodes = new Set([
  'unauthorized', 'forbidden', 'invalid_request', 'invalid_operation', 'request_too_large', 'upgrade_required',
]);

function serialize<T>(tasks: Map<string, Promise<void>>, key: string, operation: () => Promise<T>): Promise<T> {
  const result = (tasks.get(key) ?? Promise.resolve()).then(operation);
  const settled = result.then(() => {}, () => {});
  tasks.set(key, settled);
  void settled.then(() => {
    if (tasks.get(key) === settled) {
      tasks.delete(key);
    }
  });
  return result;
}

function syncFailure(error: unknown): StockSyncFailure {
  const detail = error as { code?: unknown; message?: unknown } | null;
  return {
    code: typeof detail?.code === 'string' ? detail.code : 'unavailable',
    message: typeof detail?.message === 'string' ? detail.message : 'Could not sync with Google Sheets.',
  };
}

export class StockSync {
  private readonly key: string;
  private readonly storage: StockSyncStorage;
  private readonly requestId: () => string;
  private readonly now: () => number;

  constructor(
    private readonly sheetId: string,
    private readonly transport: StockSyncTransport,
    options: StockSyncOptions = {},
  ) {
    this.key = `stock-sync:v1:${sheetId}`;
    this.storage = options.storage ?? AsyncStorage;
    this.requestId = options.requestId ?? randomUUID;
    this.now = options.now ?? Date.now;
  }

  getState(): Promise<StockSyncState | null> {
    return this.withStorage(async () => (await this.load())?.state ?? null);
  }

  refresh(): Promise<StockSyncState> {
    return this.withNetwork(async () => {
      const current = await this.getState();
      if (current?.pending.length) {
        return current;
      }

      const remote = await this.transport.read();
      return this.withStorage(async () => {
        const stored = await this.load();
        if (stored?.state.pending.length) {
          return stored.state;
        }
        const state = this.remoteState(remote);
        await this.save({ ...stored, state });
        return state;
      });
    });
  }

  enqueueEdit(plan: (base: SheetSnapshotData) => StockEditPlan): Promise<StockSyncState> {
    return this.withStorage(async () => {
      const stored = await this.load();
      if (!stored) {
        throw new Error('Refresh this inventory before saving changes.');
      }
      const { snapshot, operations } = plan(stored.state.snapshot);
      if (snapshot.sheetId !== this.sheetId) {
        throw new Error('Refresh this inventory before saving changes.');
      }
      if (!operations.length) {
        return stored.state;
      }
      const requestId = this.requestId();
      const state: StockSyncState = {
        ...stored.state,
        snapshot,
        pending: [...stored.state.pending, { requestId, operations }],
      };
      await this.save({ ...stored, state });
      return state;
    });
  }

  flush(): Promise<StockSyncState | null> {
    return this.withNetwork(async () => {
      let state = await this.getState();
      while (state?.pending.length && !state.conflict) {
        const request = { ...state.pending[0], revision: state.revision };
        let reply: { revision: string };
        try {
          reply = await this.transport.commit(request);
          if (typeof reply.revision !== 'string' || !reply.revision || reply.revision === request.revision) {
            throw new Error('Google Sheets returned an invalid save receipt.');
          }
        } catch (error) {
          const failure = syncFailure(error);
          return this.updateState(current => {
            const conflict = failure.code === 'conflict';
            const retryCount = current.retryCount + 1;
            return {
              ...current,
              conflict,
              error: failure,
              retryAt: conflict || manualRetryCodes.has(failure.code)
                ? null
                : this.now() + Math.min(3000 * 2 ** (retryCount - 1), 60000),
              retryCount,
            };
          });
        }

        state = await this.updateState(current => {
          const pending = current.pending.slice(1);
          return {
            ...current,
            snapshot: pending.length ? current.snapshot : { ...current.snapshot, downloadedAt: this.now() },
            revision: reply.revision,
            pending,
            error: null,
            retryAt: null,
            retryCount: 0,
          };
        });
      }
      return state;
    });
  }

  useRemote(): Promise<StockSyncState> {
    return this.withNetwork(async () => {
      const current = await this.getState();
      const terminalFailure = current?.pending.length && current.error && current.retryAt === null;
      if (current && !current.conflict && !terminalFailure) {
        return current;
      }

      const remote = await this.transport.read();
      return this.withStorage(async () => {
        const stored = await this.load();
        const state = this.remoteState(remote);
        const recovery = stored ? { ...stored.state, archivedAt: this.now() } : undefined;
        // Archive the local changes in the same durable write that installs the remote snapshot.
        await this.save({ state, recovery });
        return state;
      });
    });
  }

  getRecovery(): Promise<StockSyncRecovery | null> {
    return this.withStorage(async () => (await this.load())?.recovery ?? null);
  }

  private remoteState(remote: StockRemoteSnapshot): StockSyncState {
    const { revision, ...inventory } = remote;
    return {
      snapshot: { ...inventory, sheetId: this.sheetId, downloadedAt: this.now() },
      revision,
      pending: [],
      conflict: false,
      error: null,
      retryAt: null,
      retryCount: 0,
    };
  }

  private updateState(update: (state: StockSyncState) => StockSyncState): Promise<StockSyncState> {
    return this.withStorage(async () => {
      const stored = await this.load();
      if (!stored) {
        throw new Error('The saved inventory could not be loaded.');
      }
      const state = update(stored.state);
      await this.save({ ...stored, state });
      return state;
    });
  }

  private async load(): Promise<StoredStockSync | null> {
    const data = await this.storage.getItem(this.key);
    return data ? JSON.parse(data) as StoredStockSync : null;
  }

  private async save(data: StoredStockSync): Promise<void> {
    await this.storage.setItem(this.key, JSON.stringify(data));
  }

  private withStorage<T>(operation: () => Promise<T>): Promise<T> {
    return serialize(storageTasks, this.key, operation);
  }

  private withNetwork<T>(operation: () => Promise<T>): Promise<T> {
    return serialize(networkTasks, this.key, operation);
  }
}
