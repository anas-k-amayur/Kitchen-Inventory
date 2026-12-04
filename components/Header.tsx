import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { Ionicons } from '@expo/vector-icons';

interface HeaderProps {
  title: string;
  sheetLabel?: string;
  lastSynced?: string;
  syncStatus?: string;
  isSyncing?: boolean;
  onRefresh?: () => void;
  onOpenSettings?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  title,
  sheetLabel,
  lastSynced,
  syncStatus,
  isSyncing = false,
  onRefresh,
  onOpenSettings,
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.titleArea}>
        <View style={styles.titleRow}>
          <Text style={styles.appName}>KITCHEN INVENTORY</Text>
          {sheetLabel && (
            <View style={styles.sheetBadge}>
              <Text style={styles.sheetBadgeText} numberOfLines={1}>
                {sheetLabel}
              </Text>
            </View>
          )}
        </View>
        <Text style={styles.screenTitle}>{title}</Text>
        {(syncStatus || lastSynced) && (
          <Text style={styles.lastSyncedText}>{syncStatus || 'Last synced: ' + lastSynced}</Text>
        )}
      </View>

      <View style={styles.actionArea}>
        {onRefresh && (
          <TouchableOpacity
            style={styles.iconButton}
            onPress={onRefresh}
            disabled={isSyncing}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            {isSyncing ? (
              <ActivityIndicator size="small" color={Colors.primary} />
            ) : (
              <Ionicons name="refresh" size={22} color={Colors.primary} />
            )}
          </TouchableOpacity>
        )}

        {onOpenSettings && (
          <TouchableOpacity
            style={styles.iconButton}
            onPress={onOpenSettings}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="settings-outline" size={22} color={Colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  titleArea: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  appName: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primary,
    letterSpacing: 1,
  },
  sheetBadge: {
    backgroundColor: Colors.primaryTint,
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: BorderRadius.sm,
  },
  sheetBadgeText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.primaryDark,
    fontWeight: Typography.fontWeights.medium,
  },
  screenTitle: {
    fontSize: Typography.fontSizes.xl,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  lastSyncedText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textMuted,
    marginTop: 2,
  },
  actionArea: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
