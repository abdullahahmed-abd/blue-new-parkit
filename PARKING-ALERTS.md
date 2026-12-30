# Parking alerts

The home screen starts alerts at the selected road or saved place. With no selection it follows the phone. Choose Here to clear the selection before starting a moving search. A new search replaces the previous one. The countdown runs for 30 minutes or until the server expiry, whichever comes first. Stopping or reaching zero on the watching screen returns to the map and refreshes the selected area's slots. A cold restart restores the server pin as fixed because GET_ACTIVE_SEARCH has no follow flag. Tap Follow me to start following again.

The app uses its existing foreground GPS watcher. Only a moving search sends location updates, at least 40 metres and 6 seconds apart. Stopping or parking ends alert updates. The map and navigation can still use GPS. Background notifications use the last accepted search centre.

## Firebase configuration

Use the Firebase project that the ParkIt backend sends from. Keep service account credentials on the server.

1. Register the Android app com.parkitrn. Save its client file at android/app/google-services.json. Rebuild with npm run android.
2. On macOS, use the actual signed ParkitRN bundle identifier in Firebase. The project currently has a template bundle identifier. Save the matching client file at ios/ParkitRN/GoogleService-Info.plist. The build phase copies it into the app. Enable push notifications for the App ID and signing profile and configure the APNs key in Firebase. Run bundle install and then bundle exec pod install from ios with the project Gemfile available. Build the workspace on a device.
3. Sign in as guest and grant notifications. Verify REGISTER_DEVICE_TOKEN returns 200. Upgrade with Google and verify a new registration with the same installation UUID. The app repeats registration after token rotation and foregrounding.

Without Firebase configuration the search API and map still work. The home screen reports when push registration or notification permission is unavailable.

## Delivery and duplicate handling

Send string data fields `type=PARKING_SLOT_AVAILABLE`, `sessionId`, `slotId`, `latitude`, `longitude`, `slotVersion`, `distanceMeters` and `freedAt` (UTC). Limit delivery lifetime to the remaining search duration. Enforce the user's alert limit on the sender. The client checks the active session on tap.

For Android use high-priority data-only FCM. Omit both top-level and Android notification blocks. Otherwise Firebase displays its standard background card. Include `street` when known (older senders can use `streetName`) and the confirmed count of `otherDrivers` for the English copy, or supply localized `title` and `body` in data. Expand the notification on channel `parking_alerts` for both buttons. Android force-stop prevents delivery until relaunch.

For iOS send a visible APNs alert with `aps.category` set to `PARKING_SLOT_AVAILABLE`. Long-press the notification for actions. This Firebase Admin SDK example targets one installation. Supply the live search data above in `data` and set expiry before sending.

```js
const message = {
  token,
  data: { ...data, street: 'Venloer Str.', otherDrivers: '2' },
  android: { priority: 'high', ttl: remainingMs },
  apns: {
    headers: { 'apns-expiration': String(Math.floor(expiresAtMs / 1000)) },
    payload: { aps: {
      category: 'PARKING_SLOT_AVAILABLE',
      sound: 'default',
      alert: {
        title: 'A space just freed on Venloer Str.',
        body: '140 m away, about a minute by car. Two other drivers were told as well.',
      },
    } },
  },
};
```

The client tracks one pin per slot in the current session. Initial results populate the map silently. Movement results can show one banner for a batch. Matching pushes update the pin version silently. A later free event can alert again. A duplicate tap can still open the spot, but a lower version or earlier free time is ignored. This in-memory check cannot suppress duplicates already displayed by the OS. The backend should deduplicate sends per installation, session, slot and version.

Temporary registration failures retry after 5, 10 and 20 seconds. Returning to the foreground also retries. Notification permission denial offers a link to system settings.

## Device check

Start a search and compare the radius, free pins and countdown with START_SEARCH. Leave the phone still and confirm no UPDATE_LOCATION requests. Move past both gates, verify the new centre and confirm expiry stays unchanged. For the same active session, send the platform payload above. Check foreground, background and terminated launch separately. Skip should dismiss only that alert. Take me there should call ROUTE with live GPS and the notified spot. Stop alerts, park or sign out and verify alert updates end. Relaunch with no active search and confirm the countdown is gone.

Run npm test -- --runInBand --testTimeout=60000 for the automated suite.
