# iPhone-only (local Expo module, found by autolinking in modules/): takes in
# what the "Share to Connect" extension hands over. See ConnectShareHandoff.swift.
Pod::Spec.new do |s|
  s.name           = 'ConnectShareInbox'
  s.version        = '1.0.0'
  s.summary        = 'Receives what other apps share to Connect on iPhone'
  s.description    = s.summary
  s.license        = 'UNLICENSED'
  s.author         = 'Connect'
  s.homepage       = 'https://connect-bd.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/itsikram/connect-app.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'UIKit'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
