import AVFoundation
import CryptoKit
import ExpoModulesCore
import Foundation
import Photos
import PhotosUI
import UIKit
import Vision

/// Thread-safe one-shot settlement wrapper so PhotoKit callbacks can never settle an Expo Promise twice.
private final class SafePromiseGuard {
  private let lock = NSLock()
  private var settled = false

  func trySettle() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if settled {
      return false
    }
    settled = true
    return true
  }
}

/// Thread-safe registry tracking active PHImageRequestIDs so iCloud downloads can be cancelled
/// immediately when a user swipes past a photo or video.
private final class ActiveRequestRegistry {
  private let lock = NSLock()
  private var activeRequests: [String: PHImageRequestID] = [:]

  func set(_ requestId: PHImageRequestID, for assetId: String) {
    lock.lock()
    let previous = activeRequests[assetId]
    activeRequests[assetId] = requestId
    lock.unlock()

    if let prev = previous, prev != PHInvalidImageRequestID, prev != requestId {
      PHImageManager.default().cancelImageRequest(prev)
    }
  }

  func remove(for assetId: String) {
    lock.lock()
    activeRequests.removeValue(forKey: assetId)
    lock.unlock()
  }

  func cancel(for assetId: String) {
    lock.lock()
    let requestId = activeRequests.removeValue(forKey: assetId)
    lock.unlock()

    if let req = requestId, req != PHInvalidImageRequestID {
      PHImageManager.default().cancelImageRequest(req)
    }
  }

  func cancelAll() {
    lock.lock()
    let allIds = Array(activeRequests.values)
    activeRequests.removeAll()
    lock.unlock()

    let manager = PHImageManager.default()
    for req in allIds where req != PHInvalidImageRequestID {
      manager.cancelImageRequest(req)
    }
  }
}

public final class PhotoCleanerNativeModule: Module {
  private let cachingManager = PHCachingImageManager()
  private let requestRegistry = ActiveRequestRegistry()
  private let workQueue = DispatchQueue(label: "com.swipeclean.photokit.work", qos: .userInitiated)

  private lazy var cacheRootDirectory: URL = {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
      ?? FileManager.default.temporaryDirectory
    let dir = caches.appendingPathComponent("SwipeCleanMediaCache", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
  }()

  public func definition() -> ModuleDefinition {
    Name("PhotoCleanerNative")

    Events("onAssetDownloadProgress")

    OnDestroy {
      self.requestRegistry.cancelAll()
      self.cachingManager.stopCachingImagesForAllAssets()
    }

    AsyncFunction("getAuthorizationStatusAsync") { () -> String in
      let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
      return self.mapAuthorizationStatus(status)
    }

    AsyncFunction("requestAuthorizationAsync") { (promise: Promise) in
      PHPhotoLibrary.requestAuthorization(for: .readWrite) { status in
        promise.resolve(self.mapAuthorizationStatus(status))
      }
    }

    AsyncFunction("presentLimitedLibraryPickerAsync") {
      #if os(iOS)
      guard let vc = self.appContext?.utilities?.currentViewController() else {
        return
      }
      PHPhotoLibrary.shared().presentLimitedLibraryPicker(from: vc)
      #endif
    }.runOnQueue(.main)

    /// Indexes all photos and videos in the user's iPhone library along with exact file sizes
    /// and iCloud availability status — without downloading any full-res iCloud data.
    AsyncFunction("fetchLibraryMetadataAsync") { (offset: Int, limit: Int, promise: Promise) in
      self.workQueue.async {
        let fetchOptions = PHFetchOptions()
        fetchOptions.sortDescriptors = [
          NSSortDescriptor(key: "creationDate", ascending: false)
        ]
        fetchOptions.predicate = NSPredicate(
          format: "mediaType == %d || mediaType == %d",
          PHAssetMediaType.image.rawValue,
          PHAssetMediaType.video.rawValue
        )

        let fetchResult = PHAsset.fetchAssets(with: fetchOptions)
        let totalCount = fetchResult.count

        if totalCount == 0 || offset >= totalCount {
          promise.resolve([
            "assets": [],
            "totalCount": totalCount
          ])
          return
        }

        let startIdx = max(0, offset)
        let endIdx = limit > 0 ? min(totalCount, startIdx + limit) : totalCount

        var results: [[String: Any]] = []
        results.reserveCapacity(endIdx - startIdx)

        for idx in startIdx..<endIdx {
          let asset = fetchResult.object(at: idx)
          results.append(self.serializeAssetMetadata(asset))
        }

        promise.resolve([
          "assets": results,
          "totalCount": totalCount
        ])
      }
    }

    /// Generates and caches a fast local thumbnail URI so cards render instantly even when
    /// full-resolution media is stored in iCloud.
    AsyncFunction("getThumbnailUriAsync") { (assetId: String, targetWidth: Int, targetHeight: Int, promise: Promise) in
      self.workQueue.async {
        let cacheURL = self.cacheFileURL(for: assetId, suffix: "thumb_\(targetWidth)x\(targetHeight).jpg")
        if FileManager.default.fileExists(atPath: cacheURL.path) {
          promise.resolve(cacheURL.absoluteString)
          return
        }

        guard let asset = self.fetchSingleAsset(assetId) else {
          promise.resolve(nil)
          return
        }

        let targetSize = CGSize(width: max(120, targetWidth), height: max(120, targetHeight))
        let options = PHImageRequestOptions()
        options.deliveryMode = .fastFormat
        options.resizeMode = .fast
        options.isNetworkAccessAllowed = true
        options.isSynchronous = false

        let guardFlag = SafePromiseGuard()
        self.cachingManager.requestImage(
          for: asset,
          targetSize: targetSize,
          contentMode: .aspectFill,
          options: options
        ) { image, _ in
          guard guardFlag.trySettle() else { return }
          guard let image = image, let jpegData = image.jpegData(compressionQuality: 0.78) else {
            promise.resolve(nil)
            return
          }
          do {
            try jpegData.write(to: cacheURL, options: .atomic)
            promise.resolve(cacheURL.absoluteString)
          } catch {
            promise.resolve(nil)
          }
        }
      }
    }

    /// Resolves a high-resolution photo or playable video URI for the active card,
    /// downloading from iCloud with live progress events when needed.
    AsyncFunction("resolveMediaForViewingAsync") { (assetId: String, allowNetworkAccess: Bool, maxImageDimension: Int, promise: Promise) in
      self.workQueue.async {
        guard let asset = self.fetchSingleAsset(assetId) else {
          promise.reject("ASSET_NOT_FOUND", "Asset \(assetId) was not found in the photo library.")
          return
        }

        if asset.mediaType == .video {
          self.resolveVideoAsset(asset: asset, allowNetworkAccess: allowNetworkAccess, promise: promise)
        } else {
          self.resolvePhotoAsset(
            asset: asset,
            allowNetworkAccess: allowNetworkAccess,
            maxImageDimension: max(720, maxImageDimension),
            promise: promise
          )
        }
      }
    }

    /// Immediately cancels an in-flight iCloud image or video download (e.g., user swiped away).
    Function("cancelAssetDownload") { (assetId: String) in
      self.requestRegistry.cancel(for: assetId)
    }

    /// Pre-warms PhotoKit thumbnail caches for upcoming cards in the swipe deck.
    AsyncFunction("prefetchThumbnailsAsync") { (assetIds: [String], targetWidth: Int, targetHeight: Int) in
      self.workQueue.async {
        guard !assetIds.isEmpty else { return }
        let fetchResult = PHAsset.fetchAssets(withLocalIdentifiers: assetIds, options: nil)
        var assets: [PHAsset] = []
        fetchResult.enumerateObjects { asset, _, _ in
          assets.append(asset)
        }
        guard !assets.isEmpty else { return }

        let options = PHImageRequestOptions()
        options.deliveryMode = .opportunistic
        options.resizeMode = .fast
        options.isNetworkAccessAllowed = false

        self.cachingManager.startCachingImages(
          for: assets,
          targetSize: CGSize(width: max(120, targetWidth), height: max(120, targetHeight)),
          contentMode: .aspectFill,
          options: options
        )
      }
    }

    /// Deletes all staged assets in ONE batch request so iOS shows a single confirmation sheet
    /// and moves deleted assets to the iPhone's "Recently Deleted" album (30-day recovery window).
    AsyncFunction("deleteAssetsBatchAsync") { (assetIds: [String], promise: Promise) in
      if assetIds.isEmpty {
        promise.resolve([
          "deleted": true,
          "deletedCount": 0,
          "cancelled": false
        ])
        return
      }

      let fetchResult = PHAsset.fetchAssets(withLocalIdentifiers: assetIds, options: nil)
      let count = fetchResult.count
      if count == 0 {
        promise.resolve([
          "deleted": true,
          "deletedCount": 0,
          "cancelled": false
        ])
        return
      }

      PHPhotoLibrary.shared().performChanges({
        PHAssetChangeRequest.deleteAssets(fetchResult)
      }) { success, error in
        if success {
          promise.resolve([
            "deleted": true,
            "deletedCount": count,
            "cancelled": false
          ])
        } else {
          let nsError = error as NSError?
          let userCancelled = nsError?.code == PHPhotosError.Code.userCancelled.rawValue
          promise.resolve([
            "deleted": false,
            "deletedCount": 0,
            "cancelled": userCancelled,
            "error": error?.localizedDescription ?? "Deletion was not completed."
          ])
        }
      }
    }

    /// Toggles the Apple Photos favorite heart directly via PHAssetChangeRequest.
    AsyncFunction("setFavoriteAsync") { (assetId: String, isFavorite: Bool, promise: Promise) in
      guard let asset = self.fetchSingleAsset(assetId) else {
        promise.resolve(false)
        return
      }
      PHPhotoLibrary.shared().performChanges({
        let request = PHAssetChangeRequest(for: asset)
        request.isFavorite = isFavorite
      }) { success, _ in
        promise.resolve(success)
      }
    }

    /// Exports the raw original asset file into app cache with its clean filename for fast,
    /// zero-reencode iOS Share Sheet sharing via PHAssetResourceManager.
    AsyncFunction("resolveShareFileUriAsync") { (assetId: String, promise: Promise) in
      self.workQueue.async {
        guard let asset = self.fetchSingleAsset(assetId) else {
          promise.resolve(nil)
          return
        }
        let resources = PHAssetResource.assetResources(for: asset)
        let preferredTypes: [PHAssetResourceType] = asset.mediaType == .video
          ? [.fullSizeVideo, .video]
          : [.fullSizePhoto, .photo]
        let chosen = preferredTypes.lazy.compactMap { t in resources.first(where: { $0.type == t }) }.first
          ?? resources.first

        guard let resource = chosen else {
          promise.resolve(nil)
          return
        }

        let shareDir = self.cacheRootDirectory.appendingPathComponent("share", isDirectory: true)
        try? FileManager.default.createDirectory(at: shareDir, withIntermediateDirectories: true)

        let rawName = resource.originalFilename.isEmpty
          ? (asset.mediaType == .video ? "video.mov" : "photo.jpg")
          : resource.originalFilename
        let safeName = rawName.replacingOccurrences(of: "/", with: "_")
        let destURL = shareDir.appendingPathComponent(safeName)
        try? FileManager.default.removeItem(at: destURL)

        let options = PHAssetResourceRequestOptions()
        options.isNetworkAccessAllowed = true

        PHAssetResourceManager.default().writeData(for: resource, toFile: destURL, options: options) { error in
          if error == nil {
            promise.resolve(destURL.absoluteString)
          } else {
            try? FileManager.default.removeItem(at: destURL)
            promise.resolve(nil)
          }
        }
      }
    }

    /// Two-stage on-device visual duplicate detector (zero iCloud downloads):
    /// Stage 1: Ultra-fast 64x64 local thumbnail 64-bit dHash + 4-quadrant RGB color filter.
    /// Stage 2: Apple Vision `VNGenerateImageFeaturePrintRequest` (Revision 1) Neural Engine
    ///          verification so ONLY genuinely identical / near-identical photos match.
    AsyncFunction("findVisualDuplicatesAsync") { (assetIds: [String], promise: Promise) in
      self.workQueue.async {
        guard assetIds.count >= 2 else {
          promise.resolve([] as [[String: Any]])
          return
        }

        let fetchResult = PHAsset.fetchAssets(withLocalIdentifiers: assetIds, options: nil)
        guard fetchResult.count >= 2 else {
          promise.resolve([] as [[String: Any]])
          return
        }

        struct FastSig {
          let id: String
          let asset: PHAsset
          let isLandscape: Bool
          let dHash: UInt64
          let quadRGB: [Int]
        }

        let fastOptions = PHImageRequestOptions()
        fastOptions.isSynchronous = true
        fastOptions.deliveryMode = .fastFormat
        fastOptions.resizeMode = .fast
        fastOptions.isNetworkAccessAllowed = false

        let fastTargetSize = CGSize(width: 64, height: 64)
        let manager = PHImageManager.default()
        var signatures: [FastSig] = []
        signatures.reserveCapacity(fetchResult.count)

        fetchResult.enumerateObjects { asset, _, _ in
          guard asset.mediaType == .image else { return }
          autoreleasepool {
            manager.requestImage(
              for: asset,
              targetSize: fastTargetSize,
              contentMode: .aspectFill,
              options: fastOptions
            ) { image, _ in
              if let cgImage = image?.cgImage,
                 let sig = Self.computeColorAndLumaSignature(cgImage: cgImage) {
                signatures.append(
                  FastSig(
                    id: asset.localIdentifier,
                    asset: asset,
                    isLandscape: asset.pixelWidth >= asset.pixelHeight,
                    dHash: sig.dHash,
                    quadRGB: sig.quadRGB
                  )
                )
              }
            }
          }
        }

        guard signatures.count >= 2 else {
          promise.resolve([] as [[String: Any]])
          return
        }

        // 4-band 16-bit LSH index on dHash for fast O(N) candidate lookup
        var bands: [[UInt16: [Int]]] = [[:], [:], [:], [:]]
        for idx in 0..<signatures.count {
          let h = signatures[idx].dHash
          for b in 0..<4 {
            let key = UInt16((h >> (b * 16)) & 0xFFFF)
            bands[b][key, default: []].append(idx)
          }
        }

        var candidatePairs: [(Int, Int)] = []
        var seenPairKeys = Set<UInt64>()

        for i in 0..<signatures.count {
          let sigA = signatures[i]
          var nearby = Set<Int>()
          for b in 0..<4 {
            let key = UInt16((sigA.dHash >> (b * 16)) & 0xFFFF)
            guard let bucket = bands[b][key], bucket.count <= 96 else { continue }
            for j in bucket where j > i {
              nearby.insert(j)
            }
          }

          for j in nearby {
            let sigB = signatures[j]
            if sigA.isLandscape != sigB.isLandscape { continue }
            if (sigA.dHash ^ sigB.dHash).nonzeroBitCount > 12 { continue }
            if Self.meanColorQuadDiff(sigA.quadRGB, sigB.quadRGB) > 28 { continue }

            let pairKey = (UInt64(i) << 32) | UInt64(j)
            if seenPairKeys.insert(pairKey).inserted {
              candidatePairs.append((i, j))
            }
          }
        }

        guard !candidatePairs.isEmpty else {
          promise.resolve([] as [[String: Any]])
          return
        }

        // Stage 2: Verify every Stage 1 candidate pair with Apple Vision AI FeaturePrint
        var featureCache: [Int: VNFeaturePrintObservation?] = [:]
        let visionOptions = PHImageRequestOptions()
        visionOptions.isSynchronous = true
        visionOptions.deliveryMode = .highQualityFormat
        visionOptions.resizeMode = .fast
        visionOptions.isNetworkAccessAllowed = false
        let visionTargetSize = CGSize(width: 256, height: 256)

        func getFeaturePrint(for index: Int) -> VNFeaturePrintObservation? {
          if let cached = featureCache[index] {
            return cached
          }
          var resultObs: VNFeaturePrintObservation?
          autoreleasepool {
            manager.requestImage(
              for: signatures[index].asset,
              targetSize: visionTargetSize,
              contentMode: .aspectFit,
              options: visionOptions
            ) { image, _ in
              guard let cgImage = image?.cgImage else { return }
              let request = VNGenerateImageFeaturePrintRequest()
              request.revision = VNGenerateImageFeaturePrintRequestRevision1
              let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
              if (try? handler.perform([request])) != nil {
                resultObs = request.results?.first as? VNFeaturePrintObservation
              }
            }
          }
          featureCache[index] = resultObs
          return resultObs
        }

        var verified: [[String: Any]] = []
        for (i, j) in candidatePairs {
          guard let obsA = getFeaturePrint(for: i),
                let obsB = getFeaturePrint(for: j) else {
            continue
          }
          var distance: Float = 999
          if (try? obsA.computeDistance(&distance, to: obsB)) != nil {
            if distance <= 8.5 {
              verified.append([
                "a": signatures[i].id,
                "b": signatures[j].id,
                "kind": distance <= 4.5 ? "exact" : "visual",
                "distance": Double(distance)
              ])
            }
          }
        }

        promise.resolve(verified)
      }
    }

    /// Cleans up SwipeClean's own temporary thumbnail & preview cache so the app never wastes storage.
    AsyncFunction("clearTempCacheAsync") { () -> Bool in
      let fm = FileManager.default
      if fm.fileExists(atPath: self.cacheRootDirectory.path) {
        try? fm.removeItem(at: self.cacheRootDirectory)
      }
      try? fm.createDirectory(at: self.cacheRootDirectory, withIntermediateDirectories: true)
      return true
    }
  }

  // MARK: - Private Helpers

  /// Computes BOTH a 64-bit luminance dHash AND a 4-quadrant RGB color signature (12 bytes)
  /// from a single tiny 9x8 RGBA draw so different-colored photos are rejected immediately.
  private static func computeColorAndLumaSignature(cgImage: CGImage) -> (dHash: UInt64, quadRGB: [Int])? {
    let width = 9
    let height = 8
    var rgba = [UInt8](repeating: 0, count: width * height * 4)
    let colorSpace = CGColorSpaceCreateDeviceRGB()

    guard let ctx = CGContext(
      data: &rgba,
      width: width,
      height: height,
      bitsPerComponent: 8,
      bytesPerRow: width * 4,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
      return nil
    }

    ctx.interpolationQuality = .low
    ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))

    var luma = [Int](repeating: 0, count: width * height)
    var quadSums = [Int](repeating: 0, count: 12)
    var quadCounts = [Int](repeating: 0, count: 4)

    for y in 0..<height {
      for x in 0..<width {
        let idx = (y * width + x) * 4
        let r = Int(rgba[idx])
        let g = Int(rgba[idx + 1])
        let b = Int(rgba[idx + 2])
        luma[y * width + x] = (r * 299 + g * 587 + b * 114) / 1000

        if x < 8 {
          let q = (y < 4 ? 0 : 2) + (x < 4 ? 0 : 1)
          quadSums[q * 3] += r
          quadSums[q * 3 + 1] += g
          quadSums[q * 3 + 2] += b
          quadCounts[q] += 1
        }
      }
    }

    var hash: UInt64 = 0
    for y in 0..<height {
      let rowOffset = y * width
      for x in 0..<(width - 1) {
        hash <<= 1
        if luma[rowOffset + x] > luma[rowOffset + x + 1] {
          hash |= 1
        }
      }
    }

    var quadRGB = [Int](repeating: 0, count: 12)
    for q in 0..<4 {
      let c = max(1, quadCounts[q])
      quadRGB[q * 3] = quadSums[q * 3] / c
      quadRGB[q * 3 + 1] = quadSums[q * 3 + 1] / c
      quadRGB[q * 3 + 2] = quadSums[q * 3 + 2] / c
    }

    return (hash, quadRGB)
  }

  private static func meanColorQuadDiff(_ a: [Int], _ b: [Int]) -> Int {
    guard a.count == 12 && b.count == 12 else { return 255 }
    var sum = 0
    for i in 0..<12 {
      sum += abs(a[i] - b[i])
    }
    return sum / 12
  }

  private func mapAuthorizationStatus(_ status: PHAuthorizationStatus) -> String {
    switch status {
    case .authorized:
      return "granted"
    case .limited:
      return "limited"
    case .denied, .restricted:
      return "denied"
    case .notDetermined:
      return "undetermined"
    @unknown default:
      return "undetermined"
    }
  }

  private func fetchSingleAsset(_ assetId: String) -> PHAsset? {
    let result = PHAsset.fetchAssets(withLocalIdentifiers: [assetId], options: nil)
    return result.firstObject
  }

  private func cacheFileURL(for assetId: String, suffix: String) -> URL {
    let digest = SHA256.hash(data: Data(assetId.utf8))
    let hex = digest.compactMap { String(format: "%02x", $0) }.joined()
    return cacheRootDirectory.appendingPathComponent("\(hex)_\(suffix)")
  }

  private func serializeAssetMetadata(_ asset: PHAsset) -> [String: Any] {
    let resources = PHAssetResource.assetResources(for: asset)

    var totalBytes: Int64 = 0
    var fileSizeKnown = false
    var isInCloud = false
    var filename = "IMG_\(asset.localIdentifier.prefix(8))"

    // Identify primary display resource for filename and iCloud availability check.
    let primaryTypes: Set<PHAssetResourceType> = asset.mediaType == .video
      ? [.fullSizeVideo, .video]
      : [.fullSizePhoto, .photo]

    var primaryResource: PHAssetResource?
    for res in resources {
      if primaryTypes.contains(res.type) {
        if primaryResource == nil || res.type == .fullSizePhoto || res.type == .fullSizeVideo {
          primaryResource = res
        }
      }

      if let sizeNum = PHAssetResourceSafeMetadata.fileSize(for: res) {
        let bytes = sizeNum.int64Value
        if bytes > 0 {
          totalBytes += bytes
          fileSizeKnown = true
        }
      }
    }

    if let primary = primaryResource ?? resources.first {
      if !primary.originalFilename.isEmpty {
        filename = primary.originalFilename
      }
      if let localNum = PHAssetResourceSafeMetadata.locallyAvailable(for: primary) {
        isInCloud = !localNum.boolValue
      }
    }

    // Fallback conservative byte estimate if OS ever withholds KVC size metadata.
    if !fileSizeKnown {
      if asset.mediaType == .video {
        let durationSec = max(1.0, asset.duration)
        let pixels = Double(max(1, asset.pixelWidth * asset.pixelHeight))
        let bitrateBytesPerSec = pixels >= 8_000_000 ? 5_500_000.0 : 2_000_000.0
        totalBytes = Int64(durationSec * bitrateBytesPerSec)
      } else {
        let megapixels = Double(max(1, asset.pixelWidth * asset.pixelHeight)) / 1_000_000.0
        totalBytes = Int64(max(350_000.0, megapixels * 260_000.0))
      }
    }

    var subtypes: [String] = []
    let rawSubtypes = asset.mediaSubtypes
    if rawSubtypes.contains(.photoScreenshot) { subtypes.append("screenshot") }
    if rawSubtypes.contains(.photoLive) { subtypes.append("livePhoto") }
    if rawSubtypes.contains(.photoHDR) { subtypes.append("hdr") }
    if rawSubtypes.contains(.photoPanorama) { subtypes.append("panorama") }
    if rawSubtypes.contains(.videoHighFrameRate) { subtypes.append("slomo") }
    if rawSubtypes.contains(.videoTimelapse) { subtypes.append("timelapse") }
    if #available(iOS 15.0, *), rawSubtypes.contains(.videoCinematic) {
      subtypes.append("cinematic")
    }

    let creationMs = (asset.creationDate?.timeIntervalSince1970 ?? 0) * 1000.0
    let modificationMs = (asset.modificationDate?.timeIntervalSince1970 ?? creationMs / 1000.0) * 1000.0

    return [
      "id": asset.localIdentifier,
      "filename": filename,
      "mediaType": asset.mediaType == .video ? "video" : "photo",
      "subtypes": subtypes,
      "width": asset.pixelWidth,
      "height": asset.pixelHeight,
      "creationTime": creationMs,
      "modificationTime": modificationMs,
      "duration": asset.duration,
      "fileSize": Double(totalBytes),
      "fileSizeKnown": fileSizeKnown,
      "isInCloud": isInCloud,
      "isFavorite": asset.isFavorite
    ]
  }

  private func resolvePhotoAsset(
    asset: PHAsset,
    allowNetworkAccess: Bool,
    maxImageDimension: Int,
    promise: Promise
  ) {
    let assetId = asset.localIdentifier
    let cacheURL = cacheFileURL(for: assetId, suffix: "full_\(maxImageDimension).jpg")
    if FileManager.default.fileExists(atPath: cacheURL.path) {
      promise.resolve([
        "uri": cacheURL.absoluteString,
        "isInCloud": false,
        "fromCache": true
      ])
      return
    }

    let options = PHImageRequestOptions()
    options.deliveryMode = .highQualityFormat
    options.resizeMode = .fast
    options.isNetworkAccessAllowed = allowNetworkAccess
    options.isSynchronous = false
    options.progressHandler = { [weak self] progress, _, _, _ in
      self?.sendEvent("onAssetDownloadProgress", [
        "id": assetId,
        "progress": max(0.0, min(1.0, progress))
      ])
    }

    let guardFlag = SafePromiseGuard()
    let targetSize = CGSize(width: maxImageDimension, height: maxImageDimension)

    let requestId = PHImageManager.default().requestImage(
      for: asset,
      targetSize: targetSize,
      contentMode: .aspectFit,
      options: options
    ) { [weak self] image, info in
      guard guardFlag.trySettle() else { return }
      self?.requestRegistry.remove(for: assetId)

      let cancelled = (info?[PHImageCancelledKey] as? NSNumber)?.boolValue ?? false
      if cancelled {
        promise.reject("DOWNLOAD_CANCELLED", "Download cancelled for asset \(assetId).")
        return
      }

      if let error = info?[PHImageErrorKey] as? Error {
        promise.reject("ICLOUD_DOWNLOAD_ERROR", error.localizedDescription)
        return
      }

      let isInCloud = (info?[PHImageResultIsInCloudKey] as? NSNumber)?.boolValue ?? false
      guard let image = image else {
        let code = isInCloud && !allowNetworkAccess ? "ICLOUD_NETWORK_REQUIRED" : "IMAGE_LOAD_FAILED"
        promise.reject(code, "Unable to load full-resolution image.")
        return
      }

      guard let jpegData = image.jpegData(compressionQuality: 0.9) else {
        promise.reject("IMAGE_ENCODE_FAILED", "Unable to encode image preview.")
        return
      }

      do {
        try jpegData.write(to: cacheURL, options: .atomic)
        promise.resolve([
          "uri": cacheURL.absoluteString,
          "isInCloud": isInCloud,
          "fromCache": false
        ])
      } catch {
        promise.reject("CACHE_WRITE_FAILED", error.localizedDescription)
      }
    }

    requestRegistry.set(requestId, for: assetId)
  }

  private func resolveVideoAsset(
    asset: PHAsset,
    allowNetworkAccess: Bool,
    promise: Promise
  ) {
    let assetId = asset.localIdentifier
    let cachedExportURL = cacheFileURL(for: assetId, suffix: "video.mp4")
    if FileManager.default.fileExists(atPath: cachedExportURL.path) {
      promise.resolve([
        "uri": cachedExportURL.absoluteString,
        "isInCloud": false,
        "fromCache": true
      ])
      return
    }

    let options = PHVideoRequestOptions()
    options.deliveryMode = .automatic
    options.version = .current
    options.isNetworkAccessAllowed = allowNetworkAccess
    options.progressHandler = { [weak self] progress, _, _, _ in
      self?.sendEvent("onAssetDownloadProgress", [
        "id": assetId,
        "progress": max(0.0, min(1.0, progress))
      ])
    }

    let guardFlag = SafePromiseGuard()
    let requestId = PHImageManager.default().requestAVAsset(
      forVideo: asset,
      options: options
    ) { [weak self] avAsset, _, info in
      guard let self = self else { return }
      guard guardFlag.trySettle() else { return }
      self.requestRegistry.remove(for: assetId)

      let cancelled = (info?[PHImageCancelledKey] as? NSNumber)?.boolValue ?? false
      if cancelled {
        promise.reject("DOWNLOAD_CANCELLED", "Video download cancelled.")
        return
      }

      if let error = info?[PHImageErrorKey] as? Error {
        promise.reject("ICLOUD_DOWNLOAD_ERROR", error.localizedDescription)
        return
      }

      let isInCloud = (info?[PHImageResultIsInCloudKey] as? NSNumber)?.boolValue ?? false

      if let urlAsset = avAsset as? AVURLAsset {
        promise.resolve([
          "uri": urlAsset.url.absoluteString,
          "isInCloud": isInCloud,
          "fromCache": false
        ])
        return
      }

      // Handle AVComposition (e.g., Slo-Mo or edited videos) by exporting a fast playable copy
      guard let composition = avAsset,
            let exportSession = AVAssetExportSession(
              asset: composition,
              presetName: AVAssetExportPresetMediumQuality
            ) else {
        let code = isInCloud && !allowNetworkAccess ? "ICLOUD_NETWORK_REQUIRED" : "VIDEO_LOAD_FAILED"
        promise.reject(code, "Unable to load playable video stream.")
        return
      }

      try? FileManager.default.removeItem(at: cachedExportURL)
      exportSession.outputURL = cachedExportURL
      exportSession.outputFileType = .mp4
      exportSession.shouldOptimizeForNetworkUse = true

      exportSession.exportAsynchronously {
        if exportSession.status == .completed {
          promise.resolve([
            "uri": cachedExportURL.absoluteString,
            "isInCloud": isInCloud,
            "fromCache": false
          ])
        } else {
          promise.reject(
            "VIDEO_EXPORT_FAILED",
            exportSession.error?.localizedDescription ?? "Failed to export video for playback."
          )
        }
      }
    }

    requestRegistry.set(requestId, for: assetId)
  }
}
