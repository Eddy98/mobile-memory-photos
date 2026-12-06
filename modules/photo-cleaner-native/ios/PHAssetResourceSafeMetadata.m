#import "PHAssetResourceSafeMetadata.h"

@implementation PHAssetResourceSafeMetadata

+ (nullable NSNumber *)fileSizeForResource:(PHAssetResource *)resource {
  @try {
    id value = [resource valueForKey:@"fileSize"];
    if ([value isKindOfClass:[NSNumber class]]) {
      return (NSNumber *)value;
    }
    return nil;
  } @catch (NSException *exception) {
    return nil;
  }
}

+ (nullable NSNumber *)locallyAvailableForResource:(PHAssetResource *)resource {
  @try {
    id value = [resource valueForKey:@"locallyAvailable"];
    if ([value isKindOfClass:[NSNumber class]]) {
      return (NSNumber *)value;
    }
    return nil;
  } @catch (NSException *exception) {
    return nil;
  }
}

@end
