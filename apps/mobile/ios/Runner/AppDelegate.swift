import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    GeneratedPluginRegistrant.register(with: self)
    registerAdConfig()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  /// What the ad SDK cannot tell Dart: whether this build has an AdMob app id, and the IAB TCF answer that the consent form
  /// of the network stored (lib/core/ads/admob_rewarded_ads.dart). Mirrors MainActivity.kt.
  private func registerAdConfig() {
    guard let registrar = registrar(forPlugin: "AdConfig") else { return }
    let channel = FlutterMethodChannel(name: "app/ad_config", binaryMessenger: registrar.messenger())
    channel.setMethodCallHandler { call, result in
      switch call.method {
      case "appIdConfigured":
        let id = Bundle.main.object(forInfoDictionaryKey: "GADApplicationIdentifier") as? String ?? ""
        result(!id.trimmingCharacters(in: .whitespaces).isEmpty)
      case "tcf":
        let defaults = UserDefaults.standard
        var answer: [String: Any] = [:]
        if let applies = defaults.object(forKey: "IABTCF_gdprApplies") as? NSNumber {
          answer["gdprApplies"] = applies.intValue
        }
        if let consents = defaults.string(forKey: "IABTCF_PurposeConsents") {
          answer["purposeConsents"] = consents
        }
        result(answer)
      default:
        result(FlutterMethodNotImplemented)
      }
    }
  }
}
