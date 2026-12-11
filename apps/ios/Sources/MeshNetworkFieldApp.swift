import SwiftUI

@main struct MeshNetworkFieldApp: App {
  @StateObject private var model = FieldModel()
  var body: some Scene {
    WindowGroup {
      RootView(model: model)
        .task {
          if ProcessInfo.processInfo.arguments.contains("--demo") {
            model.startDemo()
          } else {
            await model.restoreAccount()
          }
        }
    }
  }
}
