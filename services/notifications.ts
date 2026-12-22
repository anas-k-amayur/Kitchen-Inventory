import * as Notifications from 'expo-notifications';
import * as BackgroundFetch from 'expo-background-fetch';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import type { InventoryItem, RestockEntry } from '../types';
import { calculateRestockEntries } from '../utils/restock';
import { StorageService } from './storage';
import { sheetsService } from './googleSheets';
import { StockSync } from './stockSync';

const BACKGROUND_SYNC_TASK = 'KITCHEN_INVENTORY_BACKGROUND_SYNC';
let digestUpdate = Promise.resolve();

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export const NotificationService = {
  async requestPermissions(): Promise<boolean> {
    if (Platform.OS === 'web') return false;

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      console.warn('Notification permission not granted.');
      return false;
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Kitchen Stock Alerts',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#2D5A3C',
      });
    }
    return true;
  },

  async checkAndTriggerInstantAlert(item: InventoryItem, restockEntry?: RestockEntry): Promise<void> {
    if (Platform.OS === 'web' || item.restockPriority === 'notRequired') return;
    const { name: itemName, unit, currentStock, minLimit, maxLimit } = item;
    const settings = await StorageService.getUserSettings();

    if (restockEntry && settings.lowStockAlerts) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: restockEntry.priority === 'emergency' ? 'Emergency restock' : 'Low stock alert',
          body: restockEntry.type === 'group' ? `${restockEntry.group.name} is low. Buy any one alternative.` :
            `${itemName} is down to ${currentStock} ${unit} (min ${minLimit} ${unit}).`,
          sound: 'default',
          data: { type: 'LOW_STOCK', itemName, currentStock, minLimit },
        },
        trigger: null,
      });
    }

    if (currentStock > maxLimit && settings.overstockAlerts) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Overstock alert',
          body: `${itemName} is at ${currentStock} ${unit} (max ${maxLimit} ${unit}).`,
          sound: 'default',
          data: { type: 'OVERSTOCK', itemName, currentStock, maxLimit },
        },
        trigger: null,
      });
    }
  },

  scheduleDailyDigest(time: string, enabled: boolean, restock: readonly RestockEntry[]): Promise<void> {
    if (Platform.OS === 'web') return Promise.resolve();
    const update = digestUpdate.then(async () => {
      const scheduled = (await Notifications.getAllScheduledNotificationsAsync())
        .filter(request => request.content.data?.type === 'DAILY_DIGEST');
      const count = restock.length;
      const emergency = restock.filter(entry => entry.priority === 'emergency').length;
      const previous = scheduled[0]?.content.data;
      if (enabled && count > 0 && scheduled.length === 1 &&
          previous?.time === time && previous.count === count && previous.emergency === emergency) return;

      await Promise.all(scheduled.map(request => Notifications.cancelScheduledNotificationAsync(request.identifier)));
      if (!enabled || !count) return;

      const [hour, minute] = time.split(':').map(Number);
      const body = count === 1 ? '1 restock requirement' : `${count} restock requirements`;
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Kitchen restock digest',
          body: emergency ? `${body}, ${emergency} marked Emergency.` : `${body}.`,
          sound: 'default',
          data: { type: 'DAILY_DIGEST', time, count, emergency },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute },
      });
    });
    digestUpdate = update.catch(() => undefined);
    return update;
  },

  async registerBackgroundFetch(): Promise<void> {
    if (Platform.OS === 'web') return;

    const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
    if (!isRegistered) {
      await BackgroundFetch.registerTaskAsync(BACKGROUND_SYNC_TASK, {
        minimumInterval: 60 * 60,
        stopOnTerminate: false,
        startOnBoot: true,
      });
    }
  },
};

TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  try {
    const activeSheetId = await StorageService.getActiveSheetId();
    const settings = await StorageService.getUserSettings();
    if (!activeSheetId || !settings.dailyDigest) return BackgroundFetch.BackgroundFetchResult.NoData;

    const savedSheets = await StorageService.getSavedSheets();
    const activeSheet = savedSheets.find(sheet => sheet.id === activeSheetId);
    if (!activeSheet?.secureSync) return BackgroundFetch.BackgroundFetchResult.NoData;

    const sync = new StockSync(activeSheet.id, {
      read: () => sheetsService.readStockSnapshot(activeSheet),
      commit: ({ revision, requestId, operations }) =>
        sheetsService.commitStockOperations(activeSheet, revision, requestId, operations),
    });
    await sync.refresh();
    const latestSettings = await StorageService.getUserSettings();
    if (await StorageService.getActiveSheetId() !== activeSheetId || !latestSettings.dailyDigest) {
      return BackgroundFetch.BackgroundFetchResult.NoData;
    }
    const state = await sync.getState();
    if (!state) return BackgroundFetch.BackgroundFetchResult.NoData;
    const { itemsByCategory, substituteGroups } = state.snapshot;
    await NotificationService.scheduleDailyDigest(latestSettings.dailyDigestTime, true,
      calculateRestockEntries(itemsByCategory, substituteGroups));
    return BackgroundFetch.BackgroundFetchResult.NewData;
  } catch (err) {
    console.error('Background fetch failed:', err);
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
});
