import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import { UserAccount } from '../types';
import { StorageService } from './storage';
import { sheetsService } from './googleSheets';

WebBrowser.maybeCompleteAuthSession();

export const GOOGLE_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.readonly',
];

// Default / fallback client IDs (User can configure in .env or app.json)
export const OAUTH_CONFIG = {
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '',
  iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '',
  androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || '',
};

export const AuthService = {
  /**
   * Initializes auth state from storage
   */
  async init(): Promise<UserAccount | null> {
    const account = await StorageService.getUserAccount();
    if (account?.accessToken) {
      sheetsService.setAccessToken(account.accessToken);
    }
    return account;
  },

  /**
   * Starts Google Sign In flow using AuthSession
   */
  async signInWithGoogle(): Promise<{ success: boolean; account?: UserAccount; error?: string }> {
    try {
      const redirectUri = AuthSession.makeRedirectUri({
        scheme: 'kitcheninventory',
        path: 'oauthredirect',
      });

      const settings = await StorageService.getUserSettings();
      const configuredClientId =
        settings.customGoogleClientId?.trim() ||
        OAUTH_CONFIG.webClientId ||
        OAUTH_CONFIG.androidClientId;

      if (!configuredClientId || configuredClientId.includes('YOUR_GOOGLE_CLIENT_ID')) {
        return {
          success: false,
          error:
            'Google OAuth Web Client ID is required. Please enter your Google Client ID in the app setup, or use the 1-minute Google Apps Script Webhook (no Google Cloud setup needed).',
        };
      }

      const clientId = configuredClientId;

      // Build OAuth Request
      const discovery = {
        authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenEndpoint: 'https://oauth2.googleapis.com/token',
        revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
      };

      const request = new AuthSession.AuthRequest({
        clientId,
        redirectUri,
        scopes: GOOGLE_SCOPES,
        responseType: AuthSession.ResponseType.Token,
        prompt: AuthSession.Prompt.SelectAccount,
      });

      const result = await request.promptAsync(discovery);

      if (result.type === 'success' && result.params.access_token) {
        const accessToken = result.params.access_token;
        sheetsService.setAccessToken(accessToken);

        // Fetch user profile info
        let userInfo = { email: 'family.member@gmail.com', name: 'Kitchen Chef' };
        try {
          const userRes = await fetch('https://www.googleapis.com/userinfo/v2/me', {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (userRes.ok) {
            userInfo = await userRes.json();
          }
        } catch {
          // Fallback to generic info
        }

        const account: UserAccount = {
          email: userInfo.email,
          name: userInfo.name,
          accessToken,
          expiresAt: Date.now() + 3600 * 1000,
        };

        await StorageService.saveUserAccount(account);
        return { success: true, account };
      }

      if (result.type === 'cancel' || result.type === 'dismiss') {
        return { success: false, error: 'Sign-in was cancelled.' };
      }

      return { success: false, error: 'Failed to authenticate with Google.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Authentication error.' };
    }
  },

  /**
   * Quick Demo / Guest Mode sign in (bypasses OAuth for immediate UI exploration)
   */
  async signInDemoMode(): Promise<UserAccount> {
    const demoAccount: UserAccount = {
      email: 'demo.chef@kitchen.local',
      name: 'Family Kitchen Chef',
      photoUrl: undefined,
      accessToken: null,
    };
    await StorageService.saveUserAccount(demoAccount);
    await StorageService.saveUserSettings({ isDemoMode: true });
    sheetsService.setAccessToken(null);
    return demoAccount;
  },

  /**
   * Sign out
   */
  async signOut(): Promise<void> {
    await StorageService.saveUserAccount(null);
    await StorageService.saveUserSettings({ isDemoMode: false });
    sheetsService.setAccessToken(null);
  },
};
