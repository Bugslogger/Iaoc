# Calling Lab mobile demo

Foreground-only React Native CLI demo consuming the public @calling-internal/sdk-react-native workspace. C2 physical-device acceptance is incomplete. There is no CallKit, Telecom, VoIP push, native audio-route bridge, screen-capture extension or background call support in this demo; capability flags report these limits.

React Native 0.89.0, React 19.3.1 and react-native-webrtc 155.0.2 are pinned candidates. The Android arm64 debug APK builds and its signature verifies; Android/iOS Metro bundles also pass. No IPA or physical phone call is claimed. The native project was generated from the upstream 0.89.0 template, with JavaScript entry/application files, workspace paths and media permissions added. Its React Native license is retained in LICENSE; Gradle wrapper scripts retain upstream notices. Native dependency/license/security review remains a release gate.

## Setup

1. From the project root install the npm workspaces, complete C1 setup/migrations, then run npm run demo:setup. Run npm start and npm run demo:backend in separate terminals.
2. Install a compatible Android JDK/SDK/NDK or use macOS/Xcode/CocoaPods for iOS. The generated Android configuration targets SDK/build tools 37 and NDK 28.2.13676358; verify compatibility on your build host. This workspace has an isolated toolchain under ignored `.verification/android-toolchain`; system Java/PATH are unchanged. Treat OS support floors as unverified.
3. Start Metro with npm run demo:mobile from the project root. JavaScript bundle checks are available as npm run demo:mobile:bundle; they do not compile native binaries.
4. For Android, use npm run android --workspace @calling-internal/demo-mobile on a correctly configured build host with a physical phone. Standard debug signing expects the local Android development keystore; no signing key is checked in. Generate a local debug key with the Android toolchain if required. Release signing must be provisioned separately.
   `npm run demo:android:build` builds an arm64 debug APK without starting/installing it on a device. It uses a configured JDK/SDK or the isolated `.verification/android-toolchain` installation, generates an ignored local debug key, and copies a successful APK plus SHA-256 metadata under `.verification/artifacts/`. Override the single ABI with `CALLING_ANDROID_ARCH` when needed. A debug APK requires Metro for this development demo; producing it is not a physical-device acceptance result.
5. For iOS, from examples/demo-mobile/ios run bundle install and bundle exec pod install, select a development signing team in CallingDemo.xcworkspace, then build/run on a physical iPhone. The Podfile resolves hoisted native dependencies. No pods/signing/build were verified here.

## Connectivity and permissions

The API/identity service URLs are editable before connecting. Choose Alice/Bob, connect both peers, start an audio/video call, then explicitly accept. Android runtime microphone/camera permission is requested on call/accept; iOS usage descriptions are configured for system permission prompts. Locking/backgrounding the demo disposes its session and media instead of claiming unverified background behavior.

For Android USB development, run adb reverse tcp:5100 tcp:5100 and adb reverse tcp:5102 tcp:5102, alongside Metro's normal 8081 reverse. Loopback URLs can then reach the control plane, but successful signaling is not proof that media or TURN is reachable from the phone. The direct lab route needs routable peer ICE candidates. The loopback-only Coturn profile is intended for same-host browsers and does not establish phone relay support.

For physical cross-network tests, use trusted HTTPS/WSS endpoints and a real reachable Coturn deployment. Configure production host authentication/token provision instead of exposing the unauthenticated synthetic development identity service. Never put application API keys, signing keys or TURN shared secrets into the app. The sample synthetic login is disabled in release builds.

Use docs/c2-device-matrix.md for the mandatory physical-phone, separate-network relay and resource-lifecycle acceptance procedure. Speaker/Bluetooth routing and native incoming calls remain C3; unsupported native output selection rejects before invocation.
