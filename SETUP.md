# Home Kitchen Inventory Mobile App (Google Sheets Sync)

A clean, mobile-first cross-platform application built with **React Native (Expo + TypeScript)** that dynamically connects to any user-provided shared Google Sheet for tracking home kitchen food supplies. It allows family members to rapidly check inventory, perform 1-tap stock updates with smart steppers, receive low-stock & overstock alerts, and auto-sync grocery shopping lists.

---

## Key Features & Spreadsheet Schema Guarantees

1. **No Hardcoded Links**:
   - Paste any Google Sheet URL or raw Spreadsheet ID directly in-app.
   - Automatically extracts the spreadsheet ID via regex (`/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/`).
   - Verifies existence of the `Dashboard` tab and checks for Editor access before saving.
   - Switch between multiple saved sheets (e.g. *Home Kitchen*, *Vacation Home*).
   - Copy & share sheet links with family members in one tap.

2. **Strict Formula & Structure Protection**:
   - **Dashboard Tab**:
     - KPIs synced from `Dashboard!B20:E20` (Total Tracked, Optimal, Below Min, Above Max).
     - Category Health table in `Dashboard!A10:H19` (Rows 17:19 reserved for new category expansion slots).
     - Low Stock Restock list in `Dashboard!A45:H56`.
     - Columns `J:K` (hidden helper formulas) are strictly protected and never touched.
   - **Category Tabs** (`Spices`, `Vegetables`, `Fruits`, `Grains`, `Dairy`, `Canned Goods`, `Other` + custom):
     - Headers in Row 6.
     - Editable items in `A7:E18` (Item Name, Unit, Max Limit, Min Limit, Current Available Stock).
     - Formula columns `F7:I18` (Stock Status, Restock/Excess Qty, % of Max Stock, LowIdx) and Row 19 summary row are **READ-ONLY** and preserved.
     - Fast 1-tap stock updates write strictly to Column E (`{Category}!E{RowIndex}`).
   - **Add Category**:
     - Uses Google Sheets API `duplicateSheet` batchUpdate to duplicate the `Category Template` tab, renames it, and links the tab name to the next empty row in `Dashboard!A10:A19`.

3. **Smart Stepper & Mobile UX**:
   - Adaptive step sizes:
     - `0.5` for `kg`, `L`, `dozen`
     - `50` for `g`, `ml`
     - `1` for `pcs`, `packs`, `cans`, `jars`, `bottles`, `bunches`, `loaves`, or custom text
   - Tap any number to type exact values in a modal dialog.
   - Optimistic UI updates with instant local feedback and background sync.

4. **Notifications & Offline Resilience**:
   - Instant local notification when any stock drops below its Minimum Limit or exceeds its Maximum Limit.
   - Configurable Daily Restock Digest (default 9:00 AM) checking low items in the background.
   - Full offline snapshot cached in `AsyncStorage` with queued offline mutations.
   - Built-in **Demo Mode** for immediate evaluation without requiring Google Cloud credentials upfront.

---

## Step-by-Step Setup Guide

### 1. Prerequisites
- **Node.js** (v18 or higher recommended; v24 supported)
- **npm** or **yarn**
- **Expo Go** app on your iOS or Android phone (or simulator/emulator)

### 2. Install Dependencies
```bash
npm install
```

### 3. Create Google Cloud Project & Enable Google Sheets API
1. Visit the [Google Cloud Console](https://console.cloud.google.com/).
2. Click the project dropdown at the top and click **New Project** (e.g. `Kitchen Inventory App`).
3. In the sidebar, go to **APIs & Services** > **Library**.
4. Search for **Google Sheets API** and click **Enable**.
5. (Optional but recommended) Search for **Google Drive API** and click **Enable** (used to verify Editor permissions).

### 4. Configure OAuth Consent Screen & Credentials
1. Go to **APIs & Services** > **OAuth consent screen**.
2. Select **External** and click **Create**.
3. Fill in:
   - App name: `Kitchen Inventory`
   - User support email: your email
   - Developer contact email: your email
4. In **Scopes**, click **Add or Remove Scopes** and add:
   - `https://www.googleapis.com/auth/spreadsheets`
   - `openid`, `email`, `profile`
5. In **Test Users**, add your Google email address and any family member Google accounts who will use the app.
6. Go to **APIs & Services** > **Credentials** > **Create Credentials** > **OAuth client ID**:
   - **Web application**:
     - Name: `Kitchen Inventory Web / Expo AuthSession`
     - Authorized redirect URIs:
       - `https://auth.expo.io/@your-expo-username/kitchen-inventory`
       - `kitcheninventory://oauthredirect`
       - `http://localhost:8081`
   - Copy the generated **Client ID**.

### 5. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```
Fill in your Google OAuth Client ID:
```env
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=your-google-web-client-id.apps.googleusercontent.com
```

### 6. Launch the App via Expo
Start the development server:
```bash
npm start
```
- Press `a` to run on Android emulator.
- Press `i` to run on iOS simulator.
- Press `w` to open in your web browser.
- Or scan the QR code with the **Expo Go** app on your physical mobile phone.

### 7. Connect Your Kitchen Google Sheet in App
1. When the app launches, sign in with your Google account (or tap **Explore in Demo Mode** to test immediately with built-in mock data).
2. Paste your shared Google Sheet URL (e.g. `https://docs.google.com/spreadsheets/d/.../edit`) or raw Spreadsheet ID.
3. Tap **Verify & Connect Sheet**.
4. The app verifies the `Dashboard` tab, validates permissions, extracts the sheet title, and navigates directly to your live inventory!

---

## Building the Android APK

The project is fully preconfigured for standalone `.apk` builds:

### Option 1: EAS Cloud Build (Recommended — No Android Studio or Java required)

EAS Build compiles the `.apk` on Expo's cloud servers and gives you a direct download link / QR code to install on any Android device:

1. Log in to your free Expo account:
   ```bash
   npx eas-cli login
   ```
2. Run the APK build command:
   ```bash
   npx eas-cli build -p android --profile preview
   ```
3. Once completed (usually 5–10 minutes), EAS provides a URL to download your standalone `app-preview.apk`.

*(Configuration is already set in `eas.json` with `"buildType": "apk"`)*

---

### Option 2: Local Gradle Build (Requires Java JDK 17 & Android SDK)

The native Android project has been generated in `android/`:

1. Ensure **Java JDK 17** and **Android SDK** are installed and environment variables are set:
   - `JAVA_HOME=C:\Program Files\Eclipse Adoptium\jdk-17...`
   - `ANDROID_HOME=C:\Users\<username>\AppData\Local\Android\Sdk`
2. Build the Debug or Release APK:
   ```bash
   cd android
   ./gradlew assembleDebug
   ```
   Or for Release:
   ```bash
   ./gradlew assembleRelease
   ```
3. Your compiled `.apk` will be generated at:
   `android/app/build/outputs/apk/debug/app-debug.apk` (or `app-release.apk`).

---

## Running Unit Tests & Type-Checking

Run all unit tests (URL parser, row mapper, stock status calculations, and smart steppers):
```bash
npm test
```
*Result: 33 tests passing across 4 test suites with 100% assertions satisfied.*

Run TypeScript compiler check (zero errors):
```bash
npm run type-check
```

---

## Project Structure

```
Stock list/
├── __tests__/                     # Unit test suites
│   ├── sheetUrlParser.test.ts     # URL regex & ID extraction tests
│   ├── statusCalculator.test.ts   # Stock status, restock qty & health tests
│   ├── rowMapper.test.ts          # Schema rows 7-18, KPIs & dashboard parser tests
│   └── smartStepper.test.ts       # Adaptive step size & float precision tests
├── assets/                        # App icons and splash assets
├── components/                    # Reusable mobile UI components
│   ├── Header.tsx                 # Top bar with sheet label, sync status & settings
│   ├── KpiCard.tsx                # Dashboard KPI summary cards
│   ├── CategoryHealthCard.tsx     # Category health summary with status badges
│   ├── ItemStockCard.tsx          # Item card with steppers & progress bar
│   ├── ProgressBar.tsx            # Min/Max stock level bar
│   ├── QuickEditStockModal.tsx    # Tap-number exact numeric input modal
│   └── StatusBadge.tsx            # Color-coded status badges (Optimal, Low, Over)
├── constants/
│   ├── mockData.ts                # Initial mock spreadsheet data matching exact schema
│   ├── theme.ts                   # Sage green color palette & typography
│   └── units.ts                   # Standard kitchen measurement units & step sizes
├── modals/
│   ├── AddCategoryModal.tsx       # Duplicate Category Template tab flow
│   └── AddEditItemModal.tsx       # Add/Edit item (Cols A:E write-back)
├── screens/
│   ├── ConnectSheetScreen.tsx     # Onboarding & dynamic sheet link setup
│   ├── DashboardScreen.tsx        # KPI overview & category health list
│   ├── InventoryScreen.tsx        # Category tabs, search, filters & quick steppers
│   ├── ShoppingListScreen.tsx     # Below Min checklist & Mark Restocked flow
│   └── SettingsScreen.tsx         # Sheet switcher, link sharing & notifications
├── services/
│   ├── auth.ts                    # Google OAuth 2.0 AuthSession & Demo Mode
│   ├── googleSheets.ts            # Dynamic Google Sheets API service
│   ├── notifications.ts           # Expo notifications & background fetch task
│   └── storage.ts                 # AsyncStorage offline snapshot & queued mutations
├── types/
│   └── index.ts                   # Core TypeScript data contracts
├── utils/
│   ├── rowMapper.ts               # Spreadsheet schema mapping & capacity calculations
│   ├── sheetUrlParser.ts          # Regex parser for Google Sheets links
│   ├── smartStepper.ts            # Unit-aware stepper logic & precision
│   └── statusCalculator.ts        # Status formulas & restock math
├── App.tsx                        # Main application container & bottom tab bar
├── app.json                       # Expo configuration
├── babel.config.js                # Babel configuration
├── jest.config.js                 # Jest unit testing configuration
├── package.json                   # Dependencies and scripts
├── tsconfig.json                  # TypeScript configuration
└── SETUP.md                       # Comprehensive setup guide
```
