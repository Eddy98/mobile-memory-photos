# Privacy Policy for SwipeClean

**Effective Date:** December 6, 2026  
**App Name:** SwipeClean  
**Price:** Free (No Ads, No In-App Purchases, No Subscriptions)

## 1. Overview

SwipeClean is designed with privacy as its core principle. All photo and video browsing, file-size measurement, sorting, and deletion occur **100% locally on your iPhone**.

## 2. Data We Collect

**We do not collect, transmit, store, or sell any personal data.**

- **Photos & Videos:** SwipeClean reads your iPhone Photo Library using Apple's PhotoKit framework strictly to display your media, download iCloud previews onto your device when requested, calculate storage savings, and submit batch deletion requests that you explicitly confirm. Your photos and videos are **never** uploaded to any external server.
- **On-Device Preferences & History:** Your sorting preferences, review history (which photo IDs you have already swiped right on), staged trash queue, and total storage-freed counter are saved locally on your device using Apple's local storage (`AsyncStorage` / `UserDefaults`) and are never transmitted off your device.
- **Analytics & Advertising:** SwipeClean contains **zero** third-party analytics SDKs, crash-tracking beacons, ad networks, or cross-app tracking.

## 3. Photo Deletion Safety

SwipeClean never deletes a photo or video immediately when you swipe left. Items are collected in an in-app Trash Bin and only deleted after you review them and tap the confirmation prompt presented by iOS. Deleted items are moved by iOS to Apple's **Recently Deleted** album, where they remain recoverable for 30 days.

## 4. iCloud Photos

If you use iCloud Photos with "Optimize iPhone Storage" enabled, SwipeClean uses Apple's native PhotoKit API to request full-resolution previews directly from Apple's iCloud service onto your device. SwipeClean never intercepts or stores your Apple ID or iCloud credentials.

## 5. Children's Privacy

Because SwipeClean collects no personal information whatsoever, it complies fully with COPPA and global children's privacy regulations.

## 6. Contact

If you have questions about this Privacy Policy, please open an issue on the SwipeClean GitHub repository or contact the developer via the App Store support link.
