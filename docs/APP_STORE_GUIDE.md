# Complete Step-by-Step Guide: Publishing SwipeClean to the iOS App Store (From Windows)

SwipeClean is built with **Expo (React Native + TypeScript) + a custom Swift native PhotoKit module** (`modules/photo-cleaner-native/`). Using **Expo Application Services (EAS)** cloud macOS builders, you can compile, sign, TestFlight-test, and publish SwipeClean to the Apple App Store completely from your **Windows PC — no Mac required**.

> **Target Platform:** iPhone-only (`"supportsTablet": false` in `app.json`) so you only need iPhone screenshots for v1.0.0.  
> **Bundle Identifier:** `com.eddy98.swipeclean`  
> **GitHub Repository:** `https://github.com/Eddy98/mobile-memory-photos`

---

## Before You Start: Accounts Needed

1. **Apple Developer Program Membership (\$99/year)**
   - Enroll at https://developer.apple.com/programs/enroll/ (or via the **Apple Developer** app on your iPhone — enrolling from the iPhone app is usually faster!).
   - Sign in with your Apple ID (make sure Two-Factor Authentication is enabled).
   - Enroll as an **Individual** (unless you own a registered LLC/Corp with a D-U-N-S number).
   - **Wait for approval:** Apple usually approves enrollment within **1–48 hours** and emails you when your membership is active.
2. **Free Expo Account (\$0)**
   - Create an account at https://expo.dev/signup (the Free plan includes 30 cloud builds/month — plenty for SwipeClean).

---

## Phase 1: Log In & Link Your Project to EAS (Windows PowerShell)

Open PowerShell inside `c:\Users\eduar\dev\mobile-memory-photos` (always use `npx.cmd` / `npm.cmd` on Windows PowerShell).

1. **Log in to your Expo account:**
   ```powershell
   npx.cmd eas-cli@latest login
   ```
2. **Verify you are logged in:**
   ```powershell
   npx.cmd eas-cli@latest whoami
   ```
3. **Link this project to EAS:**
   ```powershell
   npx.cmd eas-cli@latest init
   ```
   - Press `Y` when asked to create an EAS project (`@<your-expo-username>/swipeclean-photo-cleaner`).
   - This adds `extra.eas.projectId` to `app.json`. Commit and push that change to GitHub:
     ```powershell
     git add app.json
     git commit -m "chore(eas): link EAS project ID"
     git push origin main
     ```

---

## Phase 2: Publish Your Public Privacy Policy & Support URLs

Apple requires a **publicly accessible Privacy Policy URL** and **Support URL** on your App Store listing. Make sure your GitHub repository `Eddy98/mobile-memory-photos` is **Public** (or enable GitHub Pages on `docs/`).

- **Privacy Policy URL (already written in `docs/PRIVACY_POLICY.md`):**
  ```
  https://github.com/Eddy98/mobile-memory-photos/blob/main/docs/PRIVACY_POLICY.md
  ```
- **Support URL:**
  ```
  https://github.com/Eddy98/mobile-memory-photos/issues
  ```
- *(Optional cleaner URL)* In GitHub → **Settings → Pages → Source: Deploy from a branch (`main` / `docs`)** — GitHub will host your policy at `https://eddy98.github.io/mobile-memory-photos/PRIVACY_POLICY`.

---

## Phase 3: Register Bundle ID & Create App Record in App Store Connect

Once your Apple Developer membership is approved:

1. **Create the App Record:**
   - Go to https://appstoreconnect.apple.com → **Apps** → click **`+`** → **New App**.
   - **Platforms:** Check **iOS** only.
   - **Name:** `SwipeClean` *(if Apple says "SwipeClean" is already taken globally, pick a unique variant like `SwipeClean: Photo Cleaner` or `SwipeClean Photo Organizer`)*.
   - **Primary Language:** English (U.S.).
   - **Bundle ID:** Select `com.eddy98.swipeclean` *(if it isn't listed yet, click **"Register a new bundle ID on the Developer Portal"** → choose **App IDs → App** → Explicit Bundle ID: `com.eddy98.swipeclean`, Description: `SwipeClean`, then refresh App Store Connect)*.
   - **SKU:** `swipeclean-ios-001` (internal reference only, not shown to users).
   - **User Access:** Full Access.
   - Click **Create**.

2. **Set Pricing to Free (\$0.00):**
   - In the left sidebar → **Monetization → Pricing and Availability**.
   - Click **Add Pricing** → select **\$0.00 (Free)** → choose **All Countries or Regions** → **Save**.

3. **Save Your App Store Connect IDs (optional for one-command submits):**
   - In App Store Connect → **General → App Information**, note the numeric **Apple ID** (this is your `ascAppId`).
   - In https://developer.apple.com/account → **Membership details**, note your 10-character **Team ID** (`appleTeamId`).
   - *(You can leave `eas.json` as `{}` so EAS prompts interactively, or put `ascAppId` and `appleTeamId` into `eas.json` under `submit.production.ios` later.)*

---

## Phase 4: Build the Production iOS `.ipa` in EAS Cloud

Run a quick local check first:
```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
```

Now trigger your production iOS build on Expo's cloud Apple Silicon macOS runners:
```powershell
npm.cmd run build:ios:prod
```
*(Runs `npx eas-cli@latest build --platform ios --profile production`.)*

**What EAS will prompt you for (first time only):**
1. **Log in to your Apple account?** → Press **Yes (`Y`)**, enter your Apple ID email, password, and 6-digit 2FA code from your iPhone.
2. **Generate a new Apple Distribution Certificate?** → Press **Yes (`Y`)** (EAS automatically creates and securely stores your distribution certificate & App Store provisioning profile).
3. **Wait for the cloud build:** Takes ~10–18 minutes on EAS macOS servers. You'll get a live build log URL on `expo.dev`. It compiles:
   - The full React Native / Expo SDK 58 production bundle
   - Our custom Swift/Obj-C `PhotoCleanerNativeModule` (exact PhotoKit file sizes, live iCloud download progress, `PHCachingImageManager`, native Favorite & Share)
   - Our `PrivacyInfo.xcprivacy` privacy manifest

---

## Phase 5: Upload the Build to TestFlight / App Store Connect

As soon as the cloud build finishes with **Finished**, upload it straight from EAS Cloud to Apple:

```powershell
npm.cmd run submit:ios
```
*(Runs `npx eas-cli@latest submit --platform ios --profile production`.)*

**Prompts on first submit:**
1. Choose **Select a build from EAS** → pick your newly finished production build.
2. Sign in to your Apple ID if prompted → choose **Generate a new App Store Connect API Key** (`Yes`) so future submits require zero 2FA.
3. Wait **~10–15 minutes** for Apple to process the uploaded binary. Apple will email you when it finishes processing and appears in **App Store Connect → TestFlight**.

> **Export Compliance:** Already automated! Because `app.json` has `"ITSAppUsesNonExemptEncryption": false`, you won't have to answer Apple's encryption questionnaire on every upload.

---

## Phase 6: Test the Real Native Build via TestFlight on Your iPhone

**Always test on your own iPhone via TestFlight before clicking Submit for Review!**

1. Install Apple's free **TestFlight** app on your iPhone.
2. In **App Store Connect → TestFlight → Internal Testing**:
   - Click **`+`** to create an internal group (e.g., `My Testing`), check **"Enable automatic distribution"**, and add your own Apple ID email.
3. Open **TestFlight** on your iPhone → accept the invite → install **SwipeClean**.
4. **Verify these native-only features on your real iPhone library:**
   - [ ] Onboarding permission prompt appears cleanly and loads your full library.
   - [ ] Settings → Engine says **`Native iOS PhotoKit (Full iCloud + Exact Sizes)`**.
   - [ ] Exact file sizes show without `~` prefix (e.g. `4.2 MB` instead of `~4.2 MB`).
   - [ ] Swiping feels instant (zero lag, zero black flash, rapid swiping works).
   - [ ] Videos play smoothly, timeline scrubbing works without swiping the card, and Fullscreen `Done` exits cleanly.
   - [ ] Panoramas show the `PANORAMA` badge and `Pan Full Panorama` viewer works smoothly.
   - [ ] Info `(i)` card → **Favorite** toggles the heart in Apple Photos, and **Share** opens the iOS Share Sheet rapidly with the real filename.
   - [ ] Trash Bin → batch deletion triggers ONE single iOS confirmation prompt, followed by the **Storage Freed!** card with the **Recently Deleted** reminder and working buttons afterward.

---

## Phase 7: Take iPhone Screenshots (Required by Apple)

Because `"supportsTablet": false` is set, you only need **iPhone screenshots** (no iPad screenshots required!).

- **Required size:** **iPhone 6.9"** (`1320 × 2868 px` or `1290 × 2796 px`) or **iPhone 6.5"** (`1284 × 2778 px` or `1242 × 2688 px`). Taking screenshots directly on any modern iPhone (iPhone 14/15/16/17 Pro / Pro Max / Plus) produces valid resolution screenshots automatically!
- Take **4–6 clean screenshots** from your TestFlight build:
  1. Main swipe card showing an uncropped photo, live **Gained** counter, and Keep/Trash controls
  2. Video card showing playback scrubber & controls (or fullscreen video viewer)
  3. **Sort & Filter** sheet showing all 5 sort modes & media type counts
  4. **Panorama Viewer** inspecting a wide panorama
  5. **Review Trash Bin** showing staged items and total MB/GB to free
  6. **Storage Freed!** summary card with the **Recently Deleted** tip

*(Tip: Don't include sensitive personal photos in your public screenshots — you can also use **Settings → Try Demo Camera Roll** to take super clean sample screenshots!)*

---

## Phase 8: Fill Out App Store Connect & Submit for Review

In **App Store Connect → Distribution → iOS App → 1.0 Prepare for Submission**:

### 1. Upload Screenshots & Promotional Metadata
- **Screenshots:** Drag your 4–6 iPhone screenshots into the **iPhone 6.9" Display** (or **6.5" Display**) slot.
- **Subtitle (max 30 chars):**
  > `Fast, Private Photo Cleaner`
- **Promotional Text (optional, max 170 chars):**
  > `Reclaim gigabytes of iPhone storage in minutes. Swipe right to keep, left to stage for safe batch deletion — 100% free, private, and on-device.`
- **Description:**
  ```text
  SwipeClean makes cleaning up your iPhone camera roll fast, effortless, and completely stress-free.

  SWIPE TO SORT IN SECONDS
  • Swipe right to Keep, swipe left to stage for Trash.
  • Guided, skippable first-time tutorial gets you started in seconds.
  • Multi-step Undo lets you jump back anytime if you change your mind.
  • Full-frame uncropped photo viewing plus an interactive Pan & Zoom Panorama Viewer.
  • Built-in video playback with timeline scrubbing, skip controls, and fullscreen mode.

  DUPLICATE & REPEATED PHOTO CLEANER
  • Automatically groups exact photo copies, rapid burst retakes, and visually identical duplicates (on-device Deep Visual Scan).
  • Smart Best-Shot picker lets you keep the sharpest photo and trash repeats in one tap — or trash the entire set together if none are worth keeping.

  SAFE BATCH DELETION — ZERO ACCIDENTS
  • Swiping left never deletes immediately. Items collect in your Review Trash Bin until you're ready to delete them all in one single iOS confirmation prompt.
  • Watch your live storage savings grow in real time, both for the current session and all-time.

  SMART SORTING & FILTERS
  • Sort by Newest First, Oldest First, Largest File Size First, Smallest First, or Complete Shuffle.
  • Filter by Photos, Videos, Panoramas, Screenshots, or iCloud Media.
  • Automatically remembers what you already kept so sorted modes never waste your time showing the same photos twice.

  100% FREE & PRIVATE ON-DEVICE
  • Completely free — no subscriptions, no paywalls, no ads.
  • Zero analytics, zero tracking, and zero cloud uploads. Everything stays strictly on your iPhone.
  ```
- **Keywords (max 100 chars, comma-separated, no spaces needed):**
  ```
  photo cleaner,swipe photos,free up storage,delete photos,camera roll,clean storage,video cleaner
  ```
- **Support URL:** `https://github.com/Eddy98/mobile-memory-photos/issues`
- **Copyright:** `2026 Eduardo` *(or your full name)*

### 2. Attach Your Build
- Scroll to **Build** → click **`+`** → select your processed TestFlight build (`1.0.0 (1)`).

### 3. App Privacy ("Nutrition Labels")
- Left sidebar → **Trust & Safety → App Privacy**:
  - Click **Edit** next to **Privacy Policy** → paste your Privacy Policy URL (`https://github.com/Eddy98/mobile-memory-photos/blob/main/docs/PRIVACY_POLICY.md`).
  - Click **Get Started** → **"Do you or your third-party partners collect data from this app?"** → select **"No, we do not collect data from this app."** → **Save** → **Publish**.
  - *(This matches our `PrivacyInfo.xcprivacy` and `app.json` `privacyManifests` 100%.)*

### 4. App Information & Age Rating
- Left sidebar → **General → App Information**:
  - **Category:** Primary = **Utilities**, Secondary = **Photo & Video**.
  - **Content Rights:** Select **"No, it does not contain, show, or access third-party content."**
  - **Age Rating:** Click **Edit** → answer **None** to all questions → results in **4+**.

### 5. App Review Information
- Back on **1.0 Prepare for Submission → App Review Information**:
  - **Sign-in required:** Uncheck (no login required!).
  - **Contact Information:** Enter your name, phone number, and email.
  - **Notes for Apple Reviewer:**
    ```text
    SwipeClean is a 100% free, completely on-device photo and video organizer with no accounts, no ads, and no subscriptions.

    Photo Library Usage:
    - Requests Photo Library access strictly on-device to display photos and videos, measure file sizes via PhotoKit, download iCloud previews when requested by the user, toggle Favorites, share via the native iOS Share Sheet, and perform batch deletion only after the user explicitly reviews their Trash Bin and confirms the iOS system deletion alert.
    - If testing without personal photos on the review device, tap "Preview with Demo Photos" on the onboarding screen (or inside Settings) to explore all swiping, video scrubbing, panorama viewing, sorting, and batch deletion flows using built-in sample media.
    ```

### 6. Submit!
- Click **Save** → click **Add for Review** → click **Submit to App Review**!
- Typical Apple review time: **24–48 hours**. Once approved, it goes live on the iOS App Store!

---

## Phase 9: Shipping Future Updates (v1.0.1, v1.1.0, etc.)

Whenever you make improvements later:
1. If bumping user-facing version (e.g., `1.0.1`), update `"version"` in `app.json`. *(Build numbers increment automatically via `eas.json`'s `"autoIncrement": true`.)*
2. Run:
   ```powershell
   npm.cmd run typecheck
   npm.cmd run lint
   npm.cmd test
   npm.cmd run build:ios:prod
   npm.cmd run submit:ios
   ```
3. Attach the new build in App Store Connect → **Submit for Review**.

---

## Quick Troubleshooting

| Issue | Fix |
|---|---|
| `npx` blocked by PowerShell execution policy | Always use `npx.cmd` and `npm.cmd` in Windows PowerShell. |
| **"SwipeClean" name already taken in App Store Connect** | Use a slightly more specific App Store title like `SwipeClean: Photo Cleaner` (your home-screen icon label stays `SwipeClean` from `app.json`). |
| **Apple rejects screenshot size** | Make sure screenshots are exact iPhone 6.9" (`1320×2868` / `1290×2796`) or 6.5" (`1284×2778` / `1242×2688`) PNG/JPEG without transparency (no alpha channel). |
| **Testing locally on iPhone with Expo Go** | Run `npm.cmd run start:go:fast` (`npx.cmd expo start --go --tunnel --no-dev --minify`) for production JS speed inside Expo Go. |
