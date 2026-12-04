jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  isAvailableAsync: jest.fn(async () => true),
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(async () => undefined),
}));

import * as SecureStore from 'expo-secure-store';
import { GoogleSheetsService } from '../services/googleSheets';
import { parseStockConnectionLink } from '../services/stockConnection';
import type { ConnectedSheet } from '../types';

const endpoint = 'https://script.google.com/macros/s/deployment_123/exec';
const token = 'x'.repeat(43);
const spreadsheetId = 'example-spreadsheet';
const revision = 'a'.repeat(64);
const link = endpoint + '#' + token;
const sheet: ConnectedSheet = {
  id: spreadsheetId,
  title: 'Kitchen stock',
  url: 'https://docs.google.com/spreadsheets/d/example-spreadsheet/edit',
  label: 'Home Kitchen',
  lastSynced: '',
  isEditor: true,
  secureSync: true,
  scriptUrl: endpoint,
};

const inventoryResponse = {
  ok: true,
  revision,
  spreadsheetId,
  title: sheet.title,
  kpis: [1, 1, 0, 0],
  categories: [['Spices', 1, 1, 0, 0, 1, 0.8, 'All Optimal']],
  lowStock: [],
  itemsByCategory: {
    Spices: [['Salt', 'g', 500, 100, 400, 'OK', 0, 0.8, '']],
  },
};
const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

test('accepts only complete HTTPS Apps Script deployment links', () => {
  expect(parseStockConnectionLink(' ' + link + ' ')).toEqual({ endpoint, token });
  expect(parseStockConnectionLink('https://script.google.com/a/macros/example.org/s/abc/exec#' + token))
    .toEqual({ endpoint: 'https://script.google.com/a/macros/example.org/s/abc/exec', token });
  for (const invalid of [
    endpoint,
    link.replace('/exec', '/dev'),
    link.replace('https:', 'http:'),
    link.replace('script.google', 'script-google'),
    link.replace('script.google.com', 'script.google.com.example.org'),
    endpoint + '?ignored=true#' + token,
    link + '#extra',
    link.slice(0, -1),
  ]) {
    expect(parseStockConnectionLink(invalid)).toBeNull();
  }
});

test('connects with a POST and saves credentials separately from sheet information', async () => {
  const fetchSpy = jest.fn().mockResolvedValue({ ok: true, json: async () => inventoryResponse });
  global.fetch = fetchSpy;
  const service = new GoogleSheetsService();
  const metadata = await service.connectStockSheet(link, 'Home Kitchen');
  expect(metadata).toMatchObject({ ...sheet, lastSynced: expect.any(String) });
  expect(JSON.stringify(metadata)).not.toContain(token);
  expect(fetchSpy).toHaveBeenCalledWith(endpoint, expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ action: 'read', token }),
    signal: expect.any(AbortSignal),
  }));
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
    'kitchen_inventory.connection.' + spreadsheetId,
    JSON.stringify({ endpoint, token }),
    { keychainAccessible: 1 }
  );
});

test('rejects an absent or endpoint-mismatched credential without making a network request', async () => {
  const fetchSpy = jest.fn();
  global.fetch = fetchSpy;
  const service = new GoogleSheetsService();
  jest.mocked(SecureStore.getItemAsync).mockResolvedValueOnce(null)
    .mockResolvedValueOnce(JSON.stringify({ endpoint: endpoint.replace('123', '456'), token }));
  await expect(service.readStockSnapshot(sheet)).rejects.toMatchObject({ code: 'unauthorized' });
  await expect(service.readStockSnapshot(sheet)).rejects.toMatchObject({ code: 'unauthorized' });
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('maps authenticated reads and preserves conflict responses for the sync queue', async () => {
  jest.mocked(SecureStore.getItemAsync).mockResolvedValue(JSON.stringify({ endpoint, token }));
  const fetchSpy = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => inventoryResponse })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: false, code: 'conflict', message: 'The spreadsheet has changed.' }),
    });
  global.fetch = fetchSpy;
  const service = new GoogleSheetsService();
  const operations = [{ type: 'stock', category: 'Spices', rowIndex: 7, newStock: 350 }];
  const requestId = 'a77a0a44-5859-456a-8a38-1de43526a07f';

  const snapshot = await service.readStockSnapshot(sheet);
  expect(snapshot.revision).toBe(revision);
  expect(snapshot.itemsByCategory.Spices[0].currentStock).toBe(400);
  await expect(service.commitStockOperations(sheet, revision, requestId, operations))
    .rejects.toMatchObject({ code: 'conflict', message: 'The spreadsheet has changed.' });

  expect(fetchSpy).toHaveBeenLastCalledWith(endpoint, expect.objectContaining({
    body: JSON.stringify({ action: 'commit', revision, requestId, operations, token }),
  }));
});
