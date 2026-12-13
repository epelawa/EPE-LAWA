# Android Permission Audit

Branch: `fix/google-play-readiness`
Package: `com.epelawa.mobile` · `versionCode` 12 · `version` 1.0.0
Expo SDK ~58.1.3 · React Native 0.88.2 · expo-location ~58.0.24

## Scope and honesty note

This inventory is derived from `frontend/apps/mobile/app.json`, the `blockedPermissions`
list, the config plugins of the installed dependencies, and a `grep` for permission
requests in the app source.

**The final merged manifest has not been inspected**, because the project uses
Continuous Native Generation and no `android/` directory exists in the repository.
`expo prebuild` was not run. Every row below marked *inferred* must be confirmed against
the generated `AndroidManifest.xml` before submission:

```bash
npx expo prebuild -p android --clean
grep -E "uses-permission|foregroundServiceType" android/app/src/main/AndroidManifest.xml
```

---

## 1. Effective target SDK — UNVERIFIED

The exact effective `targetSdkVersion` could **not** be determined from the repository.
There is no `android/` directory and no `expo-build-properties` override, so the value
comes from the Expo SDK 58 default applied at prebuild time. It must be read from the
generated manifest, not assumed.

Do not state a target-SDK compliance figure for Play Console until that command has been
run. Google's required target level changes annually and must be checked against the Play
Console policy page at submission time — this audit does not guess it.

Consequence: the contacts/target-SDK investigation (§5) is **incomplete**.

---

## 2. Permissions — expected in the merged manifest

### Declared or plugin-added

| Permission | Source | Why the app needs it | Essential | Runtime? | Play declaration | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| `ACCESS_COARSE_LOCATION` | expo-location plugin | Distances, "near me", Map AI, journeys | No | Yes | Location | Keep |
| `ACCESS_FINE_LOCATION` | expo-location plugin | Turn-by-turn journeys, Map AI precision | No | Yes | Location | Keep |
| `FOREGROUND_SERVICE` | expo-location plugin (`isAndroidForegroundServiceEnabled: true`) | Journey guidance with the screen locked | No | No | Foreground service | Keep |
| `FOREGROUND_SERVICE_LOCATION` | expo-location plugin (same flag) | Required on Android 14+ for a `location` service | No | No | Foreground service | Keep |
| `POST_NOTIFICATIONS` | expo-location + expo-notifications | Journey notification, news/chat alerts | No | Yes (Android 13+) | None | Keep |
| `CAMERA` | expo-image-picker / camera | Profile, posts, listings, QR scan, staff live | No | Yes | Camera | Keep |
| `RECORD_AUDIO` | expo-image-picker / speech-recognition | Voice notes, spoken Map AI | No | Yes | Microphone | Keep |
| `READ_CONTACTS` | expo-contacts | "Find people from my contacts" (hashed lookup) | No | Yes | **Contacts — declaration required** | Keep for now; see §5 |
| `INTERNET` | implicit | All network access | Yes | No | None | Keep |

### Explicitly blocked (not in the manifest)

`frontend/apps/mobile/app.json` → `android.blockedPermissions`:

`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_IMAGES`,
`READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, `SYSTEM_ALERT_WINDOW`,
`com.google.android.gms.permission.AD_ID`, `WRITE_CONTACTS`,
**`ACCESS_BACKGROUND_LOCATION`** (added in this branch).

Blocking `AD_ID` is what makes the "no advertising ID" claim in the privacy policy true;
do not remove it. Blocking the storage and media permissions is why a system photo picker
is used instead of broad gallery access.

### Removed in this branch

| Permission | Before | After |
| --- | --- | --- |
| `ACCESS_BACKGROUND_LOCATION` | Added by the expo-location plugin | Removed (flag `false` + `blockedPermissions`) |
| `RECEIVE_BOOT_COMPLETED` | Added alongside background location by the plugin | Removed with it |

---

## 3. Foreground services

One foreground service is used, declared by the expo-location library manifest:

```xml
<service android:name=".services.LocationTaskService"
         android:foregroundServiceType="location" />
```

| Property | Value | Evidence |
| --- | --- | --- |
| Purpose | Keep turn-by-turn guidance alive with the screen locked during a user-started journey | `src/features/journey/store.ts:171-193` |
| Started by | `Location.startLocationUpdatesAsync(JOURNEY_TASK, { foregroundService: {...} })` | `store.ts:175-188` |
| Visible notification | Title "Journey in progress"; body "Guiding you to {destination}. Open EPE LAWA to stop."; colour `#294B91` | `store.ts:182-187` |
| Stops on arrival | `onFix` → `progress.arrived` → `stopTracking()` | `store.ts:305-311` |
| Stops on Stop | `stop()` → `stopTracking()` → `stopLocationUpdatesAsync` | `store.ts:277-283`, `:133-141` |
| Survives app kill | No — `killServiceOnDestroy: true` | `store.ts:186` |

**Google Play:** this is a `location`-type foreground service on foreground permission
only. No background-location declaration is required or made. Do **not** describe the app
as using background location on Android.

Android 13+ caveat: if the user denies `POST_NOTIFICATIONS`, the service still runs but the
notification is hidden. Google Play expects the notification to be visible, so the journey
flow should request notification permission. **Not verified on device.**

---

## 4. Permissions that must not be reintroduced

Removing these would change the privacy position stated in the policy:

- `ACCESS_BACKGROUND_LOCATION` — re-adding it requires a Play declaration, a prominent
  disclosure and a review, and the location sections of the privacy policy would have to
  change back.
- `com.google.android.gms.permission.AD_ID` — re-adding it contradicts §2.9 of the
  privacy policy.
- Broad media/storage permissions — the app uses a system photo picker deliberately.

---

## 5. Contacts — investigation only, no code changed

**Status: INCOMPLETE.** The dependency is `expo-contacts`, and the feature is
"Find people from my contacts": each number is hashed on the phone and only hashes are
sent. This is a genuine optional feature, not core functionality.

The target-SDK question that determines whether `READ_CONTACTS` can be replaced by a
system Contact Picker cannot be answered until the effective `targetSdkVersion` is read
from a generated manifest (§1). No contacts code was modified in this branch.

To finish this item:
1. Run `expo prebuild` and read `targetSdkVersion`.
2. If it is 37 or higher, evaluate replacing the bulk `READ_CONTACTS` read with a
   system contact picker so users select individual contacts, and document the
   disclosure and Play declaration that would justify keeping `READ_CONTACTS`.
3. Note that Google Play requires a Contacts declaration and prompts for review
   whenever `READ_CONTACTS` is present.

---

## 6. Verification checklist before submission

- [ ] `expo prebuild -p android --clean` run; merged manifest inspected
- [ ] `ACCESS_BACKGROUND_LOCATION` confirmed absent
- [ ] `FOREGROUND_SERVICE_LOCATION` confirmed present
- [ ] `targetSdkVersion` and `minSdkVersion` recorded from the manifest
- [ ] Notification permission behaviour on a real Android 13+ device
- [ ] Journey continues with the screen locked, on a real device
- [ ] Journey notification visible throughout, and cleared on arrival and on Stop
