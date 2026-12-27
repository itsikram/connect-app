# iPhone-only (local Expo module, found by autolinking in modules/): the app's
# side of the Connect AI widgets. The widgets themselves are in ../widget and
# are built as an extension of their own (plugins/withAssistantWidget.js).
Pod::Spec.new do |s|
  # Not the name of the extension: both would make a module called that.
  s.name           = 'ConnectAssistantLaunch'
  s.version        = '1.0.0'
  s.summary        = 'Opens the assistant from the Connect AI widgets on iPhone'
  s.description    = s.summary
  s.license        = 'UNLICENSED'
  s.author         = 'Connect'
  s.homepage       = 'https://connect-bd.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/itsikram/connect-app.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # Finds the App Group under the name the app was really signed with.
  s.dependency 'ConnectShareInbox'
  s.frameworks = 'UIKit', 'WidgetKit'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
