import FirebaseCore
import UIKit
import UserNotifications

@main
class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    defer { completionHandler() }
    guard response.actionIdentifier == "PARKING_GO" else { return }
    let info = response.notification.request.content.userInfo
    var data = [String: String]()
    for key in ["type", "sessionId", "slotId", "latitude", "longitude",
                "distanceMeters", "slotVersion", "freedAt", "street", "streetName"] {
      data[key] = info[key] as? String
    }
    UserDefaults.standard.set(data, forKey: "parkingAction")
  }

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    if Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil {
      let center = UNUserNotificationCenter.current()
      center.delegate = self
      let go = UNNotificationAction(identifier: "PARKING_GO", title: "TAKE ME THERE", options: [.foreground])
      let skip = UNNotificationAction(identifier: "PARKING_SKIP", title: "SKIP THIS ONE", options: [])
      center.setNotificationCategories([
        UNNotificationCategory(identifier: "PARKING_SLOT_AVAILABLE", actions: [go, skip],
                               intentIdentifiers: [], options: [])
      ])
      FirebaseApp.configure()
      application.registerForRemoteNotifications()
    }
    return true
  }
}
