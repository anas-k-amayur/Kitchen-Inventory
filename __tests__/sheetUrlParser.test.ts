import { extractSpreadsheetId, isValidSheetInput, buildSheetWebUrl } from '../utils/sheetUrlParser';

describe('Google Sheet URL and ID Parser', () => {
  const SAMPLE_ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';

  test('extracts ID from standard Google Sheets URL', () => {
    const url = `https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit#gid=0`;
    expect(extractSpreadsheetId(url)).toBe(SAMPLE_ID);
    expect(isValidSheetInput(url)).toBe(true);
  });

  test('extracts ID from shareable URL with parameters', () => {
    const url = `https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit?usp=sharing&ouid=12345`;
    expect(extractSpreadsheetId(url)).toBe(SAMPLE_ID);
  });

  test('extracts ID from view-only URL without /edit', () => {
    const url = `https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/`;
    expect(extractSpreadsheetId(url)).toBe(SAMPLE_ID);
  });

  test('extracts ID from raw ID string fallback', () => {
    expect(extractSpreadsheetId(SAMPLE_ID)).toBe(SAMPLE_ID);
    expect(isValidSheetInput(SAMPLE_ID)).toBe(true);
  });

  test('handles trimmed whitespace around URL or ID', () => {
    const urlWithSpaces = `   https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit   `;
    expect(extractSpreadsheetId(urlWithSpaces)).toBe(SAMPLE_ID);

    const idWithSpaces = `   ${SAMPLE_ID}   `;
    expect(extractSpreadsheetId(idWithSpaces)).toBe(SAMPLE_ID);
  });

  test('returns null for empty or invalid input', () => {
    expect(extractSpreadsheetId('')).toBeNull();
    expect(extractSpreadsheetId('   ')).toBeNull();
    expect(extractSpreadsheetId('https://google.com/')).toBeNull();
    expect(extractSpreadsheetId('short-id')).toBeNull(); // Less than 20 chars
    expect(isValidSheetInput('invalid-input')).toBe(false);
  });

  test('builds standard edit web URL from ID', () => {
    expect(buildSheetWebUrl(SAMPLE_ID)).toBe(
      `https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit`
    );
  });
});
