import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { extractSpreadsheetId, isValidSheetInput, buildSheetWebUrl } from '../utils/sheetUrlParser';
import { sheetsService } from '../services/googleSheets';
import { StorageService } from '../services/storage';
import { AuthService } from '../services/auth';
import { ConnectedSheet, UserAccount } from '../types';
import { Ionicons } from '@expo/vector-icons';

interface ConnectSheetScreenProps {
  onConnected: (sheet: ConnectedSheet) => void;
  onExploreDemo: () => void;
  initialSheet?: ConnectedSheet | null;
}

export const ConnectSheetScreen: React.FC<ConnectSheetScreenProps> = ({
  onConnected,
  onExploreDemo,
  initialSheet,
}) => {
  const [sheetInput, setSheetInput] = useState(initialSheet?.url || '');
  const [sheetLabel, setSheetLabel] = useState(initialSheet?.label || 'Home Kitchen');
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    AuthService.init().then(setUserAccount);
  }, []);

  const extractedId = extractSpreadsheetId(sheetInput);

  const handlePasteClipboard = async () => {
    try {
      const text = await Clipboard.getStringAsync();
      if (text) {
        setSheetInput(text.trim());
        setValidationError(null);
      }
    } catch {
      Alert.alert('Clipboard Error', 'Could not read from clipboard.');
    }
  };

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const res = await AuthService.signInWithGoogle();
      if (res.success && res.account) {
        setUserAccount(res.account);
      } else if (res.error) {
        Alert.alert('Sign-In', res.error);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleVerifyAndConnect = async () => {
    setValidationError(null);
    const spreadsheetId = extractSpreadsheetId(sheetInput);

    if (!spreadsheetId) {
      setValidationError('Please enter a valid Google Sheet URL or raw Spreadsheet ID.');
      return;
    }

    setIsVerifying(true);
    try {
      const result = await sheetsService.verifySheet(spreadsheetId);

      if (!result.valid) {
        setValidationError(result.errorMessage || 'Failed to verify Google Sheet.');
        setIsVerifying(false);
        return;
      }

      if (result.isEditor === false) {
        Alert.alert(
          'View-Only Sheet Detected',
          'Your signed-in Google account only has View access to this sheet. To update stock levels or add items, please ask the sheet owner for Editor permissions.',
          [{ text: 'Continue Anyway' }]
        );
      }

      const connectedSheet: ConnectedSheet = {
        id: spreadsheetId,
        title: result.title || 'Kitchen Inventory',
        url: buildSheetWebUrl(spreadsheetId),
        label: sheetLabel.trim() || 'Home Kitchen',
        lastSynced: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isEditor: result.isEditor ?? true,
      };

      await StorageService.saveSheet(connectedSheet);
      await StorageService.setActiveSheetId(spreadsheetId);
      await StorageService.saveUserSettings({ activeSheetId: spreadsheetId, isDemoMode: false });

      onConnected(connectedSheet);
    } catch (err: any) {
      setValidationError(err?.message || 'Error connecting to Google Sheets.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Header Branding */}
        <View style={styles.brandHeader}>
          <View style={styles.iconCircle}>
            <Ionicons name="restaurant" size={32} color={Colors.primary} />
          </View>
          <Text style={styles.title}>Connect Kitchen Sheet</Text>
          <Text style={styles.subtitle}>
            Link your family's shared Google Sheet to track supplies, receive low-stock alerts, and auto-sync in real time.
          </Text>
        </View>

        {/* Step 1: Google Sign-In Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>1. Google Account</Text>
          {userAccount ? (
            <View style={styles.accountRow}>
              <View style={styles.accountIcon}>
                <Ionicons name="person-circle" size={36} color={Colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.accountName}>{userAccount.name}</Text>
                <Text style={styles.accountEmail}>{userAccount.email}</Text>
              </View>
              <TouchableOpacity
                onPress={async () => {
                  await AuthService.signOut();
                  setUserAccount(null);
                }}
              >
                <Text style={styles.switchAccountText}>Switch</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View>
              <Text style={styles.cardHelp}>
                Sign in with the Google account that has Editor access to your shared kitchen spreadsheet.
              </Text>
              <TouchableOpacity
                style={styles.googleButton}
                onPress={handleGoogleSignIn}
                disabled={isSigningIn}
              >
                {isSigningIn ? (
                  <ActivityIndicator size="small" color={Colors.textLight} />
                ) : (
                  <>
                    <Ionicons name="logo-google" size={18} color={Colors.textLight} />
                    <Text style={styles.googleButtonText}>Sign In with Google</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Step 2: Paste Google Sheet Link */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>2. Google Sheet Link</Text>
            <TouchableOpacity style={styles.pasteButton} onPress={handlePasteClipboard}>
              <Ionicons name="clipboard-outline" size={14} color={Colors.primary} />
              <Text style={styles.pasteButtonText}>Paste</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.cardHelp}>
            Paste the shared link or raw Spreadsheet ID. No hardcoding required!
          </Text>

          <TextInput
            style={[styles.input, validationError && styles.inputError]}
            placeholder="https://docs.google.com/spreadsheets/d/1BxiM.../edit"
            value={sheetInput}
            onChangeText={text => {
              setSheetInput(text);
              setValidationError(null);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={Colors.textMuted}
          />

          {extractedId ? (
            <View style={styles.idPreview}>
              <Ionicons name="checkmark-circle" size={14} color={Colors.optimalText} />
              <Text style={styles.idPreviewText} numberOfLines={1}>
                Extracted ID: {extractedId}
              </Text>
            </View>
          ) : null}

          {/* Label input */}
          <Text style={[styles.cardTitle, { marginTop: 14, fontSize: Typography.fontSizes.sm }]}>
            Sheet Label
          </Text>
          <TextInput
            style={[styles.input, { marginTop: 6 }]}
            placeholder="e.g. Home Kitchen, Vacation Cabin"
            value={sheetLabel}
            onChangeText={setSheetLabel}
            placeholderTextColor={Colors.textMuted}
          />

          {validationError && (
            <View style={styles.errorContainer}>
              <Ionicons name="alert-circle" size={16} color={Colors.dangerText} />
              <Text style={styles.errorText}>{validationError}</Text>
            </View>
          )}

          {/* Verify & Connect Button */}
          <TouchableOpacity
            style={[
              styles.connectButton,
              (!sheetInput.trim() || isVerifying) && styles.btnDisabled,
            ]}
            onPress={handleVerifyAndConnect}
            disabled={!sheetInput.trim() || isVerifying}
          >
            {isVerifying ? (
              <ActivityIndicator size="small" color={Colors.textLight} />
            ) : (
              <>
                <Ionicons name="link" size={18} color={Colors.textLight} />
                <Text style={styles.connectButtonText}>Verify & Connect Sheet</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Demo / Sandbox Mode Shortcut */}
        <View style={styles.demoCard}>
          <Text style={styles.demoTitle}>Want to try without Google Setup right now?</Text>
          <Text style={styles.demoSubtitle}>
            Launch with pre-loaded mock kitchen data matching your exact spreadsheet schema.
          </Text>
          <TouchableOpacity style={styles.demoButton} onPress={onExploreDemo}>
            <Ionicons name="sparkles" size={16} color={Colors.primary} />
            <Text style={styles.demoButtonText}>Explore in Demo Mode</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    padding: Spacing.xl,
    paddingTop: Spacing.xxxl,
    paddingBottom: Spacing.xxxl,
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: Spacing.xl,
  },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: Colors.primaryTint,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  title: {
    fontSize: Typography.fontSizes.xxl,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: Typography.fontSizes.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
    lineHeight: 20,
    maxWidth: 320,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    marginBottom: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  cardTitle: {
    fontSize: Typography.fontSizes.md,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  cardHelp: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    marginBottom: Spacing.md,
    lineHeight: 18,
  },
  pasteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.primaryTint,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
  },
  pasteButtonText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.primaryDark,
    fontWeight: Typography.fontWeights.semibold,
  },
  input: {
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: Typography.fontSizes.sm,
    color: Colors.textPrimary,
  },
  inputError: {
    borderColor: Colors.dangerText,
  },
  idPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 4,
  },
  idPreviewText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.optimalText,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.dangerBg,
    padding: Spacing.sm,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.md,
  },
  errorText: {
    flex: 1,
    fontSize: Typography.fontSizes.xs,
    color: Colors.dangerText,
    fontWeight: Typography.fontWeights.medium,
  },
  googleButton: {
    backgroundColor: '#4285F4',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 44,
    borderRadius: BorderRadius.md,
  },
  googleButtonText: {
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
    fontSize: Typography.fontSizes.sm,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  accountIcon: {
    width: 36,
    height: 36,
  },
  accountName: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  accountEmail: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textMuted,
  },
  switchAccountText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.primary,
    fontWeight: Typography.fontWeights.semibold,
  },
  connectButton: {
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.lg,
  },
  connectButtonText: {
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
    fontSize: Typography.fontSizes.md,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  demoCard: {
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  demoTitle: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  demoSubtitle: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: Spacing.md,
  },
  demoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primaryTint,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  demoButtonText: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primaryDark,
  },
});
