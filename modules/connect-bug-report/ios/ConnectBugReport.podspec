# iPhone-only (local Expo module, found by autolinking in modules/): pictures
# and videos of the screen for Menu > Bug reports. Android has the same in
# android/app/src/main/java/com/connect/app/bugreport.
Pod::Spec.new do |s|
  s.name           = 'ConnectBugReport'
  s.version        = '1.0.0'
  s.summary        = 'Pictures and videos of the screen for bug reports on iPhone'
  s.description    = s.summary
  s.license        = 'UNLICENSED'
  s.author         = 'Connect'
  s.homepage       = 'https://connect-bd.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/itsikram/connect-app.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'UIKit', 'ReplayKit', 'AVFoundation'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
