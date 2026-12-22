# VPN Browser on iPhone (local Expo module, found by autolinking in modules/).
# Android never builds it: expo-module.config.json lists only "apple"; its own
# version of the same thing is android/app/src/website/java/com/connect/app/vpn.
#   VpnLocalProxy: a proxy on 127.0.0.1 that carries the browser's pages
#     through free public proxies and moves on when one dies.
#   VpnProxyFinder: checks which public proxies work.
#   VpnWebViews: points the app's web views at the local proxy (iOS 17+).
# Tested on a Mac by .github/workflows/ios-vpn-check.yml (../tests).
Pod::Spec.new do |s|
  s.name           = 'ConnectVpnProxy'
  s.version        = '1.0.0'
  s.summary        = 'VPN Browser for Connect on iPhone'
  s.description    = s.summary
  s.license        = 'UNLICENSED'
  s.author         = 'Connect'
  s.homepage       = 'https://connect-bd.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/itsikram/connect-app.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Network', 'WebKit'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
