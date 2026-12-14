# Calling Lab: local React demo

This development-only app checks the calling server's liveness endpoint and lets you preview your camera and microphone locally. It does not place a call, connect peers, test the database, or prove that WebRTC signaling or TURN works. The disabled call button becomes actionable only after those features are implemented.

## Start on Windows

Use Node 22.12+ and npm. In PowerShell, from the calling-system directory:

```powershell
$env:Path = 'C:\Users\NISSI332\AppData\Local\nvm\v22.22.2;' + $env:Path
node --version
npm ci
```

Open two PowerShell terminals in the same directory. In terminal 1:

```powershell
$env:Path = 'C:\Users\NISSI332\AppData\Local\nvm\v22.22.2;' + $env:Path
# For the liveness-only demo, this placeholder need not be a running database.
# Use a real dedicated calling database for migrations or API-key tests.
$env:DATABASE_URL = 'postgresql://127.0.0.1:59999/calling_demo'
npm start
```

In terminal 2:

```powershell
$env:Path = 'C:\Users\NISSI332\AppData\Local\nvm\v22.22.2;' + $env:Path
npm run demo:web
```

Open `http://127.0.0.1:5173/` on the same computer. The connection indicator checks `/health/live`; green means the process responded, not that PostgreSQL or calling works. Select **Start preview** and allow both permissions. The preview is muted locally to avoid audio feedback; select **Stop preview** to release both devices. Stopping the page also releases them. The browser does not send preview media to the server.

Stop each terminal with Ctrl+C. If the server status is offline, ensure terminal 1 is still running and port 5100 is free. If preview fails, check camera/microphone availability and browser permissions; use the displayed localhost address. API-key integration can be tested separately using [API key setup](../../docs/api-keys.md); never put an application API key in this browser app.
