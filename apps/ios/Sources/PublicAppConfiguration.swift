import Foundation

// Token is embedded into the app's Info.plist at build time from ignored local
// configuration. Keep GitHub push protection intact; never obfuscate a token.
enum PublicAppConfiguration {
  static var mapboxToken: String {
    Bundle.main.object(forInfoDictionaryKey: "MBXAccessToken") as? String ?? ""
  }
}
