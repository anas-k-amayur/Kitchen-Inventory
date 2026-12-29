jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

import { GoogleSheetsService, isGoogleAppsScriptUrl } from '../services/googleSheets';

describe('GoogleSheetsService and Sync', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('correctly identifies Google Apps Script URLs', () => {
    expect(
      isGoogleAppsScriptUrl('https://script.google.com/macros/s/AKfycbz_12345/exec')
    ).toBe(true);
    expect(
      isGoogleAppsScriptUrl(
        'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit'
      )
    ).toBe(false);
  });

  it('rejects invalid row indexes for deleteItem', async () => {
    const service = new GoogleSheetsService();
    await expect(service.deleteItem('sheet-id', 'Spices', 6)).rejects.toThrow(/Invalid row index/);
    await expect(service.deleteItem('sheet-id', 'Spices', 107)).rejects.toThrow(/Invalid row index/);
  });

  it('protects the totals row in older workbooks without automatic expansion', async () => {
    const service = new GoogleSheetsService('legacy-token');
    await expect(service.deleteItem('sheet-id', 'Spices', 19)).rejects.toThrow(/updated private connection/);
    await expect(service.updateCurrentStock('sheet-id', 'Spices', 19, 10)).rejects.toThrow(/updated private connection/);
  });

  it('deletes item in mock mode safely', async () => {
    const service = new GoogleSheetsService(null);
    const success = await service.deleteItem('sheet-id', 'Spices', 7);
    expect(success).toBe(true);
    await expect(service.deleteItem('sheet-id', 'Spices', 106)).resolves.toBe(true);
  });

  it('downloads full sheet data via Apps Script getAllData with cache-busting', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'ok',
        kpis: [1, 1, 0, 0],
        categories: [['Spices', 1, 1, 0, 0, 1, 0.8, 'All Optimal']],
        lowStock: [],
        itemsByCategory: {
          Spices: [['Salt', 'g', 500, 100, 400, 'OK', 0, 0.8, '']],
        },
      }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const service = new GoogleSheetsService();
    const res = await service.fetchFullSheetData(
      'sheet-1',
      'https://script.google.com/macros/s/ABC123/exec'
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const calledUrl = mockFetch.mock.calls[0][0] as string;
    expect(calledUrl).toContain('action=getAllData');
    expect(calledUrl).toContain('_t=');
    expect(res.categories).toHaveLength(1);
    expect(res.itemsByCategory.Spices).toHaveLength(1);
    expect(res.itemsByCategory.Spices[0].currentStock).toBe(400);
  });

  it('falls back cleanly to getDashboard + getItems for older Apps Script deployments', async () => {
    const mockFetch = jest
      .fn()
      // 1st call: getAllData -> Unknown action
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ status: 'error', message: 'Unknown action' }),
      })
      // 2nd call: getDashboard
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 'ok',
          kpis: [1, 0, 1, 0],
          categories: [['Dairy', 1, 0, 1, 0, 0, 0.25, 'Restock Needed']],
          lowStock: [['Dairy', 'Milk', 'L', 0.5, 1, 2, 1.5, 'Below Min']],
        }),
      })
      // 3rd call: getItems for Dairy
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 'ok',
          values: [['Milk', 'L', 2, 1, 0.5, 'Below Min', 1.5, 0.25, 1]],
        }),
      });
    global.fetch = mockFetch as unknown as typeof fetch;

    const service = new GoogleSheetsService();
    const res = await service.fetchFullSheetData(
      'sheet-1',
      'https://script.google.com/macros/s/LEGACY_URL/exec'
    );

    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(res.categories[0].category).toBe('Dairy');
    expect(res.itemsByCategory.Dairy[0].name).toBe('Milk');
    expect(res.itemsByCategory.Dairy[0].currentStock).toBe(0.5);
  });

  it('throws when Apps Script doPost returns JSON status error', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'error', message: 'Sheet locked' }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const service = new GoogleSheetsService();
    await expect(
      service.updateCurrentStock(
        'sheet-1',
        'Spices',
        7,
        200,
        'https://script.google.com/macros/s/ABC123/exec'
      )
    ).rejects.toThrow('Sheet locked');
  });
});
