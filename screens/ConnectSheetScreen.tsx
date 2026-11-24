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
import { extractSpreadsheetId, buildSheetWebUrl } from '../utils/sheetUrlParser';
import { sheetsService, GOOGLE_APPS_SCRIPT_TEMPLATE, isGoogleAppsScriptUrl } from '../services/googleSheets';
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
  const [scriptUrlInput, setScriptUrlInput] = useState(initialSheet?.scriptUrl || '');
  const [sheetLabel, setSheetLabel] = useState(initialSheet?.label || 'Home Kitchen');
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [customClientId, setCustomClientId] = useState('');
  const [showOAuthSetup, setShowOAuthSetup] = useState(false);
  const [showScriptGuide, setShowScriptGuide] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    async function loadInitial() {
      const acc = await AuthService.init();
      setUserAccount(acc);
      const settings = await StorageService.getUserSettings();
      if (settings.customGoogleClientId) {
        setCustomClientId(settings.customGoogleClientId);
      }
      if (settings.defaultScriptUrl && !scriptUrlInput) {
        setScriptUrlInput(settings.defaultScriptUrl);
      }
    }
    loadInitial();
  }, []);

  const extractedId = extractSpreadsheetId(sheetInput);

  const handlePasteClipboard = async (field: 'sheet' | 'script') => {
    try {
      const text = await Clipboard.getStringAsync();
      if (text) {
        if (field === 'sheet') {
          // If the user pastes an Apps Script URL into the sheet link box, automatically handle it
          if (isGoogleAppsScriptUrl(text.trim())) {
            setScriptUrlInput(text.trim());
          }
          setSheetInput(text.trim());
        } else {
          setScriptUrlInput(text.trim());
        }
        setValidationError(null);
      }
    } catch {
      Alert.alert('Clipboard Error', 'Could not read from clipboard.');
    }
  };

  const handleCopyScript = async () => {
    await Clipboard.setStringAsync(GOOGLE_APPS_SCRIPT_TEMPLATE);
    Alert.alert(
      'Script Copied!',
      'Google Apps Script copied to clipboard!\n\n1. In your Google Sheet, click Extensions > Apps Script.\n2. Paste this code and click Save.\n3. Click Deploy > New deployment > Select type: Web app.\n4. Set:\n   - Execute as: Me\n   - Who has access: Anyone\n5. Click Deploy, copy the Web App URL, and paste it into the app!'
    );
  };

  const handleSaveClientId = async () => {
    if (!customClientId.trim()) {
      Alert.alert('Notice', 'Please enter a Client ID.');
      return;
    }
    await StorageService.saveUserSettings({ customGoogleClientId: customClientId.trim() });
    Alert.alert('Saved', 'OAuth Client ID saved! You can now tap Sign In with Google.');
  };

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const res = await AuthService.signInWithGoogle();
      if (res.success && res.account) {
        setUserAccount(res.account);
      } else if (res.error) {
        Alert.alert('Sign-In Notice', res.error);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleVerifyAndConnect = async () => {
    setValidationError(null);
    const trimmedInput = sheetInput.trim();
    const trimmedScript = scriptUrlInput.trim();

    const isScriptInput = isGoogleAppsScriptUrl(trimmedInput);
    const activeScriptUrl = isScriptInput ? trimmedInput : (trimmedScript || undefined);

    let spreadsheetId = extractSpreadsheetId(trimmedInput);
    if (!spreadsheetId && activeScriptUrl) {
      spreadsheetId = 'kitchen-sheet-' + Date.now().toString(36);
    }

    if (!spreadsheetId && !activeScriptUrl) {
      setValidationError('Please enter a valid Google Sheet link, Spreadsheet ID, or Apps Script Web App link.');
      return;
    }

    setIsVerifying(true);
    try {
      const result = await sheetsService.verifySheet(trimmedInput, activeScriptUrl);

      if (!result.valid) {
        setValidationError(result.errorMessage || 'Failed to verify Google Sheet connection.');
        setIsVerifying(false);
        return;
      }

      const connectedSheet: ConnectedSheet = {
        id: spreadsheetId || 'kitchen-sheet',
        title: result.title || 'Home Kitchen Inventory',
        url: isScriptInput ? (activeScriptUrl || '') : buildSheetWebUrl(spreadsheetId || ''),
        label: sheetLabel.trim() || 'Home Kitchen',
        lastSynced: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isEditor: result.isEditor ?? true,
        scriptUrl: activeScriptUrl,
      };

      await StorageService.saveSheet(connectedSheet);
      await StorageService.setActiveSheetId(connectedSheet.id);
      await StorageService.saveUserSettings({
        activeSheetId: connectedSheet.id,
        isDemoMode: false,
        defaultScriptUrl: activeScriptUrl,
      });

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
            Link your family's Google Sheet for real-time stock sync, formula preservation, and low-stock alerts.
          </Text>
        </View>

        {/* Option 1 (Recommended): Google Apps Script Webhook (Zero OAuth setup, works on all phones) */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="flash" size={18} color="#D97706" />
              <Text style={styles.cardTitle}>Live Google Sheet Sync</Text>
            </View>
            <TouchableOpacity onPress={() => setShowScriptGuide(!showScriptGuide)}>
              <Text style={styles.toggleGuideText}>
                {showScriptGuide ? 'Hide Guide' : 'Setup Guide'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.cardHelp}>
            Connect via Google Apps Script Web App for 100% reliable read & write sync without Google Cloud developer approvals.
          </Text>

          {showScriptGuide && (
            <View style={styles.guideBox}>
              <Text style={styles.guideStep}>1. Open your Google Sheet → Extensions → Apps Script</Text>
              <Text style={styles.guideStep}>2. Tap below to copy the bridge script, paste & save it</Text>
              <TouchableOpacity style={styles.copyScriptBtn} onPress={handleCopyScript}>
                <Ionicons name="copy-outline" size={16} color={Colors.primary} />
                <Text style={styles.copyScriptBtnText}>Copy 1-Click Apps Script Code</Text>
              </TouchableOpacity>
              <Text style={styles.guideStep}>
                3. Click Deploy → New deployment → Web app (Execute as: <Text style={styles.boldText}>Me</Text>, Access: <Text style={styles.boldText}>Anyone</Text>)
              </Text>
              <Text style={styles.guideStep}>4. Copy the Web App URL and paste below!</Text>
            </View>
          )}

          <View style={[styles.cardHeaderRow, { marginTop: 12 }]}>
            <Text style={styles.inputSubLabel}>Apps Script Web App URL</Text>
            <TouchableOpacity style={styles.pasteButton} onPress={() => handlePasteClipboard('script')}>
              <Ionicons name="clipboard-outline" size={14} color={Colors.primary} />
              <Text style={styles.pasteButtonText}>Paste</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.input}
            placeholder="https://script.google.com/macros/s/.../exec"
            value={scriptUrlInput}
            onChangeText={setScriptUrlInput}
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={Colors.textMuted}
          />
        </View>

        {/* Option 2: Google Sheet URL / ID */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>Google Spreadsheet Link</Text>
            <TouchableOpacity style={styles.pasteButton} onPress={() => handlePasteClipboard('sheet')}>
              <Ionicons name="clipboard-outline" size={14} color={Colors.primary} />
              <Text style={styles.pasteButtonText}>Paste</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.cardHelp}>
            Paste your shared Google Sheet link (e.g. docs.google.com/spreadsheets/d/...)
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
          <Text style={[styles.inputSubLabel, { marginTop: 14 }]}>Sheet Label</Text>
          <TextInput
            style={[styles.input, { marginTop: 4 }]}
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
              (!sheetInput.trim() && !scriptUrlInput.trim()) || isVerifying ? styles.btnDisabled : null,
            ]}
            onPress={handleVerifyAndConnect}
            disabled={(!sheetInput.trim() && !scriptUrlInput.trim()) || isVerifying}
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

        {/* Option 3: Optional Google OAuth Sign-In */}
        <View style={styles.card}>
          <TouchableOpacity
            style={styles.cardHeaderRow}
            onPress={() => setShowOAuthSetup(!showOAuthSetup)}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="logo-google" size={18} color={Colors.textSecondary} />
              <Text style={styles.cardTitle}>Google OAuth 2.0 (Optional)</Text>
            </View>
            <Ionicons
              name={showOAuthSetup ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={Colors.textMuted}
            />
          </TouchableOpacity>

          {showOAuthSetup && (
            <View style={{ marginTop: 10 }}>
              <Text style={styles.cardHelp}>
                If using Google Cloud OAuth, paste your Web Client ID below and sign in.
              </Text>

              <View style={styles.rowInline}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  placeholder="xxxx.apps.googleusercontent.com"
                  value={customClientId}
                  onChangeText={setCustomClientId}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholderTextColor={Colors.textMuted}
                />
                <TouchableOpacity style={styles.saveClientBtn} onPress={handleSaveClientId}>
                  <Text style={styles.saveClientBtnText}>Save</Text>
                </TouchableOpacity>
              </View>

              {userAccount ? (
                <View style={styles.accountRow}>
                  <Ionicons name="person-circle" size={32} color={Colors.primary} />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={styles.accountName}>{userAccount.name}</Text>
                    <Text style={styles.accountEmail}>{userAccount.email}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={async () => {
                      await AuthService.signOut();
                      setUserAccount(null);
                    }}
                  >
                    <Text style={styles.switchAccountText}>Sign Out</Text>
                  </TouchableOpacity>
                </View>
              ) : (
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
              )}
            </View>
          )}
        </View>

        {/* Demo / Sandbox Mode Shortcut */}
        <View style={styles.demoCard}>
          <Text style={styles.demoTitle}>Want to test without connecting right now?</Text>
          <Text style={styles.demoSubtitle}>
            Explore with pre-loaded mock kitchen data matching your exact spreadsheet schema.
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
    marginBottom: Spacing.xxl,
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
    paddingHorizontal: Spacing.md,
    lineHeight: 20,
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
    shadowRadius: 6,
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
  toggleGuideText: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.semibold,
    color: Colors.primary,
  },
  cardHelp: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    marginBottom: Spacing.sm,
    lineHeight: 18,
  },
  guideBox: {
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginVertical: Spacing.xs,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    gap: 6,
  },
  guideStep: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textPrimary,
    lineHeight: 18,
  },
  boldText: {
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primary,
  },
  copyScriptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primaryTint,
    borderRadius: BorderRadius.sm,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginVertical: 4,
  },
  copyScriptBtnText: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primary,
  },
  inputSubLabel: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.semibold,
    color: Colors.textSecondary,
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
    backgroundColor: '#FFF5F5',
  },
  idPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.optimalBg,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.sm,
    marginTop: 6,
  },
  idPreviewText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.optimalText,
    fontWeight: Typography.fontWeights.medium,
    flex: 1,
  },
  pasteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: Colors.primaryTint,
    borderRadius: BorderRadius.sm,
  },
  pasteButtonText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.primary,
    fontWeight: Typography.fontWeights.semibold,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFF0F0',
    padding: Spacing.sm,
    borderRadius: BorderRadius.sm,
    marginTop: Spacing.sm,
  },
  errorText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.dangerText,
    flex: 1,
    lineHeight: 16,
  },
  connectButton: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.md,
  },
  connectButtonText: {
    color: Colors.textLight,
    fontSize: Typography.fontSizes.md,
    fontWeight: Typography.fontWeights.bold,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  rowInline: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  saveClientBtn: {
    backgroundColor: Colors.primaryTint,
    borderRadius: BorderRadius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  saveClientBtnText: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primary,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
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
    color: Colors.dangerText,
    fontWeight: Typography.fontWeights.semibold,
  },
  googleButton: {
    backgroundColor: '#4285F4',
    borderRadius: BorderRadius.md,
    paddingVertical: 10,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  googleButtonText: {
    color: '#FFFFFF',
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.semibold,
  },
  demoCard: {
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: Spacing.xl,
  },
  demoTitle: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  demoSubtitle: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.md,
    lineHeight: 18,
  },
  demoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primaryTint,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: BorderRadius.md,
  },
  demoButtonText: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primary,
  },
});
