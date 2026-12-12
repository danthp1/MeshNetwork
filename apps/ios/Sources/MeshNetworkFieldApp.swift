import SwiftUI

@main struct MeshNetworkFieldApp: App {
  @StateObject private var model = FieldModel()
  var body: some Scene {
    WindowGroup {
      RootView(model: model)
        .task {
          #if DEBUG
            if ProcessInfo.processInfo.arguments.contains("--lobby-preview") {
              model.userID = UUID()
              return
            }
          #endif
          if ProcessInfo.processInfo.arguments.contains("--demo") {
            model.startDemo()
          } else {
            await model.restoreAccount()
          }
        }
    }
  }
}
