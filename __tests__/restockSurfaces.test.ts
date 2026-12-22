jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo', () => ({
  requireOptionalNativeModule: jest.fn(() => ({ setSnapshot: jest.fn(async () => undefined) })),
}));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => 'reminder'),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
}));
jest.mock('expo-background-fetch', () => ({ BackgroundFetchResult: { NoData: 1, NewData: 2, Failed: 3 } }));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('../services/storage', () => ({
  StorageService: {
    getUserSettings: jest.fn(async () => ({ lowStockAlerts: true, overstockAlerts: true })),
    getActiveSheetId: jest.fn(), getSavedSheets: jest.fn(),
  },
}));
jest.mock('../services/googleSheets', () => ({}));
jest.mock('../services/stockSync', () => ({ StockSync: jest.fn() }));

import { requireOptionalNativeModule } from 'expo';
import { BackgroundFetchResult } from 'expo-background-fetch';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { publishInventoryWidget } from '../services/inventoryWidget';
import { NotificationService } from '../services/notifications';
import { StorageService } from '../services/storage';
import { StockSync } from '../services/stockSync';
import type { CategorySummary, ConnectedSheet, InventoryItem, RestockPriority } from '../types';
import { calculateRestockEntries } from '../utils/restock';

const widgetBridge = jest.mocked(requireOptionalNativeModule).mock.results[0].value as { setSnapshot: jest.Mock };
const [taskName, runBackgroundSync] = jest.mocked(TaskManager.defineTask).mock.calls[0];

function createItem(
  rowIndex: number, name: string, currentStock: number, restockPriority: RestockPriority, substituteGroupId?: string,
): InventoryItem {
  return {
    id: `Pantry_${rowIndex}`, category: 'Pantry', rowIndex, name, unit: 'L',
    minLimit: 1, maxLimit: 3, currentStock,
    stockStatus: currentStock < 1 ? 'Below Min' : 'OK', restockQty: currentStock < 1 ? 3 - currentStock : 0,
    percentOfMax: currentStock / 3, restockPriority, substituteGroupId,
  };
}

const groupId = 'a77a0a44-5859-456a-8a38-1de43526a07f';
const sunflower = createItem(7, 'Sunflower oil', 0.25, 'emergency', groupId);
const coconut = createItem(8, 'Coconut oil', 0.5, 'normal', groupId);
const ignored = createItem(9, 'Specialty oil', 0, 'notRequired');
const independent = createItem(10, 'Soap', 0, 'normal');
const grouped = [sunflower, coconut, ignored, independent];
const groups = [{ id: groupId, name: 'Cooking oil' }];
const entries = calculateRestockEntries({ Pantry: grouped }, groups);

beforeEach(() => {
  jest.clearAllMocks();
});

test('the daily reminder counts a group once and cancels itself when no stock is needed', async () => {
  await NotificationService.scheduleDailyDigest('09:15', true, entries);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
    content: expect.objectContaining({
      body: '2 restock requirements, 1 marked Emergency.',
      data: { type: 'DAILY_DIGEST', time: '09:15', count: 2, emergency: 1 },
    }),
    trigger: { type: 'daily', hour: 9, minute: 15 },
  }));

  const saved: Notifications.NotificationRequest = {
    identifier: 'old-reminder', trigger: null,
    content: { title: null, subtitle: null, body: null, sound: null, data: { type: 'DAILY_DIGEST', count: 2 } },
  };
  jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValueOnce([saved]);
  const nowStocked = calculateRestockEntries({ Pantry: [{ ...sunflower, currentStock: 1 }, coconut, ignored] }, groups);
  await NotificationService.scheduleDailyDigest('09:15', true, nowStocked);
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('old-reminder');
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
});

test('instant alerts use the item’s shared plan and present an emergency group as one choice', async () => {
  await NotificationService.checkAndTriggerInstantAlert(ignored);
  await NotificationService.checkAndTriggerInstantAlert({ ...ignored, currentStock: 4 });
  const active = entries.find(entry => entry.type === 'group');
  await NotificationService.checkAndTriggerInstantAlert(sunflower, active);
  const fulfilled = calculateRestockEntries({ Pantry: [sunflower, { ...coconut, currentStock: 1 }] }, groups);
  await NotificationService.checkAndTriggerInstantAlert(sunflower, fulfilled.find(entry => entry.type === 'group'));

  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
    content: expect.objectContaining({
      title: 'Emergency restock', body: 'Cooking oil is low. Buy any one alternative.',
    }),
  }));
});

test('background refresh recalculates the digest from the shared snapshot', async () => {
  const sheet: ConnectedSheet = {
    id: 'kitchen', label: 'Kitchen', title: 'Kitchen', url: '', lastSynced: '', isEditor: true, secureSync: true,
  };
  const settings = {
    lowStockAlerts: true, overstockAlerts: true, dailyDigest: true, dailyDigestTime: '10:30',
    activeSheetId: sheet.id, sheets: [sheet], isDemoMode: false,
  };
  jest.mocked(StorageService.getUserSettings).mockResolvedValueOnce(settings).mockResolvedValueOnce(settings);
  jest.mocked(StorageService.getSavedSheets).mockResolvedValueOnce([sheet]);
  jest.mocked(StorageService.getActiveSheetId).mockResolvedValueOnce(sheet.id).mockResolvedValueOnce(sheet.id);
  const refresh = jest.fn();
  const getState = jest.fn(async () => ({ snapshot: { itemsByCategory: { Pantry: grouped }, substituteGroups: groups } }));
  jest.mocked(StockSync).mockImplementationOnce(() => ({ refresh, getState } as unknown as StockSync));

  const result = await runBackgroundSync({ data: {}, error: null, executionInfo: { taskName, eventId: 'test-refresh' } });
  expect(result).toBe(BackgroundFetchResult.NewData);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
    content: expect.objectContaining({ data: { type: 'DAILY_DIGEST', time: '10:30', count: 2, emergency: 1 } }),
  }));
});

test('the dashboard and restock widget both count and display a group once, with Emergency first', async () => {
  const categories: CategorySummary[] = [{
    category: 'Pantry', rowIndex: 10, totalItems: 4, belowMinCount: 4, okCount: 0, aboveMaxCount: 0,
    percentHealthy: 0, avgPercentOfMax: 0, categoryHealth: 'Restock Needed',
  }];
  publishInventoryWidget(categories, { Pantry: grouped }, entries);
  await Promise.resolve();

  const payload = JSON.parse(widgetBridge.setSnapshot.mock.calls[0][0]);
  expect(payload.dashboard).toMatchObject({ summary: expect.stringMatching(/^3 items.*2 to buy$/), totalRows: 2 });
  expect(payload.restock).toMatchObject({ summary: '2 to buy', totalRows: 2 });
  expect(payload.restock.rows).toEqual([expect.stringMatching(/^Emergency.*Cooking oil.*Buy any one$/), expect.stringContaining('Soap')]);
  expect(payload.dashboard.rows).toEqual(payload.restock.rows);
  expect(payload.inventory.totalRows).toBe(3);
  expect(payload.inventory.rows).not.toEqual(expect.arrayContaining([expect.stringContaining('Specialty oil')]));
});
