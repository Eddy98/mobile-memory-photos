#import <Foundation/Foundation.h>
#import <Photos/Photos.h>

NS_ASSUME_NONNULL_BEGIN

@interface PHAssetResourceSafeMetadata : NSObject

/// Safely reads the byte size of a PHAssetResource without triggering iCloud downloads.
/// Returns nil if the property is unavailable on the current OS version.
+ (nullable NSNumber *)fileSizeForResource:(PHAssetResource *)resource NS_SWIFT_NAME(fileSize(for:));

/// Safely checks whether a PHAssetResource is available locally on device.
/// Returns nil if the property is unavailable on the current OS version.
+ (nullable NSNumber *)locallyAvailableForResource:(PHAssetResource *)resource NS_SWIFT_NAME(locallyAvailable(for:));

@end

NS_ASSUME_NONNULL_END
