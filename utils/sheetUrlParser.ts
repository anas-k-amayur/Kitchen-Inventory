/**
 * Extracts a Google Spreadsheet ID from a URL or raw ID string.
 * Supports:
 * - https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0
 * - https://docs.google.com/spreadsheets/d/e/2PACX-1v.../pubhtml (or other variations)
 * - Raw spreadsheet ID (alphanumeric, dashes, underscores)
 */
export function extractSpreadsheetId(input: string): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;

  // Regex for standard Google Sheets URL: /spreadsheets/d/([a-zA-Z0-9-_]+)
  const urlRegex = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/;
  const match = trimmed.match(urlRegex);
  if (match && match[1]) {
    return match[1];
  }

  // Fallback: Check if the string itself is a raw ID
  // Google Spreadsheet IDs are typically 44 characters, but at least 15-20 characters long
  const rawIdRegex = /^[a-zA-Z0-9-_]{20,}$/;
  if (rawIdRegex.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Validates whether an input could be a valid Google Sheets URL or ID.
 */
export function isValidSheetInput(input: string): boolean {
  return extractSpreadsheetId(input) !== null;
}

/**
 * Builds standard view URL from spreadsheet ID.
 */
export function buildSheetWebUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
}
