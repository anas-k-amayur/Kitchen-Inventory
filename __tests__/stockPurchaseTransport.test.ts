jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../services/stockConnection', () => ({
  isStockEndpoint: jest.fn(() => true),
  isStockSpreadsheetId: jest.fn(() => true),
  readStockCredential: jest.fn(async () => 'test-token'),
}));

import { GoogleSheetsService } from '../services/googleSheets';
import type { ConnectedSheet, StockPurchase } from '../types';

const sheet: ConnectedSheet = {
  id: 'example-spreadsheet', title: 'Kitchen stock', url: '', label: 'Kitchen', lastSynced: '',
  isEditor: true, secureSync: true, scriptUrl: 'https://script.google.com/macros/s/example/exec',
};
const revision = 'a'.repeat(64);
const inventory = {
  ok: true, revision, spreadsheetId: sheet.id, title: sheet.title,
  kpis: [], categories: [], lowStock: [], itemsByCategory: {},
};
const purchase: StockPurchase = {
  id: 'purchase-1', category: 'Spices', rowIndex: 0, name: 'Salt', unit: 'g',
  purchasedAt: '2026-12-02T00:00:00.000Z', quantity: 500, price: 25.75, place: 'Market',
};
const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
});

test('parses detached purchase history and reports the bridge capabilities', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => inventory })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...inventory, purchases: [purchase] }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...inventory, purchases: [], purchaseEditingSupported: true }) })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...inventory, purchases: [], purchaseEditingSupported: true, purchaseUnitAndDeleteSupported: true }),
    });
  const service = new GoogleSheetsService();

  const legacy = await service.readStockSnapshot(sheet);
  expect(legacy.purchaseHistorySupported).toBe(false);
  expect(legacy.purchaseEditingSupported).toBe(false);
  expect(legacy.purchaseUnitAndDeleteSupported).toBe(false);
  expect(legacy.purchases).toBeUndefined();
  await expect(service.readStockSnapshot(sheet)).resolves.toMatchObject({
    purchaseHistorySupported: true, purchaseEditingSupported: false, purchases: [purchase],
  });
  await expect(service.readStockSnapshot(sheet)).resolves.toMatchObject({
    purchaseHistorySupported: true, purchaseEditingSupported: true, purchaseUnitAndDeleteSupported: false, purchases: [],
  });
  await expect(service.readStockSnapshot(sheet)).resolves.toMatchObject({
    purchaseHistorySupported: true, purchaseEditingSupported: true, purchaseUnitAndDeleteSupported: true, purchases: [],
  });
});

test.each([
  'The stock operation is unknown.',
  'The update must target an inventory category and a row from 7 to 18.',
])('returns an actionable upgrade error for an older deployment response: %s', async message => {
  const response = { ok: false, code: 'invalid_request', message };
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => response });
  const service = new GoogleSheetsService();

  await expect(service.commitStockOperations(sheet, revision, 'request-1', [{ type: 'purchase', purchase }]))
    .rejects.toMatchObject({ code: 'upgrade_required', message: expect.stringContaining('update the kitchen Apps Script deployment') });
  const { id, purchasedAt, quantity, price, place } = purchase;
  await expect(service.commitStockOperations(sheet, revision, 'request-3', [
    { type: 'editPurchase', id, purchasedAt, quantity, price, place },
  ])).rejects.toMatchObject({ code: 'upgrade_required' });
  await expect(service.commitStockOperations(sheet, revision, 'request-4', [{ type: 'deletePurchase', id }]))
    .rejects.toMatchObject({ code: 'upgrade_required' });
  await expect(service.commitStockOperations(sheet, revision, 'request-2', [{ type: 'stock' }]))
    .rejects.toMatchObject({ code: 'invalid_request' });
});

test('requires an authenticated capability check before writing an edited buying unit', async () => {
  const oldSnapshot = { ...inventory, purchases: [purchase], purchaseEditingSupported: true };
  const currentSnapshot = { ...oldSnapshot, purchaseUnitAndDeleteSupported: true };
  const nextRevision = 'b'.repeat(64);
  const fetchSpy = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => oldSnapshot })
    .mockResolvedValueOnce({ ok: true, json: async () => currentSnapshot })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, revision: nextRevision }) });
  global.fetch = fetchSpy;
  const service = new GoogleSheetsService();
  const { id, purchasedAt, quantity, price, place } = purchase;
  const operations = [{ type: 'editPurchase', id, purchasedAt, quantity, price, place, unit: 'bag' }];
  const readRequest = JSON.stringify({ action: 'read', token: 'test-token' });

  await expect(service.commitStockOperations(sheet, revision, 'request-1', operations))
    .rejects.toMatchObject({ code: 'upgrade_required' });
  expect(fetchSpy.mock.calls.map(([, options]) => options.body)).toEqual([readRequest]);
  await expect(service.commitStockOperations(sheet, revision, 'request-1', operations))
    .resolves.toEqual({ revision: nextRevision });
  expect(fetchSpy.mock.calls.map(([, options]) => options.body)).toEqual([
    readRequest, readRequest, JSON.stringify({ action: 'commit', revision, requestId: 'request-1', operations, token: 'test-token' }),
  ]);
});

test('maps the old inventory-unit restriction to the purchase upgrade notice', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({
    ok: false, code: 'invalid_request', message: 'The purchase item name or unit no longer matches the selected inventory row.',
  }) });
  const service = new GoogleSheetsService();
  await expect(service.commitStockOperations(sheet, revision, 'request-1', [
    { type: 'purchase', purchase: { ...purchase, unit: 'bag' } },
  ])).rejects.toMatchObject({ code: 'upgrade_required' });
});
