import type { ConnectedSheet } from '../types';

const endpointPattern = /^https:\/\/script\.google\.com\/(?:a\/macros\/[A-Za-z0-9.-]+\/s|macros\/s)\/[A-Za-z0-9_-]+\/exec$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const spreadsheetIdPattern = /^[A-Za-z0-9_-]{10,}$/;
const credentialKey = (spreadsheetId: string) => 'kitchen_inventory.connection.' + spreadsheetId;

// Load the native module only when a private connection needs credentials.
const getSecureStore = () => require('expo-secure-store') as typeof import('expo-secure-store');

export function parseStockConnectionLink(link: string): { endpoint: string; token: string } | null {
  const [endpoint, token, extra] = link.trim().split('#');
  if (extra !== undefined || !isStockEndpoint(endpoint) || !token || !tokenPattern.test(token)) {
    return null;
  }
  return { endpoint, token };
}

export function isStockEndpoint(endpoint: unknown): endpoint is string {
  return typeof endpoint === 'string' && endpointPattern.test(endpoint);
}

export function isStockSpreadsheetId(id: unknown): id is string {
  return typeof id === 'string' && spreadsheetIdPattern.test(id);
}

export async function saveStockCredential(
  spreadsheetId: string,
  endpoint: string,
  token: string
): Promise<void> {
  const secureStore = getSecureStore();
  if (!(await secureStore.isAvailableAsync())) {
    throw new Error('This device cannot securely save a connection link. Use the Android or iOS app.');
  }
  await secureStore.setItemAsync(
    credentialKey(spreadsheetId),
    JSON.stringify({ endpoint, token }),
    { keychainAccessible: secureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }
  );
}

export async function readStockCredential(sheet: ConnectedSheet): Promise<string | null> {
  if (!sheet.secureSync || !isStockEndpoint(sheet.scriptUrl) || !isStockSpreadsheetId(sheet.id)) {
    return null;
  }
  const secureStore = getSecureStore();
  if (!(await secureStore.isAvailableAsync())) return null;
  const saved = await secureStore.getItemAsync(credentialKey(sheet.id));
  if (!saved) return null;

  try {
    const { endpoint, token } = JSON.parse(saved);
    return endpoint === sheet.scriptUrl && typeof token === 'string' &&
      tokenPattern.test(token) ? token : null;
  } catch {
    return null;
  }
}

export async function deleteStockCredential(sheet: ConnectedSheet): Promise<void> {
  if (!sheet.secureSync || !isStockSpreadsheetId(sheet.id)) return;
  const secureStore = getSecureStore();
  if (await secureStore.isAvailableAsync()) {
    await secureStore.deleteItemAsync(credentialKey(sheet.id));
  }
}
