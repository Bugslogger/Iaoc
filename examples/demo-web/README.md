# Calling Lab web demo

Dark-theme online 1:1 calling demo using the public @calling-internal/sdk-web workspace. Follow [C2 setup and limitations](../../docs/c2.md) first.

From the project root run npm run demo:setup, then run npm start, npm run demo:backend and npm run demo:web in separate terminals. Open http://127.0.0.1:5173/?user=alice and http://127.0.0.1:5173/?user=bob in separate tabs/windows. Connect both, then start an audio/video call and accept/reject from the other tab. Camera/microphone capture requires the user's call/accept action and browser permissions.

The default local direct route uses no ICE servers. It does not prove internet/NAT reachability or offline calling. Optional TURN routes require a configured server; npm run turn:local sets up a loopback-only lab, followed by an API restart. Never expose the relaxed laboratory relay profile publicly.

Controls include accept/reject/cancel/end, microphone mute, camera toggle, device selection, browser display sharing where available, audio playback/output where supported, ICE restart, aggregate quality stats and call history. No group, native background or offline capability is claimed. Physical devices and forced relay on separate networks remain required C2 acceptance.

The development host identity provider holds its application key server-side and refuses production. No application/operator/TURN/signing secret belongs in the browser. Token refresh preserves the selected user/device.

Use npm run demo:build for the browser build and npm run test:e2e for the isolated Playwright tests. Do not run vite build concurrently with browser tests/dev-server verification for this same workspace; the Vite command lock can close a running dev server. Synthetic media/RTP checks are not proof of real microphones, speakers or camera hardware.
