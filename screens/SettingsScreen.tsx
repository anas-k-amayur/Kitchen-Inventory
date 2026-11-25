import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ScrollView,
  Switch,
  TouchableOpacity,
  Alert,
  Platform,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { ConnectedSheet, UserAccount, UserSettings } from '../types';
import { StorageService } from '../services/storage';
import { NotificationService } from '../services/notifications';
import { AuthService } from '../services/auth';
import { GOOGLE_APPS_SCRIPT_TEMPLATE } from '../services/googleSheets';
import { Ionicons } from '@expo/vector-icons';

interface SettingsScreenProps {
  settings: UserSettings;
  userAccount: UserAccount | null;
  activeSheet: ConnectedSheet | null;
  savedSheets: ConnectedSheet[];
  onUpdateSettings: (newSettings: Partial<UserSettings>) => void;
  onSheetUpdated?: (updatedSheet: ConnectedSheet) => Promise<void>;
  onSwitchSheet: (sheetId: string) => void;
  onAddNewSheet: () => void;
  onSignOut: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  settings,
  userAccount,
  activeSheet,
  savedSheets,
  onUpdateSettings,
  onSheetUpdated,
  onSwitchSheet,
  onAddNewSheet,
  onSignOut,
}) => {
  const [lowStockAlerts, setLowStockAlerts] = useState(settings.lowStockAlerts);
  const [overstockAlerts, setOverstockAlerts] = useState(settings.overstockAlerts);
  const [dailyDigest, setDailyDigest] = useState(settings.dailyDigest);
  const [digestTime, setDigestTime] = useState(settings.dailyDigestTime || '09:00');
  const [scriptUrl, setScriptUrl] = useState(activeSheet?.scriptUrl || settings.defaultScriptUrl || '');
  const [clientId, setClientId] = useState(settings.customGoogleClientId || '');

  const handleCopyScriptTemplate = async () => {
    await Clipboard.setStringAsync(GOOGLE_APPS_SCRIPT_TEMPLATE);
    Alert.alert(
      'Script Copied!',
      'Google Apps Script copied to clipboard!\n\n1. In your Google Sheet, click Extensions > Apps Script.\n2. Paste this code and Save.\n3. Deploy as Web app (Execute as: Me, Access: Anyone).\n4. Copy the Web App URL and paste below.'
    );
  };

  const handleSaveSyncSettings = async () => {
    const trimmedScript = scriptUrl.trim();
    const trimmedClientId = clientId.trim();
    await onUpdateSettings({
      defaultScriptUrl: trimmedScript,
      customGoogleClientId: trimmedClientId,
    });
    if (activeSheet) {
      const updatedSheet: ConnectedSheet = { ...activeSheet, scriptUrl: trimmedScript || undefined };
      await StorageService.saveSheet(updatedSheet);
      if (onSheetUpdated) {
        await onSheetUpdated(updatedSheet);
      }
    }
    Alert.alert('Saved', 'Live sync configuration updated!');
  };

  const handleToggleLowAlerts = async (val: boolean) => {
    setLowStockAlerts(val);
    await onUpdateSettings({ lowStockAlerts: val });
  };

  const handleToggleOverAlerts = async (val: boolean) => {
    setOverstockAlerts(val);
    await onUpdateSettings({ overstockAlerts: val });
  };

  const handleToggleDailyDigest = async (val: boolean) => {
    setDailyDigest(val);
    await onUpdateSettings({ dailyDigest: val });
    await NotificationService.scheduleDailyDigest(digestTime, val);
  };

  const handleCopyLink = async () => {
    if (!activeSheet?.url) return;
    await Clipboard.setStringAsync(activeSheet.url);
    Alert.alert('Copied!', 'Google Sheet link copied to clipboard. Share it with your family members!');
  };

  const handleShareLink = async () => {
    if (!activeSheet?.url) return;
    if (await Sharing.isAvailableAsync()) {
      // expo-sharing can share files or links depending on platform
      await Clipboard.setStringAsync(activeSheet.url);
      Alert.alert(
        'Share Link',
        `Link copied to clipboard:\n${activeSheet.url}\n\nSend this link to any family member with Editor access to sync together!`
      );
    } else {
      await Clipboard.setStringAsync(activeSheet.url);
      Alert.alert('Copied', 'Google Sheet link copied to clipboard.');
    }
  };

  const handleDeleteSheet = (sheet: ConnectedSheet) => {
    Alert.alert(
      'Remove Sheet Connection',
      `Are you sure you want to remove "${sheet.label}"? This does not delete any files in your Google Drive.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await StorageService.removeSheet(sheet.id);
            Alert.alert('Removed', 'Sheet connection removed.');
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Account Info */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>GOOGLE ACCOUNT</Text>
        <View style={styles.card}>
          <View style={styles.accountRow}>
            <View style={styles.avatar}>
              <Ionicons name="person" size={24} color={Colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.accountName}>
                {userAccount?.name || (settings.isDemoMode ? 'Demo Kitchen Chef' : 'Signed Out')}
              </Text>
              <Text style={styles.accountEmail}>
                {userAccount?.email || (settings.isDemoMode ? 'demo.chef@kitchen.local' : 'No account linked')}
              </Text>
            </View>
            <TouchableOpacity style={styles.signOutBtn} onPress={onSignOut}>
              <Text style={styles.signOutText}>Sign Out</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Active Kitchen Sheet */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>ACTIVE GOOGLE SHEET</Text>
        <View style={styles.card}>
          {activeSheet ? (
            <View>
              <View style={styles.sheetTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetLabel}>{activeSheet.label}</Text>
                  <Text style={styles.sheetTitle} numberOfLines={1}>
                    {activeSheet.title}
                  </Text>
                </View>
                <View
                  style={[
                    styles.permBadge,
                    { backgroundColor: activeSheet.isEditor ? Colors.optimalBg : Colors.warningBg },
                  ]}
                >
                  <Text
                    style={[
                      styles.permText,
                      { color: activeSheet.isEditor ? Colors.optimalText : Colors.warningText },
                    ]}
                  >
                    {activeSheet.isEditor ? 'Editor Access' : 'View Only'}
                  </Text>
                </View>
              </View>

              <Text style={styles.sheetIdText} numberOfLines={1}>
                ID: {activeSheet.id}
              </Text>

              {/* Share and Copy buttons */}
              <View style={styles.sheetActionRow}>
                <TouchableOpacity style={styles.sheetActionBtn} onPress={handleCopyLink}>
                  <Ionicons name="copy-outline" size={16} color={Colors.primary} />
                  <Text style={styles.sheetActionBtnText}>Copy Link</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.sheetActionBtn} onPress={handleShareLink}>
                  <Ionicons name="share-social-outline" size={16} color={Colors.primary} />
                  <Text style={styles.sheetActionBtnText}>Share with Family</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <Text style={styles.emptyText}>No Google Sheet connected.</Text>
          )}
        </View>
      </View>

      {/* Saved Sheets (Switch between Home Kitchen, Vacation Home, etc.) */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>SAVED SHEETS</Text>
          <TouchableOpacity onPress={onAddNewSheet} style={styles.addSheetBtn}>
            <Ionicons name="add" size={16} color={Colors.primary} />
            <Text style={styles.addSheetBtnText}>Add New Sheet</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          {savedSheets.map(s => {
            const isActive = s.id === activeSheet?.id;
            return (
              <View key={s.id} style={styles.savedSheetRow}>
                <TouchableOpacity
                  style={{ flex: 1 }}
                  onPress={() => onSwitchSheet(s.id)}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.savedSheetLabel, isActive && styles.boldPrimary]}>
                      {s.label}
                    </Text>
                    {isActive && (
                      <View style={styles.activePill}>
                        <Text style={styles.activePillText}>Active</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.savedSheetTitle} numberOfLines={1}>
                    {s.title}
                  </Text>
                </TouchableOpacity>

                {!isActive && (
                  <TouchableOpacity
                    style={styles.trashBtn}
                    onPress={() => handleDeleteSheet(s)}
                  >
                    <Ionicons name="trash-outline" size={18} color={Colors.textMuted} />
                  </TouchableOpacity>
                )}
              </View>
            );
          })}

          {savedSheets.length === 0 && (
            <Text style={styles.emptyText}>No saved sheets yet.</Text>
          )}
        </View>
      </View>

      {/* Live Google Sheet Sync Configuration */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>GOOGLE SHEET LIVE SYNC</Text>
        <View style={styles.card}>
          <Text style={styles.syncCardTitle}>Apps Script Webhook Bridge</Text>
          <Text style={styles.settingHelp}>
            Provides 100% reliable real-time updates and formula-safe stock editing without Google Cloud developer approvals.
          </Text>

          <TouchableOpacity style={styles.copyScriptBtn} onPress={handleCopyScriptTemplate}>
            <Ionicons name="copy-outline" size={16} color={Colors.primary} />
            <Text style={styles.copyScriptBtnText}>Copy 1-Click Apps Script Code</Text>
          </TouchableOpacity>

          <Text style={[styles.settingLabel, { marginTop: 12 }]}>Active Web App URL</Text>
          <TextInput
            style={styles.textInput}
            placeholder="https://script.google.com/macros/s/.../exec"
            value={scriptUrl}
            onChangeText={setScriptUrl}
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={Colors.textMuted}
          />

          <Text style={[styles.settingLabel, { marginTop: 12 }]}>Google OAuth Web Client ID (Optional)</Text>
          <TextInput
            style={styles.textInput}
            placeholder="xxxx.apps.googleusercontent.com"
            value={clientId}
            onChangeText={setClientId}
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={Colors.textMuted}
          />

          <TouchableOpacity style={styles.saveSyncBtn} onPress={handleSaveSyncSettings}>
            <Text style={styles.saveSyncBtnText}>Save Sync Settings</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Stock Alerts & Notifications */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>STOCK ALERTS & NOTIFICATIONS</Text>
        <View style={styles.card}>
          {/* Low Stock Alerts */}
          <View style={styles.settingRow}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={styles.settingLabel}>Instant Low-Stock Alerts</Text>
              <Text style={styles.settingHelp}>
                Notify immediately when any food item drops below its Minimum Limit.
              </Text>
            </View>
            <Switch
              value={lowStockAlerts}
              onValueChange={handleToggleLowAlerts}
              trackColor={{ false: Colors.border, true: Colors.primary }}
              thumbColor={Colors.surface}
            />
          </View>

          {/* Overstock Alerts */}
          <View style={[styles.settingRow, styles.borderTop]}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={styles.settingLabel}>Instant Overstock Alerts</Text>
              <Text style={styles.settingHelp}>
                Notify when an item stock exceeds its Maximum Limit.
              </Text>
            </View>
            <Switch
              value={overstockAlerts}
              onValueChange={handleToggleOverAlerts}
              trackColor={{ false: Colors.border, true: Colors.primary }}
              thumbColor={Colors.surface}
            />
          </View>

          {/* Daily Restock Digest */}
          <View style={[styles.settingRow, styles.borderTop]}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={styles.settingLabel}>Daily Restock Digest</Text>
              <Text style={styles.settingHelp}>
                Check sheet in background at {digestTime} and summarize items to restock before shopping.
              </Text>
            </View>
            <Switch
              value={dailyDigest}
              onValueChange={handleToggleDailyDigest}
              trackColor={{ false: Colors.border, true: Colors.primary }}
              thumbColor={Colors.surface}
            />
          </View>
        </View>
      </View>

      {/* Schema & Preservation Guarantee Note */}
      <View style={styles.schemaNoteCard}>
        <Ionicons name="shield-checkmark" size={20} color={Colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={styles.schemaNoteTitle}>Formula Protection Guaranteed</Text>
          <Text style={styles.schemaNoteText}>
            All formula columns (F7:I18, Dashboard summary rows, Low-Stock auto-list, and helper columns J:K) are strictly read-only and never overwritten by this app.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxxl,
  },
  section: {
    marginBottom: Spacing.xl,
  },
  sectionTitle: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textSecondary,
    letterSpacing: 0.8,
    marginBottom: Spacing.xs,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.xs,
  },
  addSheetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addSheetBtnText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.primary,
    fontWeight: Typography.fontWeights.semibold,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.primaryTint,
    justifyContent: 'center',
    alignItems: 'center',
  },
  accountName: {
    fontSize: Typography.fontSizes.md,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  accountEmail: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
  },
  signOutBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  signOutText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.dangerText,
    fontWeight: Typography.fontWeights.semibold,
  },
  sheetTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  sheetLabel: {
    fontSize: Typography.fontSizes.md,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  sheetTitle: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  permBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
  },
  permText: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
  },
  sheetIdText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textMuted,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 6,
  },
  sheetActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    paddingTop: Spacing.sm,
  },
  sheetActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.primaryTint,
    paddingVertical: 8,
    borderRadius: BorderRadius.md,
  },
  sheetActionBtnText: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primaryDark,
  },
  savedSheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  savedSheetLabel: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.semibold,
    color: Colors.textPrimary,
  },
  boldPrimary: {
    color: Colors.primary,
    fontWeight: Typography.fontWeights.bold,
  },
  savedSheetTitle: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textMuted,
    marginTop: 2,
  },
  activePill: {
    backgroundColor: Colors.primaryTint,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: BorderRadius.sm,
  },
  activePillText: {
    fontSize: 10,
    color: Colors.primaryDark,
    fontWeight: Typography.fontWeights.bold,
  },
  trashBtn: {
    padding: 6,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  borderTop: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  settingLabel: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.semibold,
    color: Colors.textPrimary,
  },
  settingHelp: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  syncCardTitle: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  copyScriptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primaryTint,
    borderRadius: BorderRadius.md,
    paddingVertical: 10,
    marginTop: Spacing.sm,
  },
  copyScriptBtnText: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primary,
  },
  textInput: {
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    fontSize: Typography.fontSizes.sm,
    color: Colors.textPrimary,
    marginTop: 4,
  },
  saveSyncBtn: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: Spacing.md,
  },
  saveSyncBtnText: {
    color: Colors.textLight,
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.bold,
  },
  emptyText: {
    fontSize: Typography.fontSizes.sm,
    color: Colors.textMuted,
    textAlign: 'center',
    paddingVertical: Spacing.md,
  },
  schemaNoteCard: {
    backgroundColor: Colors.primaryTint,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    marginTop: Spacing.xs,
  },
  schemaNoteTitle: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primaryDark,
  },
  schemaNoteText: {
    fontSize: 11,
    color: Colors.primaryDark,
    marginTop: 2,
    lineHeight: 15,
  },
});
