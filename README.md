# Galactic Music Desktop

Standalone open-source Electron desktop client for **[Galactic Music](https://music.galixity.org/music/)** by Galixity Services Group.

## Features
- Native desktop wrapper for [https://music.galixity.org/music/player](https://music.galixity.org/music/player)
- Built-in local Discord Rich Presence IPC bridge (zero native addons)
- Clean NSIS Windows installer & uninstaller (`GalacticMusic-Setup-Windows.exe`)
- Automatic update checks against `https://music.galixity.org/music/api/downloads`

## Building from Source

```bash
npm ci
npx electron-builder --win dir --x64 --config.win.signAndEditExecutable=false
makensis installer/galactic_music_installer.nsi
```

## Code Signing Policy

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- **Committers & Reviewers:** [@ItsReallyGalixity](https://github.com/ItsReallyGalixity)
- **Approvers:** [@ItsReallyGalixity](https://github.com/ItsReallyGalixity)
- **Build Process:** Official Windows release binaries are built exclusively via GitHub Actions from tagged commits in this repository (`.github/workflows/release.yml`).

## Privacy & Security
- See [PRIVACY.md](PRIVACY.md) for privacy details.
- See [SECURITY.md](SECURITY.md) for security reporting.
- Licensed under the [MIT License](LICENSE).
