import SwiftUI

@main
struct AskBobIOSApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            ChatScreen()
                .environmentObject(model)
        }
    }
}
