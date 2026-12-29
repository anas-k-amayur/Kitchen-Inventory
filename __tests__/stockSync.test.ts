import { StockSync } from '../services/stockSync';
import type { StockCommitRequest, StockOperation, StockRemoteSnapshot } from '../services/stockSync';
import type { StockPurchase } from '../types';
import { applyStockOperations } from '../utils/stockMutations';
import type { SheetSnapshotData } from '../utils/syncConflict';

jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));

const inventory = {
  kpis: { totalItems: 0, optimal: 0, belowMin: 0, aboveMax: 0 },
  categories: [],
  lowStock: [],
  itemsByCategory: {},
};

const stockEdit: StockOperation = { type: 'stock', category: 'Flour', rowIndex: 7, newStock: 4 };
const laterEdit: StockOperation = { ...stockEdit, newStock: 3 };
const purchase: StockPurchase = {
  id: 'purchase-1', category: 'Flour', rowIndex: 7, name: 'Wheat flour', unit: 'bag',
  purchasedAt: '2026-12-02T00:00:00.000Z', quantity: 2, price: 175.5, place: 'Market',
};
const purchaseEdit: StockOperation = { type: 'purchase', purchase };
const purchaseCorrection = {
  purchasedAt: '2026-12-03T00:00:00.000Z', quantity: 1.25, price: 165.75, place: 'Bakery',
};
const editPurchase: StockOperation = { type: 'editPurchase', id: purchase.id, ...purchaseCorrection };

const purchaseInventory = {
  ...inventory,
  itemsByCategory: {
    Flour: [{
      id: 'Flour_7', category: 'Flour', rowIndex: 7, name: 'Wheat flour', unit: 'kg',
      maxLimit: 5, minLimit: 1, currentStock: 2, stockStatus: 'OK' as const,
      restockQty: 0, percentOfMax: 0.4,
    }],
  },
};

function snapshot(sheetId = 'kitchen'): SheetSnapshotData {
  return { ...inventory, sheetId, downloadedAt: 123, kpis: { ...inventory.kpis, totalItems: 1 } };
}

function setup() {
  const data = new Map<string, string>();
  let nextId = 0;
  const storage = {
    getItem: jest.fn(async (key: string) => data.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { data.set(key, value); }),
  };
  const transport = {
    read: jest.fn(async (): Promise<StockRemoteSnapshot> => ({ ...inventory, revision: '1' })),
    commit: jest.fn(async (_request: StockCommitRequest) => ({ revision: '2' })),
  };
  const open = (id = 'kitchen') => new StockSync(id, transport, {
    storage, requestId: () => `request-${++nextId}`, now: () => 1000,
  });
  return { open, storage, transport };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(unblock => { resolve = unblock; });
  return { promise, resolve };
}

test('persists the local snapshot and retries an uncertain write with the same request and revision after restart', async () => {
  const { open, transport } = setup();
  const sync = open();
  await sync.refresh();
  await sync.enqueueEdit(() => ({ operations: [stockEdit], snapshot: snapshot() }));
  transport.commit.mockRejectedValueOnce(new Error('Response lost after commit'));

  const failed = await sync.flush();
  expect(failed?.retryAt).toBe(4000);
  expect(failed?.snapshot).toEqual(snapshot());
  expect(failed?.pending).toHaveLength(1);

  const reopened = open();
  expect(await reopened.getState()).toEqual(failed);
  expect(await reopened.flush()).toMatchObject({ revision: '2', pending: [], retryAt: null });
  expect(transport.commit.mock.calls).toEqual([
    [{ requestId: 'request-1', revision: '1', operations: [stockEdit] }],
    [{ requestId: 'request-1', revision: '1', operations: [stockEdit] }],
  ]);
  expect(await open('second kitchen').getState()).toBeNull();
});

test('keeps edits saved during an in-flight write and uploads them in order', async () => {
  const { open, transport } = setup();
  const sync = open();
  const started = deferred<void>();
  const response = deferred<{ revision: string }>();
  transport.commit.mockImplementationOnce(async () => {
    started.resolve();
    return response.promise;
  }).mockResolvedValueOnce({ revision: '3' });
  await sync.refresh();
  await sync.enqueueEdit(() => ({ operations: [stockEdit], snapshot: snapshot() }));

  const flush = sync.flush();
  await started.promise;
  const secondSnapshot = { ...snapshot(), downloadedAt: 124 };
  const plan = jest.fn((base: SheetSnapshotData) => ({
    operations: [laterEdit], snapshot: { ...base, downloadedAt: secondSnapshot.downloadedAt },
  }));
  expect(await sync.enqueueEdit(plan)).toMatchObject({ snapshot: secondSnapshot });
  expect(plan).toHaveBeenCalledWith(snapshot());
  expect((await sync.getState())?.pending).toHaveLength(2);
  response.resolve({ revision: '2' });

  expect(await flush).toMatchObject({ snapshot: { ...secondSnapshot, downloadedAt: 1000 }, revision: '3', pending: [] });
  expect(transport.commit.mock.calls[1][0]).toEqual({
    requestId: 'request-2', revision: '2', operations: [laterEdit],
  });
});

test('keeps a stale write available until explicitly adopting and archiving the remote inventory', async () => {
  const { open, transport } = setup();
  const sync = open();
  await sync.refresh();
  await sync.enqueueEdit(() => ({ operations: [stockEdit], snapshot: snapshot() }));
  transport.commit.mockRejectedValueOnce(Object.assign(new Error('The sheet changed.'), { code: 'conflict' }));

  const blocked = await sync.flush();
  expect(blocked).toMatchObject({ conflict: true, retryAt: null, snapshot: snapshot() });
  expect(await sync.flush()).toEqual(blocked);
  expect(await sync.refresh()).toEqual(blocked);
  expect(transport.commit).toHaveBeenCalledTimes(1);
  expect(transport.read).toHaveBeenCalledTimes(1);
  transport.read.mockRejectedValueOnce(new Error('Offline'));
  await expect(sync.useRemote()).rejects.toThrow('Offline');
  expect(await sync.getState()).toEqual(blocked);

  transport.read.mockResolvedValueOnce({ ...inventory, revision: '3' });
  expect(await sync.useRemote()).toMatchObject({ revision: '3', pending: [], conflict: false });
  expect(await open().getRecovery()).toEqual({ ...blocked, archivedAt: 1000 });
});

test('refresh does not replace edits saved while the spreadsheet was being read', async () => {
  const { open, transport } = setup();
  const sync = open();
  await sync.refresh();
  const started = deferred<void>();
  const response = deferred<StockRemoteSnapshot>();
  transport.read.mockImplementationOnce(async () => {
    started.resolve();
    return response.promise;
  });

  const refresh = sync.refresh();
  await started.promise;
  const edited = await sync.enqueueEdit(() => ({ operations: [stockEdit], snapshot: snapshot() }));
  response.resolve({ ...inventory, revision: '2' });

  expect(await refresh).toEqual(edited);
  expect(await sync.getState()).toEqual(edited);
});

test('allows recovery after the server rejects an invalid queued operation', async () => {
  const { open, transport } = setup();
  const sync = open();
  await sync.refresh();
  await sync.enqueueEdit(() => ({ operations: [stockEdit], snapshot: snapshot() }));
  transport.commit.mockRejectedValueOnce(Object.assign(new Error('Category missing'), { code: 'invalid_operation' }));

  const blocked = await sync.flush();
  expect(blocked).toMatchObject({ conflict: false, retryAt: null, error: { code: 'invalid_operation' } });
  expect(await sync.useRemote()).toMatchObject({ pending: [] });
  expect(await sync.getRecovery()).toEqual({ ...blocked, archivedAt: 1000 });
});

test('queues a purchase with an independent buying unit and preserves later stock edits until the bridge is upgraded', async () => {
  const { open, transport } = setup();
  const sync = open();
  transport.read.mockResolvedValueOnce({ ...purchaseInventory, revision: '1' });
  const original = await sync.refresh();
  const enqueue = (operation: StockOperation) => sync.enqueueEdit(base => ({
    operations: [operation], snapshot: applyStockOperations(base, [operation]),
  }));

  const edited = await enqueue(purchaseEdit);
  expect(original.snapshot.purchases).toBeUndefined();
  expect(edited.snapshot.purchases).toEqual([purchase]);
  expect(edited.snapshot.itemsByCategory.Flour[0]).toMatchObject({ currentStock: 2, unit: 'kg' });
  await enqueue(stockEdit);
  transport.commit.mockRejectedValueOnce(Object.assign(new Error('Update the bridge'), { code: 'upgrade_required' }));
  const blocked = await sync.flush();
  expect(blocked).toMatchObject({ retryAt: null, error: { code: 'upgrade_required' } });
  expect(blocked?.pending).toHaveLength(2);
  expect(transport.commit).toHaveBeenCalledTimes(1);

  const reopened = open();
  expect(await reopened.getState()).toEqual(blocked);
  transport.commit.mockResolvedValueOnce({ revision: '2' }).mockResolvedValueOnce({ revision: '3' });
  expect(await reopened.flush()).toMatchObject({ revision: '3', pending: [], snapshot: { purchases: [purchase] } });
  expect(transport.commit.mock.calls[1]).toEqual(transport.commit.mock.calls[0]);
  expect(transport.commit.mock.calls[2][0]).toMatchObject({ revision: '2', operations: [stockEdit] });
});

test('archives purchases only for the item deleted and does not attach them to a new item in the same row', () => {
  const otherPurchase = { ...purchase, id: 'purchase-2', rowIndex: 8 };
  const base = { ...snapshot(), ...purchaseInventory, purchases: [purchase, otherPurchase] };
  const next = applyStockOperations(base, [
    { type: 'delete', category: 'Flour', rowIndex: 7 },
    { type: 'item', category: 'Flour', rowIndex: 7, name: 'New flour', unit: 'kg', minLimit: 1, maxLimit: 5, currentStock: 4 },
  ]);

  expect(base.purchases).toEqual([purchase, otherPurchase]);
  expect(next.purchases).toEqual([{ ...purchase, rowIndex: 0 }, otherPurchase]);
  expect(next.itemsByCategory.Flour[0]).toMatchObject({ rowIndex: 7, name: 'New flour' });
});

test('queues a purchase correction with its immutable identity and retries with the same request after restart', async () => {
  const { open, transport } = setup();
  const otherPurchase = { ...purchase, id: 'purchase-2' };
  const corrected = { ...purchase, ...purchaseCorrection };
  transport.read.mockResolvedValueOnce({ ...purchaseInventory, revision: '1', purchases: [purchase, otherPurchase] });

  const sync = open();
  const original = await sync.refresh();
  const edited = await sync.enqueueEdit(base => ({
    operations: [editPurchase], snapshot: applyStockOperations(base, [editPurchase]),
  }));
  expect(original.snapshot.purchases).toEqual([purchase, otherPurchase]);
  expect(edited.snapshot.purchases).toEqual([corrected, otherPurchase]);
  expect(edited.snapshot.itemsByCategory.Flour[0].currentStock).toBe(2);

  transport.commit.mockRejectedValueOnce(new Error('Offline'));
  const pending = await sync.flush();
  const reopened = open();
  expect(await reopened.getState()).toEqual(pending);
  expect(await reopened.flush()).toMatchObject({ revision: '2', pending: [], snapshot: { purchases: [corrected, otherPurchase] } });
  expect(transport.commit.mock.calls[1]).toEqual(transport.commit.mock.calls[0]);
});

test('rejects edits to an archived or missing purchase', () => {
  const base = { ...snapshot(), ...purchaseInventory, purchases: [{ ...purchase, rowIndex: 0 }] };
  expect(() => applyStockOperations(base, [editPurchase])).toThrow('This purchase is no longer available to edit.');
  expect(() => applyStockOperations({ ...base, purchases: undefined }, [editPurchase])).toThrow(
    'This purchase is no longer available to edit.'
  );
  expect(() => applyStockOperations(base, [{ type: 'deletePurchase', id: purchase.id }])).toThrow(
    'This purchase is no longer available to delete.'
  );
});

test('syncs a buying-unit change and purchase deletion without changing inventory', async () => {
  const { open, transport } = setup();
  const deletedPurchase = { ...purchase, id: 'purchase-2' };
  const updatedPurchase = { ...purchase, ...purchaseCorrection, unit: 'box' };
  transport.read.mockResolvedValueOnce({ ...purchaseInventory, revision: '1', purchases: [purchase, deletedPurchase] });

  const operations: StockOperation[] = [
    { ...editPurchase, unit: 'box' },
    { type: 'deletePurchase', id: deletedPurchase.id },
  ];
  const sync = open();
  const before = await sync.refresh();
  const after = await sync.enqueueEdit(base => ({
    operations, snapshot: applyStockOperations(base, operations),
  }));
  expect(before.snapshot.purchases).toEqual([purchase, deletedPurchase]);
  expect(after.snapshot.purchases).toEqual([updatedPurchase]);
  expect(after.snapshot.itemsByCategory).toEqual(before.snapshot.itemsByCategory);
  expect(await open().flush()).toMatchObject({ revision: '2', pending: [], snapshot: { purchases: [updatedPurchase] } });
  expect(transport.commit).toHaveBeenCalledWith({ revision: '1', requestId: 'request-1', operations });
});

const moveItem: StockOperation = {
  type: 'moveItem', category: 'Flour', rowIndex: 7, destinationCategory: 'Pantry', destinationRowIndex: 8,
  name: 'Whole-wheat flour', unit: 'g', maxLimit: 3000, minLimit: 1000, currentStock: 500,
};
const pantryItem = { ...purchaseInventory.itemsByCategory.Flour[0], id: 'Pantry_9', category: 'Pantry', rowIndex: 9 };
const categoryStats = {
  totalItems: 1, okCount: 1, belowMinCount: 0, aboveMaxCount: 0,
  percentHealthy: 1, avgPercentOfMax: 0.4, categoryHealth: 'All Optimal',
};
const moveInventory = {
  ...purchaseInventory,
  categories: [
    { ...categoryStats, category: 'Flour', rowIndex: 10 },
    { ...categoryStats, category: 'Pantry', rowIndex: 11 },
  ],
  itemsByCategory: { ...purchaseInventory.itemsByCategory, Pantry: [pantryItem] },
};

test('moves stock and linked purchase history offline and retries the same operation after the bridge is upgraded', async () => {
  const { open, transport } = setup();
  const archived = { ...purchase, id: 'archived', rowIndex: 0 };
  const unrelated = { ...purchase, id: 'pantry-purchase', category: 'Pantry', rowIndex: 9 };
  const originalPurchases = [purchase, archived, unrelated];
  const movedPurchases = [{ ...purchase, category: 'Pantry', rowIndex: 8 }, archived, unrelated];
  transport.read.mockResolvedValueOnce({ ...moveInventory, revision: '1', purchases: originalPurchases });

  const sync = open();
  const before = await sync.refresh();
  const edited = await sync.enqueueEdit(base => ({
    operations: [moveItem], snapshot: applyStockOperations(base, [moveItem]),
  }));
  expect(before.snapshot.purchases).toEqual(originalPurchases);
  expect(before.snapshot.itemsByCategory).toEqual(moveInventory.itemsByCategory);
  expect(edited.snapshot.purchases).toEqual(movedPurchases);
  expect(edited.snapshot.itemsByCategory).toEqual({
    Flour: [],
    Pantry: [expect.objectContaining({
      id: 'Pantry_8', category: 'Pantry', rowIndex: 8, name: 'Whole-wheat flour', unit: 'g',
      maxLimit: 3000, minLimit: 1000, currentStock: 500, stockStatus: 'Below Min',
    }), pantryItem],
  });
  expect(edited.snapshot.lowStock).toEqual([expect.objectContaining({ category: 'Pantry', sheetRowIndex: 8 })]);

  transport.commit.mockRejectedValueOnce(Object.assign(new Error('Update the bridge'), { code: 'upgrade_required' }));
  const blocked = await sync.flush();
  expect(blocked).toMatchObject({ retryAt: null, pending: [{ operations: [moveItem] }] });
  const reopened = open();
  expect(await reopened.getState()).toEqual(blocked);
  expect(await reopened.flush()).toMatchObject({ revision: '2', pending: [], snapshot: { purchases: movedPurchases } });
  expect(transport.commit.mock.calls[1]).toEqual(transport.commit.mock.calls[0]);
});

test('moves an item and its purchase history into the last available slot of a 100-item category', () => {
  const pantry = Array.from({ length: 99 }, (_, i) => ({
    ...pantryItem, id: `Pantry_${7 + i}`, rowIndex: 7 + i, name: `Pantry item ${i + 1}`,
  }));
  const base = {
    ...snapshot(), ...moveInventory, purchases: [purchase],
    itemsByCategory: { ...moveInventory.itemsByCategory, Pantry: pantry },
  };
  const moved = applyStockOperations(base, [{ ...moveItem, destinationRowIndex: 106 }]);
  expect(moved.itemsByCategory.Flour).toHaveLength(0);
  expect(moved.itemsByCategory.Pantry).toHaveLength(100);
  expect(moved.itemsByCategory.Pantry[99]).toMatchObject({ id: 'Pantry_106', rowIndex: 106 });
  expect(moved.purchases).toEqual([{ ...purchase, category: 'Pantry', rowIndex: 106 }]);
  expect(moved.categories[1].totalItems).toBe(100);
});

test.each([
  [{ rowIndex: 8 }, 'This item has changed'],
  [{ destinationCategory: 'Flour' }, 'Choose a different inventory category'],
  [{ destinationCategory: 'Missing' }, 'Choose a different inventory category'],
  [{ destinationRowIndex: 9 }, 'The destination slot is unavailable'],
  [{ destinationRowIndex: 107 }, 'The destination slot is unavailable'],
] as const)('refuses an unavailable source or destination when moving %o', (override, message) => {
  const base = { ...snapshot(), ...moveInventory };
  expect(() => applyStockOperations(base, [{ ...moveItem, ...override }])).toThrow(message);
  expect(base.itemsByCategory).toEqual(moveInventory.itemsByCategory);
});

const groupId = 'cf22f3b5-2217-4661-9615-cbf3e741f8fc';
const createGroup = { type: 'saveGroup', id: groupId, name: 'Flour choices', create: true } as const;
const renameGroup = { type: 'saveGroup', id: groupId, name: 'Baking flour' } as const;
const groupItem = {
  type: 'item', category: 'Flour', rowIndex: 7, name: 'Wheat flour', unit: 'kg',
  maxLimit: 5, minLimit: 1, currentStock: 2, restockPriority: 'emergency', substituteGroupId: groupId,
} as const;

test('persists offline group creation and membership once through a lost response and restart, then syncs a rename', async () => {
  const { open, transport } = setup();
  transport.read.mockResolvedValueOnce({ ...moveInventory, revision: '1', restockPlanningSupported: true });
  transport.commit.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({ revision: '2' })
    .mockResolvedValueOnce({ revision: '3' });
  const sync = open();
  await sync.refresh();
  const operations = [createGroup, groupItem];
  await sync.enqueueEdit(base => ({ operations, snapshot: applyStockOperations(base, operations) }));
  await sync.flush();

  const reopened = open();
  expect(await reopened.getState()).toMatchObject({
    pending: [{ operations }],
    snapshot: {
      substituteGroups: [{ id: groupId, name: 'Flour choices' }],
      itemsByCategory: { Flour: [{ restockPriority: 'emergency', substituteGroupId: groupId }] },
    },
  });
  await reopened.enqueueEdit(base => ({ operations: [renameGroup], snapshot: applyStockOperations(base, [renameGroup]) }));
  expect(await reopened.flush()).toMatchObject({
    revision: '3', pending: [], snapshot: { substituteGroups: [{ id: groupId, name: 'Baking flour' }] },
  });
  expect(transport.commit.mock.calls[0]).toEqual(transport.commit.mock.calls[1]);
  expect(transport.commit.mock.calls[2][0]).toMatchObject({ revision: '2', operations: [renameGroup] });
});

test('keeps group metadata through stock edits and item moves, then deletes the group without altering stock or purchase history', () => {
  const base = { ...snapshot(), ...moveInventory, purchases: [purchase] };
  const grouped = applyStockOperations(base, [createGroup, groupItem, stockEdit]);
  expect(grouped.itemsByCategory.Flour[0]).toMatchObject({ currentStock: 4, restockPriority: 'emergency', substituteGroupId: groupId });

  const moved = applyStockOperations(grouped, [moveItem]);
  expect(moved.itemsByCategory.Pantry[0]).toMatchObject({ restockPriority: 'emergency', substituteGroupId: groupId });
  const deleted = applyStockOperations(moved, [{ type: 'deleteGroup', id: groupId }]);
  expect(deleted.substituteGroups).toEqual([]);
  expect(deleted.itemsByCategory.Pantry[0]).toEqual({ ...moved.itemsByCategory.Pantry[0], substituteGroupId: null });
  expect(deleted.purchases).toEqual(moved.purchases);
  expect(base.itemsByCategory.Flour[0]).not.toHaveProperty('substituteGroupId');
});

test('updates only restock metadata when assigning a group from the group manager', () => {
  const original = { ...moveInventory.itemsByCategory.Flour[0], lowIdx: 7, percentOfMax: 0.403 };
  const base = { ...snapshot(), ...moveInventory, itemsByCategory: { ...moveInventory.itemsByCategory, Flour: [original] } };
  const state = applyStockOperations(base, [createGroup, {
    type: 'setRestockSettings', category: 'Flour', rowIndex: 7, restockPriority: 'emergency', substituteGroupId: groupId,
  }]);
  expect(state.itemsByCategory.Flour[0]).toEqual({ ...original, restockPriority: 'emergency', substituteGroupId: groupId });
  expect(state.itemsByCategory.Pantry).toEqual(moveInventory.itemsByCategory.Pantry);
});

test('clears or switches membership without changing priority and prevents duplicate groups or stale renames', () => {
  const secondId = '9a3bc803-c9a0-424b-8c19-d01da69c9b95';
  const base = { ...snapshot(), ...moveInventory };
  const grouped = applyStockOperations(base, [createGroup, groupItem, createGroup]);
  expect(grouped.substituteGroups).toEqual([{ id: groupId, name: 'Flour choices' }]);
  expect(() => applyStockOperations(grouped, [{ ...createGroup, id: secondId, name: 'flour choices' }])).toThrow('already exists');
  expect(() => applyStockOperations(base, [renameGroup])).toThrow('no longer exists');
  expect(() => applyStockOperations(base, [groupItem])).toThrow('no longer exists');

  const { restockPriority, ...membershipChange } = groupItem;
  const switched = applyStockOperations(grouped, [
    { ...createGroup, id: secondId, name: 'Other flour' },
    { ...membershipChange, substituteGroupId: secondId },
  ]);
  expect(switched.itemsByCategory.Flour[0]).toMatchObject({ substituteGroupId: secondId, restockPriority });

  const independent = applyStockOperations(switched, [{ ...membershipChange, substituteGroupId: null }]);
  expect(independent.itemsByCategory.Flour[0]).toMatchObject({ substituteGroupId: null, restockPriority });
});

test('queues the purchased item stock and actual purchase history together and retains the other alternative', async () => {
  const { open, transport } = setup();
  const header = { ...snapshot(), ...moveInventory };
  const prepared = applyStockOperations(header, [
    createGroup,
    { ...groupItem, minLimit: 3, currentStock: 0 },
    { ...pantryItem, type: 'item', substituteGroupId: groupId },
  ]);
  transport.read.mockResolvedValueOnce({ ...prepared, revision: '1' });
  const sync = open();
  await sync.refresh();

  const operations: StockOperation[] = [purchaseEdit, { ...stockEdit, newStock: 2 }];
  const state = await sync.enqueueEdit(base => ({ operations, snapshot: applyStockOperations(base, operations) }));
  expect(state.snapshot.itemsByCategory.Flour[0]).toMatchObject({ currentStock: 2, stockStatus: 'Below Min', substituteGroupId: groupId });
  expect(state.snapshot.itemsByCategory.Pantry).toEqual(prepared.itemsByCategory.Pantry);
  expect(state.snapshot.purchases).toEqual([purchase]);
  await sync.flush();
  expect(transport.commit).toHaveBeenCalledWith({ revision: '1', requestId: 'request-1', operations });
});
