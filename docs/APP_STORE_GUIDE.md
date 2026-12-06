# iOS Development & Free App Store Publishing Guide (From Windows)

Because Xcode only runs on macOS, SwipeClean is built with **Expo (React Native + TypeScript) + a custom Swift native PhotoKit module** and uses **Expo Application Services (EAS)** so you can build, sign, test on your iPhone, and publish to the iOS App Store directly from Windows — **no Mac required**.

---

## 1. Quick Local Preview on Windows (No Apple Account Needed)

You can test the full UI, swipe gestures, video playback, simulated iCloud download progress, sorting, undo, and batch trash review right in your Windows browser:

```powershell
npm.cmd run web
```

Keyboard shortcuts on Web:
- `←` (Left Arrow) — Stage for Trash
- `→` (Right Arrow) — Keep
- `Z` or `Backspace` — Go Back / Undo

---

## 2. Testing on Your Real iPhone From Windows

### Option A: Fast Preview with Expo Go (Free, 2 minutes)
1. Install **Expo Go** from the iOS App Store on your iPhone.
2. On Windows, run:
   ```powershell
   npx.cmd expo start --tunnel
   ```
3. Scan the QR code with your iPhone Camera.
4. *Note:* Expo Go uses the standard `expo-media-library` fallback (estimated file sizes, no live iCloud download percentage bar). For **exact PhotoKit byte sizes and live iCloud download progress**, use **Option B** below!

### Option B: Full Native iOS Development Build via EAS Cloud (Recommended — Free EAS Tier)
1. Create a free Expo account at https://expo.dev and log in:
   ```powershell
   npx.cmd eas-cli@latest login
   ```
2. Link this project to EAS:
   ```powershell
   npx.cmd eas-cli@latest init
   ```
3. Enroll in the **Apple Developer Program** (\$99/year — required by Apple for installing custom builds on physical iPhones via Ad Hoc/TestFlight and publishing free apps to the App Store): https://developer.apple.com/programs/
4. Register your iPhone UDID with EAS:
   ```powershell
   npx.cmd eas-cli@latest device:create
   ```
5. Build the native iOS Development Build in the cloud (compiles our custom Swift `PhotoCleanerNativeModule` on Apple Silicon macOS runners):
   ```powershell
   npm.cmd run build:ios:dev
   ```
6. Install the build on your iPhone using the QR link EAS prints when the build finishes, then start the dev server (`npx.cmd expo start --dev-client --tunnel`).

---

## 3. Publishing Free on the iOS App Store (From Windows)

### Prerequisites
- Enrolled Apple Developer Account (\$99/year — required by Apple even for free apps).
- Unique Bundle Identifier in `app.json` (currently `com.eddy98.swipeclean` — change if needed).

### Step-by-Step Release Checklist
1. **Create the App Record in App Store Connect** (https://appstoreconnect.apple.com):
   - Click **Apps → + → New App**
   - Platform: **iOS**
   - Name: **SwipeClean** (or your preferred unique name)
   - Bundle ID: `com.eddy98.swipeclean`
   - SKU: `swipeclean-ios-001`
   - Pricing & Availability: Set Price to **Free (\$0.00)** across all territories.
2. **Add App Store Metadata**:
   - **Privacy Policy URL**: Point to your public GitHub file (`https://github.com/<your-username>/mobile-memory-photos/blob/main/docs/PRIVACY_POLICY.md`) or enable GitHub Pages.
   - **App Privacy ("Nutrition Labels")**: Select **"No, we do not collect data from this app."** (matches our `PrivacyInfo.xcprivacy` manifest!).
   - **Category**: Utilities (Primary), Photo & Video (Secondary).
   - **Age Rating**: 4+.
   - **App Review Notes**:
     > "SwipeClean accesses the user's photo library strictly on-device to display photos and videos, calculate exact storage sizes, download iCloud previews when requested, and perform batch deletion only after the user reviews their staged trash bin and confirms the iOS system deletion prompt. A Demo Mode is also available on the onboarding screen."
3. **Fill in `eas.json` Submit IDs**:
   - Set `submit.production.ios.ascAppId` (the numeric Apple ID shown under App Information in App Store Connect) and `submit.production.ios.appleTeamId` (your 10-character Team ID from developer.apple.com).
4. **Build Production `.ipa` in EAS Cloud**:
   ```powershell
   npm.cmd run build:ios:prod
   ```
5. **Submit Directly to App Store Connect / TestFlight**:
   ```powershell
   npm.cmd run submit:ios
   ```
6. **Upload Screenshots & Submit for Apple Review**:
   - Test via TestFlight on your iPhone first!
   - Take screenshots on your iPhone (6.9" / 6.7" display size) of:
     1. Main Tinder-style swipe card with memory counter
     2. Video playback & iCloud download progress pill
     3. Sort & Filter sheet (Newest, Oldest, Largest, Shuffle)
     4. Review Trash Bin before batch deletion
   - Attach the build in App Store Connect and click **Add for Review**!
