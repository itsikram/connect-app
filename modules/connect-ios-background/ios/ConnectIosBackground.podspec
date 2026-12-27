# iPhone-only native code for Connect (local Expo module, found by autolinking
# in modules/). Android never builds it: expo-module.config.json lists only "apple".
#   ConnectKeepAlive: keeps a sideloaded app running in the background.
#   ConnectCallKit: the system incoming call screen (CallKit).
#   ConnectVoipPush: Apple call pushes, so a call rings after the app was closed
#     (only in builds signed with a paid Apple Developer account).
#   ConnectDataUse: says when the connection is mobile data, a hotspot or in Low
#     Data Mode, and gives downloaded pictures more room on the phone.
Pod::Spec.new do |s|
  s.name           = 'ConnectIosBackground'
  s.version        = '1.0.0'
  s.summary        = 'Background keep-alive and CallKit incoming calls for Connect on iPhone'
  s.description    = s.summary
  s.license        = 'UNLICENSED'
  s.author         = 'Connect'
  s.homepage       = 'https://connect-bd.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/itsikram/connect-app.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'CallKit', 'Network', 'PushKit'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
