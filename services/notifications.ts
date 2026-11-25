import * as Notifications from 'expo-notifications';
import * as BackgroundFetch from 'expo-background-fetch';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { StorageService } from './storage';
import { sheetsService } from './googleSheets';

const BACKGROUND_SYNC_TASK = 'KITCHEN_INVENTORY_BACKGROUND_SYNC';

// Configure notification handler
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export const NotificationService = {
  /**
   * Request permissions for local notifications
   */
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

  /**
   * Instant alert when an item is modified:
   * Triggers if below min or above max according to user preference
   */
  async checkAndTriggerInstantAlert(
    itemName: string,
    unit: string,
    currentStock: number,
    minLimit: number,
    maxLimit: number
  ): Promise<void> {
    const settings = await StorageService.getUserSettings();

    // Check Below Min
    if (currentStock < minLimit && settings.lowStockAlerts) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: '⚠️ Low Stock Alert',
          body: `Low Stock: ${itemName} is down to ${currentStock} ${unit} (Min: ${minLimit} ${unit})`,
          sound: 'default',
          data: { type: 'LOW_STOCK', itemName, currentStock, minLimit },
        },
        trigger: null, // instant
      });
    }

    // Check Above Max
    if (currentStock > maxLimit && settings.overstockAlerts) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: '📦 Overstock Alert',
          body: `Overstock: ${itemName} is at ${currentStock} ${unit} (Max: ${maxLimit} ${unit})`,
          sound: 'default',
          data: { type: 'OVERSTOCK', itemName, currentStock, maxLimit },
        },
        trigger: null, // instant
      });
    }
  },

  /**
   * Schedules or re-schedules the daily restock digest notification
   */
  async scheduleDailyDigest(timeHHMM: string = '09:00', enabled: boolean = true): Promise<void> {
    if (Platform.OS === 'web') return;

    // Cancel existing scheduled daily notifications
    await Notifications.cancelAllScheduledNotificationsAsync();

    if (!enabled) return;

    const [hourStr, minStr] = timeHHMM.split(':');
    const hour = parseInt(hourStr || '9', 10);
    const minute = parseInt(minStr || '0', 10);

    // Schedule recurring daily notification
    await Notifications.scheduleNotificationAsync({
      content: {
        title: '🍳 Kitchen Restock Digest',
        body: 'Check items that have fallen below minimum levels before shopping today.',
        sound: 'default',
        data: { type: 'DAILY_DIGEST' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
        hour,
        minute,
        repeats: true,
      },
    });
  },

  /**
   * Registers background fetch task to check sheets in background
   */
  async registerBackgroundFetch(): Promise<void> {
    if (Platform.OS === 'web') return;

    const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
    if (!isRegistered) {
      await BackgroundFetch.registerTaskAsync(BACKGROUND_SYNC_TASK, {
        minimumInterval: 60 * 60, // 1 hour
        stopOnTerminate: false,
        startOnBoot: true,
      });
    }
  },
};

// Define the background task for checking family sheet updates
TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  try {
    const activeSheetId = await StorageService.getActiveSheetId();
    const settings = await StorageService.getUserSettings();

    if (!activeSheetId || !settings.dailyDigest) {
      return BackgroundFetch.BackgroundFetchResult.NoData;
    }

    const savedSheets = await StorageService.getSavedSheets();
    const activeSheet = savedSheets.find(s => s.id === activeSheetId);
    const scriptUrl = activeSheet?.scriptUrl || settings.defaultScriptUrl || undefined;

    const { lowStock } = await sheetsService.fetchDashboardData(activeSheetId, scriptUrl);
    if (lowStock && lowStock.length > 0) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: '📋 Daily Restock Needed',
          body: `There are ${lowStock.length} items below minimum stock (e.g. ${lowStock[0].name}). Tap to open shopping list.`,
          sound: 'default',
          data: { type: 'DAILY_DIGEST', count: lowStock.length },
        },
        trigger: null,
      });
      return BackgroundFetch.BackgroundFetchResult.NewData;
    }

    return BackgroundFetch.BackgroundFetchResult.NoData;
  } catch (err) {
    console.error('Background fetch failed:', err);
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
});
