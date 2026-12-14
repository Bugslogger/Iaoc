# Calling Lab: local React demo

This development app checks server liveness and previews camera/microphone locally. It does not place calls or prove signaling, database readiness or TURN connectivity.

Follow [C1 local setup](../../docs/c1.md) first. Use Node 22.13+ within the project engine range. The server requires a real migrated PostgreSQL database, Redis and signing-key configuration.

From the project root, run these commands in separate terminals:

```sh
npm start
```

```sh
npm run demo:web
```

Open http://127.0.0.1:5173/ on the same computer. The dark theme is the default. Select **Start preview** and allow camera/microphone permissions; select **Stop preview** to release both devices. The preview is muted locally and does not send media to another person. A green connection indicator confirms only that the process responds.

If the server is offline, check its terminal and port 5100. If preview fails, check browser permissions and device availability. Never put application API keys or operator secrets into the browser app. Standalone control-plane token examples are documented in the C1 guide.
