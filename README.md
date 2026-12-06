# SwipeClean — Tinder-Style iPhone Photo & Video Storage Cleaner

A free, 100% private, on-device iOS app for clearing iPhone storage quickly and safely by swiping right to keep and left to stage photos & videos for deletion.

## Key Features

- **Tinder-Style Swipe Deck:** Smooth 120fps native gesture physics (`react-native-gesture-handler` + `react-native-reanimated`) with directional **KEEP** / **TRASH** stamps and iOS Taptic Engine haptics.
- **Full Video Support:** Inline looping playback powered by `expo-video` with tap-to-play/pause, mute/unmute toggle, live playback timer/scrubber, and automatic pause when swiped away.
- **Live Memory Gained Counter:** Tracks storage staged in the current session plus all-time storage reclaimed across sessions using exact byte sizes from iOS PhotoKit.
- **First-Class iCloud Handling:** Custom native Swift PhotoKit module (`modules/photo-cleaner-native`) displays instant cached thumbnails while downloading full-resolution iCloud photos and videos with live progress percentages — and immediately cancels in-flight downloads if you swipe past early.
- **Smart Sort Modes & De-Duplication:**
  - **Newest First**
  - **Oldest First** (Earlier → Older)
  - **Largest Size First** (surfaces huge 4K videos first!)
  - **Smallest Size First**
  - **Complete Shuffle** (randomizes your entire library, including previously reviewed items!)
  - **Media Filters:** All Media, Photos, Videos, Screenshots, iCloud.
  - Previously kept items are persisted locally and **never shown again** in sorted modes (only revisited in Complete Shuffle or after resetting history).
- **Safe Deferred Batch Deletion:** Swiping left never deletes immediately. Items collect safely in a persistent **Review Trash Bin** (survives app restarts) where you can inspect, restore individual items, or delete everything at the end of your session via **one** native iOS confirmation dialog (moving items safely to Apple's 30-day *Recently Deleted* album).
- **Multi-Step Go Back / Undo:** Instantly bring back previous photos or videos (even in Complete Shuffle mode!), automatically reversing staged deletion and storage counters.
- **100% Free & Private:** Zero ads, zero subscriptions, zero analytics, and includes Apple's `PrivacyInfo.xcprivacy` manifest.

## Architecture

```text
├── src/
│   ├── app/                      # Expo Router screens (_layout, index, trash, settings)
│   ├── components/               # SwipeCardDeck, MediaCardContent, VideoCardPlayer, sheets & modals
│   ├── context/                  # CleanerContext state engine & persistence orchestration
│   ├── services/                 # Unified native PhotoKit / Expo Media Library / Demo media backend
│   ├── theme/                    # Cinema-dark iOS design tokens
│   ├── types/                    # Strict TypeScript domain models
│   └── utils/                    # Formatting, deterministic sorting/shuffle, haptics & Jest unit tests
├── modules/
│   └── photo-cleaner-native/     # Custom Swift/Obj-C Expo Native Module for iOS PhotoKit & iCloud
├── assets/                       # 1024x1024 App Store icon, splash icon, favicon
├── docs/                         # App Store publishing guide & Privacy Policy
├── .github/workflows/ci.yml      # Automated typecheck, lint, tests, web build & macOS Xcode build
├── app.json                      # Expo CNG native iOS config, permissions & Privacy Manifest
└── eas.json                      # EAS Cloud Build & App Store Submit profiles (no Mac required)
```

## Quick Start (Windows / macOS / Linux)

```bash
# 1. Install dependencies
npm install

# 2. Run typecheck, lint, and unit tests
npm run typecheck
npm run lint
npm test

# 3. Preview interactively in browser (Demo Camera Roll)
npm run web

# 4. Run on your iPhone via Expo Go
npx expo start --tunnel
```

## Building & Publishing for iOS (No Mac Needed)

See [docs/APP_STORE_GUIDE.md](docs/APP_STORE_GUIDE.md) for the complete walkthrough using EAS Cloud Build (`npm run build:ios:dev` / `npm run build:ios:prod`) and App Store submission (`npm run submit:ios`).

## License

MIT
