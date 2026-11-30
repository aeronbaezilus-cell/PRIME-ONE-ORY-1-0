# Prime One — Windows 11 & Cloud Hi-Fi Music Player

Prime One is a 1920 × 1080 widescreen desktop and cloud Hi-Fi music player with local folder scanning, static audio waveforms, ID3 tag & artwork editing, Google Drive cloud storage & cross-device sync, a 5-band Equalizer, and DIY UI styling.

---

## Creating the Windows 11 App (.exe) on GitHub

`Prime-One-GitHub-App.zip` contains strictly the files needed to build Prime One for Windows 11 on GitHub (clean source, Electron Windows 11 config, custom app icon cover, and `.github/workflows/build-windows-app.yml`):

1. **Create a new repository** on GitHub (e.g., `prime-one-windows-app`).
2. **Unzip `Prime-One-GitHub-App.zip`** on your computer, open **inside** the extracted folder, enable **Show hidden files** (so `.github` and `.gitignore` are included), select all (`Ctrl+A`), and drag them into GitHub's **Add file → Upload files** page — then click **Commit changes**.
3. Open your repository's **Actions** tab → select **Build Prime One Windows 11 App** → click **Run workflow** (or wait for the automatic push run).
4. When complete, download **`prime-one-windows-11-app`** from **Artifacts** to get your Windows 11 installer & portable `.exe`.

### Included Configurations
- **Windows 11 Desktop Window**: 1920 × 1080 widescreen Full HD default (`electron/main.cjs`, `electron/builder.json`, `npm run build:win`).
- **Windows 11 App Icon Cover**: `electron/icon.ico`, `electron/icon.png`, and `public/windows-app-icon.png`.

---

## Running Full-Stack Locally

```bash
npm install
npm run build
npm start
```
