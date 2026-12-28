Pod::Spec.new do |s|
  s.name           = 'ConnectNearbyShare'
  s.version        = '1.0.0'
  s.summary        = 'Connect Share on iPhone'
  s.description    = 'Phone-to-phone file sharing over the local network, and live sharing through the Connect server.'
  s.author         = 'Connect'
  s.homepage       = 'https://connect-bd.online'
  s.license        = { :type => 'Proprietary' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }
  # Swift 5 mode: the transfer threads share state the way the Android
  # module does (locks, not actors).
  s.swift_version = '5.9'
  s.frameworks = 'AVFoundation', 'CallKit', 'Network', 'QuickLook', 'UniformTypeIdentifiers'
  # Ludo's tap to join. Weak: the code asks NFCTagReaderSession.readingAvailable first.
  s.weak_frameworks = 'CoreNFC'
  s.source_files = '**/*.{h,m,swift}'
end
