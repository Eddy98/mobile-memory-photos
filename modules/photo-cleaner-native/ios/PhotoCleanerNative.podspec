require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'PhotoCleanerNative'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = 'SwipeClean'
  s.homepage       = 'https://github.com/Eddy98/mobile-memory-photos'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.frameworks     = 'Photos', 'PhotosUI', 'AVFoundation', 'UIKit', 'ImageIO', 'Vision'

  s.dependency 'ExpoModulesCore'

  s.resource_bundles = {
    'PhotoCleanerNative_privacy' => ['PrivacyInfo.xcprivacy']
  }

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = '**/*.{h,m,swift}'
end
