import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { BorderRadius, Colors, Spacing, Typography } from '../constants/theme';
import { sheetsService } from '../services/googleSheets';
import { StorageService } from '../services/storage';
import { ConnectedSheet } from '../types';

interface ConnectSheetScreenProps {
  onConnected: (sheet: ConnectedSheet) => void | Promise<void>;
  onExploreDemo: () => void;
  onCancel?: () => void;
  initialSheet?: ConnectedSheet | null;
}

export const ConnectSheetScreen: React.FC<ConnectSheetScreenProps> = ({
  onConnected,
  onExploreDemo,
  onCancel,
  initialSheet,
}) => {
  const [connectionLink, setConnectionLink] = useState('');
  const [sheetLabel, setSheetLabel] = useState(initialSheet?.label || '');
  const [isVerifying, setIsVerifying] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const isConnectDisabled = isVerifying || !connectionLink.trim();

  const changeLink = (value: string) => {
    setConnectionLink(value);
    setValidationError(null);
  };

  const pasteLink = async () => {
    try {
      changeLink(await Clipboard.getStringAsync());
    } catch {
      setValidationError('Could not read the clipboard. Paste the connection link into the field.');
    }
  };

  const connect = async () => {
    setIsVerifying(true);
    setValidationError(null);
    try {
      const sheet = await sheetsService.connectStockSheet(connectionLink, sheetLabel);
      const saved = await StorageService.saveSheet(sheet);
      if (!saved.some(entry => entry.id === sheet.id)) {
        throw new Error('The connection could not be saved on this device. Please try again.');
      }
      await StorageService.setActiveSheetId(sheet.id);
      await StorageService.saveUserSettings({
        activeSheetId: sheet.id,
        isDemoMode: false,
        defaultScriptUrl: '',
      });
      setConnectionLink('');
      await onConnected(sheet);
    } catch (error) {
      setValidationError(error instanceof Error ? error.message : 'The kitchen spreadsheet could not be connected.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.brandHeader}>
          <Image source={require('../assets/logo.png')} style={styles.brandLogo} resizeMode="contain" />
          <Text style={styles.title}>Connect Kitchen Sheet</Text>
          <Text style={styles.description}>
            Ask the spreadsheet owner for the private link from Kitchen Inventory → Manage connection.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.inputHeader}>
            <Text style={styles.label}>Private connection link</Text>
            <TouchableOpacity
              accessibilityRole="button"
              disabled={isVerifying}
              onPress={pasteLink}
              style={styles.pasteButton}
            >
              <Ionicons name="clipboard-outline" size={16} color={Colors.primary} />
              <Text style={styles.secondaryText}>Paste</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            accessibilityLabel="Private connection link"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            editable={!isVerifying}
            onChangeText={changeLink}
            placeholder="Paste the full link"
            placeholderTextColor={Colors.textMuted}
            secureTextEntry
            style={styles.input}
            value={connectionLink}
          />

          <Text style={styles.label}>Sheet label (optional)</Text>
          <TextInput
            accessibilityLabel="Sheet label"
            editable={!isVerifying}
            onChangeText={setSheetLabel}
            placeholder="Home Kitchen"
            placeholderTextColor={Colors.textMuted}
            style={styles.input}
            value={sheetLabel}
          />

          {validationError && (
            <Text accessibilityLiveRegion="polite" style={styles.errorText}>{validationError}</Text>
          )}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={isVerifying ? 'Connecting' : 'Connect Sheet'}
            accessibilityState={{ busy: isVerifying, disabled: isConnectDisabled }}
            disabled={isConnectDisabled}
            onPress={connect}
            style={[styles.connectButton, isConnectDisabled && styles.disabled]}
          >
            {isVerifying ? (
              <ActivityIndicator size="small" color={Colors.textLight} />
            ) : (
              <Ionicons name="link-outline" size={16} color={Colors.textLight} />
            )}
            <Text style={styles.connectText}>{isVerifying ? 'Connecting…' : 'Connect Sheet'}</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={onCancel ? 'Cancel' : 'Explore Demo'}
          disabled={isVerifying}
          onPress={onCancel ?? onExploreDemo}
          style={styles.secondaryButton}
        >
          <Ionicons name={onCancel ? 'close' : 'play-outline'} size={16} color={Colors.primary} />
          <Text style={styles.secondaryText}>{onCancel ? 'Cancel' : 'Explore Demo'}</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.xl, paddingVertical: Spacing.xxxl },
  brandHeader: { alignItems: 'center', marginBottom: Spacing.xxl, gap: Spacing.sm },
  brandLogo: { width: 84, height: 84 },
  title: {
    fontSize: Typography.fontSizes.xxl,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  description: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.sm,
    textAlign: 'center',
    lineHeight: 20,
  },
  card: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    gap: Spacing.sm,
    padding: Spacing.lg,
  },
  inputHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.semibold,
  },
  input: {
    backgroundColor: Colors.surfaceSubtle,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  pasteButton: {
    alignItems: 'center',
    backgroundColor: Colors.primaryTint,
    borderRadius: BorderRadius.sm,
    flexDirection: 'row',
    gap: Spacing.xs,
    padding: Spacing.sm,
  },
  errorText: { color: Colors.dangerText, fontSize: Typography.fontSizes.sm },
  connectButton: {
    alignItems: 'center',
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    flexDirection: 'row',
    gap: Spacing.sm,
    justifyContent: 'center',
    padding: Spacing.md,
  },
  connectText: {
    color: Colors.textLight,
    fontSize: Typography.fontSizes.md,
    fontWeight: Typography.fontWeights.bold,
  },
  disabled: { opacity: 0.5 },
  secondaryButton: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.xs,
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  secondaryText: { color: Colors.primary, fontWeight: Typography.fontWeights.semibold },
});
