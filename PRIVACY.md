# Privacy Policy — Galactic Music Desktop

Galactic Music Desktop is an open-source Electron wrapper that loads [https://music.galixity.org/music/player](https://music.galixity.org/music/player).

- **No telemetry or third-party tracking:** This desktop wrapper does not collect analytics, crash dumps, or telemetry.
- **Network connections:** The application connects only to `https://music.galixity.org` (for the web player and update checks), OAuth providers you explicitly choose to sign in with (`discord.com` / `accounts.google.com`), and your local Discord desktop client via the local IPC pipe (`127.0.0.1:48921`) if Discord Rich Presence is active.
- **Local storage:** Standard Electron browser session/cache data is stored locally in your user profile (`%APPDATA%\Galactic Music`).

Questions? Contact `undead@galixity.org`.
