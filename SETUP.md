# Home Kitchen Inventory Mobile App (Google Sheets Sync)

An Android and iOS app built with React Native, Expo, and TypeScript. Household members can check stock, adjust quantities, and see what needs restocking. The app syncs with a shared Google Sheets kitchen workbook.

---

## Connect a shared kitchen workbook

The app expects a workbook with a `Dashboard` tab, category tabs, and a `Category Template` tab for adding categories. Use an existing kitchen workbook with this layout.

| Range | Contents |
| --- | --- |
| `Dashboard!A10:H19` | Category names and summary cells, with up to 10 categories |
| `Dashboard!B20:E20` | Total tracked, optimal, below minimum, and above maximum |
| `Dashboard!A45:H56` | Workbook restock formulas |
| Category template `A7:E18` | Name, unit, maximum, minimum, and available stock |
| Category template `F7:I18` and row 19 | Existing formulas and category totals |

Each category supports **100 items**. Keep the original 12-row template. The first time you sync an item beyond row 18, the script expands that category to rows 7–106, fills down the formulas in F:I and moves the totals to row 107. It leaves the template and other categories unchanged. The app calculates its counts and restock list from all items. If you use custom Dashboard formulas with fixed ranges in text (such as `INDIRECT`), check those ranges after expansion.

### Set up the connection as the spreadsheet owner

1. Keep the workbook's general sharing access **Restricted**. In the workbook, open **Extensions**, then **Apps Script**.
2. Replace `Code.gs` with [apps-script/Code.gs](apps-script/Code.gs). Add an HTML file named `Connection` and paste [apps-script/Connection.html](apps-script/Connection.html).
3. In Apps Script **Project Settings**, enable **Show "appsscript.json" manifest file in editor**, then copy [apps-script/appsscript.json](apps-script/appsscript.json) into the manifest. This enables the advanced Sheets service. If you use an explicitly linked standard Google Cloud project, enable the Google Sheets API for that project.
4. Deploy as a **Web app**, with **Execute as** set to **Me** and **Who has access** set to **Anyone**. Authorize with the workbook owner's account and copy the web app URL ending in `/exec`. The deployment requires an account that permits this web app access setting.
5. Reload the workbook and choose **Manage connection** from the **Kitchen Inventory** menu. Paste the deployment URL and generate a private link. Share the entire link, including the part after `#`, with trusted household members. The link grants app access to read and edit that workbook's inventory.
6. In the mobile app, paste the full link and select **Connect**. The first connection downloads the workbook. To rotate or revoke access, use **Manage connection** in the sheet. To replace a link on a phone, open **Settings** and select **Change Connection**.

If you used the previous webhook or Google sign-in setup, connect again with a private link. For an existing public webhook, update the deployment to the new script version or archive the old deployment if you create a replacement. Check for any additional old deployments and archive those too.

### Update an existing connection

Replace the existing script's `Code.gs` with the [updated Code.gs](apps-script/Code.gs). In **Deploy**, select **Manage deployments**, edit the current web app deployment, select **New version**, and deploy. This keeps your private connection link valid. Update the app on each device and pull to refresh before adding a 13th item. Older app versions only display the first 12 items per category.

### Purchase history and category moves

Open an item's editor and scroll to **Price history**. Choose **Record purchase**, enter the purchase date, quantity bought, buying unit, total price paid, and store or place, then save. The date defaults to today and accepts `YYYY-MM-DD`. The buying unit starts with the inventory unit, and you can change it. For example, track stock in pieces and record a purchase in kilograms. Tap **Edit** on a purchase to correct its details, including its buying unit. Tap its wastebasket and confirm to remove it from the history.

Each entry shows its price per buying unit. For example, 1,000 paid for 5 L is 200 per L. The inventory card shows the latest purchase and its price per buying unit. The history calculates a separate quantity-weighted average for each buying unit. A purchase entry tracks spending while the stock controls manage the quantity on hand.

The first synced purchase creates a **Purchase History** tab in the same workbook. Purchase entries wait in the device's sync queue when offline. If a separate tab in your workbook already uses that name, rename the existing tab before recording a purchase. When you delete an item in the app, its historical purchases remain in the sheet for reference.

To move an item, open **Edit Item**, pick a different category with an available slot, and tap **Save Changes**. The item and its linked purchase history move together. When offline, the app queues the move and syncs it after reconnecting.

### Restock priorities and substitute groups

Existing items start at **Normal** and restock independently. In **Add/Edit Item**, choose a priority and an optional substitute group. Open **Restock → Manage Groups** to create, rename, or delete groups and change which items belong to them.

In the Restock checklist, open a **Buy Any One** card and choose **Restock** beside the item you bought. Enter the receipt details and the quantity added in the item's inventory unit. The group clears when an eligible alternative reaches its minimum. A partial restock can leave the group active.

The first synced custom restock setting creates the hidden, protected `_stock_list_restock_plan` tab in the workbook. Leave that tab intact. The app keeps existing formulas and purchase history and saves offline restock changes in the same queue as other stock edits. Workbook formulas still report physical stock levels. The app, its Android widget, and reminders calculate shopping requirements using the restock settings.

### Edits, retries, and conflicts

- After the first download, the app opens its saved inventory offline. Edits are written to the device immediately and show **Changes saved on this device** while the app waits to sync. Sync retries while the app is open and when it returns to the foreground. Pending edits survive restarts.
- If the workbook changed after this device downloaded it, sync pauses and keeps your local edits. Use **Copy Local Edits** to copy the inventory and pending changes as JSON. **Use Shared Sheet** archives your local edits and loads the latest workbook. **Copy Archived Local Edits** in Settings retrieves the archived copy so you can reapply changes as needed.
- Edits made through the app are checked and committed together under a server-side lock. Google Sheets edits already visible at the start of a save trigger a conflict. For consistent handling when people are editing at the same time, make stock changes through the app. A direct edit in the Sheets interface can bypass the app's lock.
- The script adds a hidden sync receipts tab for safe retries. Leave this tab intact. The app writes stock to column `E`, edits or clears item data in `A:E`, and links new category tabs in `Dashboard!A10:A19`.

### Run the mobile app

Install dependencies with `npm install`, then run `npm start` to launch Expo. Use **Android** or **iOS** to try the app on a device. **Explore in Demo Mode** opens the built-in inventory without a Google Sheet.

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

## Verification

```bash
npm test -- --runInBand
npm run type-check
node --test apps-script/server.test.mjs
```

To verify a deployment, connect two devices to a private test workbook. Save an offline stock adjustment, close and reopen the app, then reconnect and confirm the adjustment appears once. Edit the same starting inventory on both devices and confirm the second device keeps its local changes when the shared revision advances. Revoke the connection link and verify that the existing devices lose access to shared updates while retaining their saved copies.

Record a backdated purchase using a different buying unit from the item's inventory unit. Confirm its date and price per buying unit. Edit the purchase, refresh the second device, and verify that both devices and the workbook show the corrected entry. Delete the entry in the app, refresh the second device, and confirm that the purchase disappears from both devices and the workbook.

Move an item with purchases into a different category. Refresh the second device and verify that the item appears in the new category with the same purchase history.
