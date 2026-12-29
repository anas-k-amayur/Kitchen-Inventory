# Kitchen Inventory

Keep track of what’s in your kitchen, what’s running low, and how much to buy next. Kitchen Inventory is a React Native app built with Expo and TypeScript. Households can share stock through a Google Sheets workbook and keep working offline after the first sync.

## Features

- **Dashboard** shows total stock items and counts for items within range, below minimum, and above maximum.
- **Inventory** supports up to 100 items per category. Set stock limits, adjust quantities, and move items between categories with their purchase history. For an existing workbook, [update the sync script](SETUP.md#update-an-existing-connection) to enable larger categories.
- **Restock** shows Emergency items first, skips items marked Not Required, and counts each **Buy Any One** substitute group once. It shows how much to buy for each alternative and records what you actually bought.
- **Price history** records the date, quantity, buying unit, total price, and store for each purchase. See the latest price and quantity-weighted averages per buying unit.
- **Shared stock** syncs to a Google Sheet through a private connection link. Offline edits are saved on the device and queued for sync.

## Run locally

Install Node.js and npm. For Android, set up the JDK and Android SDK using the [local build instructions](SETUP.md#option-2-local-gradle-build-requires-java-jdk-17--android-sdk). Run these commands with an Android device connected or an emulator running.

```sh
npm install
npm run android
```

The Android command generates the native project on a fresh checkout. Choose **Explore Demo** on the connection screen to try the app with sample inventory. On macOS with Xcode, use `npm run ios` for an iOS build.

## Connect Google Sheets

Use an existing workbook with the layout described in the [setup guide](SETUP.md#connect-a-shared-kitchen-workbook). The workbook owner deploys the bundled Apps Script and generates the private connection link. Open the app and paste that link to download the inventory.

## Android home-screen widget

Open the app once to load inventory, then long-press an empty area of the Android home screen and select **Widgets → Kitchen Inventory**. Tap **Dashboard**, **Inventory**, or **Restock** to switch between read-only cards backed by saved data.

## Verify and build

```sh
npm run type-check
npm test -- --runInBand
node --test apps-script/server.test.mjs
```

See the [Android APK build instructions](SETUP.md#building-the-android-apk) for the EAS and local Gradle options. On a fresh checkout, run `npx expo prebuild --platform android` before using Gradle directly.
