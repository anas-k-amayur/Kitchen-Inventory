import { GoogleSheetsService, isGoogleAppsScriptUrl } from '../services/googleSheets';

describe('GoogleSheetsService and Sync', () => {
  it('correctly identifies Google Apps Script URLs', () => {
    expect(
      isGoogleAppsScriptUrl('https://script.google.com/macros/s/AKfycbz_12345/exec')
    ).toBe(true);
    expect(
      isGoogleAppsScriptUrl('https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit')
    ).toBe(false);
  });

  it('rejects invalid row indexes for deleteItem', async () => {
    const service = new GoogleSheetsService();
    // Rows 7 to 18 are valid
    await expect(service.deleteItem('sheet-id', 'Spices', 6)).rejects.toThrow(/Invalid row index/);
    await expect(service.deleteItem('sheet-id', 'Spices', 19)).rejects.toThrow(/Invalid row index/);
  });

  it('deletes item in mock mode safely', async () => {
    const service = new GoogleSheetsService(null);
    const success = await service.deleteItem('sheet-id', 'Spices', 7);
    expect(success).toBe(true);
  });
});
