import fs from 'fs';
import path from 'path';

const projectRoot = process.cwd();
const androidResDir = path.join(projectRoot, 'android', 'app', 'src', 'main', 'res');
const manifestPath = path.join(projectRoot, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const customResDir = path.join(projectRoot, 'android-config', 'res');

if (!fs.existsSync(manifestPath)) {
  console.error('Android project not found. Run "npx cap add android" first.');
  process.exit(1);
}

// 1. Copy prebuilt custom Prime One resources if present in android-config/res
function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function removeStaleCapSplashImages() {
  for (const dirEntry of fs.readdirSync(androidResDir, { withFileTypes: true })) {
    if (dirEntry.isDirectory() && dirEntry.name.startsWith('drawable')) {
      for (const staleName of ['splash.png', 'splash.webp']) {
        const staleSplash = path.join(androidResDir, dirEntry.name, staleName);
        if (fs.existsSync(staleSplash)) {
          fs.unlinkSync(staleSplash);
        }
      }
    }
  }
}

async function generateAndroidIconsFromPublicAssets() {
  const androidIconPng = path.join(projectRoot, 'public', 'android-app-icon.png');
  const legacyIconPng = path.join(projectRoot, 'public', 'pwa-512x512.png');
  const iconSvg = path.join(projectRoot, 'public', 'icon.svg');
  const iconSrc = fs.existsSync(androidIconPng)
    ? androidIconPng
    : fs.existsSync(legacyIconPng)
    ? legacyIconPng
    : iconSvg;
  const androidCoverPng = path.join(projectRoot, 'public', 'android-app-cover.png');
  const legacyCoverPng = path.join(projectRoot, 'public', 'app-cover.png');
  const coverSrc = fs.existsSync(androidCoverPng)
    ? androidCoverPng
    : fs.existsSync(legacyCoverPng)
    ? legacyCoverPng
    : iconSrc;

  if (!fs.existsSync(iconSrc)) {
    console.warn('Skipping Android icon generation: public/android-app-icon.png not found.');
    return;
  }

  let sharpLib = null;
  try {
    const mod = await import('sharp');
    sharpLib = mod.default || mod;
  } catch {
    sharpLib = null;
  }

  const mipmapDensities = [
    { dir: 'mipmap-mdpi', legacy: 48, fg: 108 },
    { dir: 'mipmap-hdpi', legacy: 72, fg: 162 },
    { dir: 'mipmap-xhdpi', legacy: 96, fg: 216 },
    { dir: 'mipmap-xxhdpi', legacy: 144, fg: 324 },
    { dir: 'mipmap-xxxhdpi', legacy: 192, fg: 432 },
  ];

  const notifDensities = [
    { dir: 'drawable-mdpi', size: 24 },
    { dir: 'drawable-hdpi', size: 36 },
    { dir: 'drawable-xhdpi', size: 48 },
    { dir: 'drawable-xxhdpi', size: 72 },
  ];

  if (sharpLib) {
    for (const d of mipmapDensities) {
      const outDir = path.join(androidResDir, d.dir);
      fs.mkdirSync(outDir, { recursive: true });

      const radius = Math.max(4, Math.round(d.legacy / 5));
      const roundedMask = Buffer.from(
        `<svg width="${d.legacy}" height="${d.legacy}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${d.legacy}" height="${d.legacy}" rx="${radius}" ry="${radius}" fill="#ffffff"/></svg>`
      );
      await sharpLib(iconSrc)
        .resize(d.legacy, d.legacy, { fit: 'cover' })
        .ensureAlpha()
        .composite([{ input: roundedMask, blend: 'dest-in' }])
        .png()
        .toFile(path.join(outDir, 'ic_launcher.png'));

      const circleMask = Buffer.from(
        `<svg width="${d.legacy}" height="${d.legacy}" xmlns="http://www.w3.org/2000/svg"><circle cx="${d.legacy / 2}" cy="${d.legacy / 2}" r="${d.legacy / 2}" fill="#ffffff"/></svg>`
      );
      await sharpLib(iconSrc)
        .resize(d.legacy, d.legacy, { fit: 'cover' })
        .ensureAlpha()
        .composite([{ input: circleMask, blend: 'dest-in' }])
        .png()
        .toFile(path.join(outDir, 'ic_launcher_round.png'));

      const innerSize = Math.round(d.fg * 0.68);
      const innerR = Math.max(6, Math.round(innerSize / 6));
      const fgInnerMask = Buffer.from(
        `<svg width="${innerSize}" height="${innerSize}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${innerSize}" height="${innerSize}" rx="${innerR}" ry="${innerR}" fill="#ffffff"/></svg>`
      );
      const innerBuf = await sharpLib(iconSrc)
        .resize(innerSize, innerSize, { fit: 'cover' })
        .ensureAlpha()
        .composite([{ input: fgInnerMask, blend: 'dest-in' }])
        .png()
        .toBuffer();

      await sharpLib({
        create: {
          width: d.fg,
          height: d.fg,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite([{ input: innerBuf, gravity: 'center' }])
        .png()
        .toFile(path.join(outDir, 'ic_launcher_foreground.png'));
    }

    for (const nd of notifDensities) {
      const outDir = path.join(androidResDir, nd.dir);
      fs.mkdirSync(outDir, { recursive: true });
      const noteSvg = Buffer.from(
        `<svg viewBox="0 0 24 24" width="${nd.size}" height="${nd.size}" xmlns="http://www.w3.org/2000/svg"><path fill="#ffffff" d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>`
      );
      await sharpLib(noteSvg).png().toFile(path.join(outDir, 'ic_stat_music_note.png'));
    }

    const drawableDir = path.join(androidResDir, 'drawable');
    fs.mkdirSync(drawableDir, { recursive: true });
    removeStaleCapSplashImages();
    await sharpLib(coverSrc)
      .resize(1080, 1920, { fit: 'contain', background: '#000000' })
      .jpeg({ quality: 92 })
      .toFile(path.join(drawableDir, 'splash.jpg'));
  } else {
    // Fallback copy if Sharp isn't installed locally
    for (const d of mipmapDensities) {
      const outDir = path.join(androidResDir, d.dir);
      fs.mkdirSync(outDir, { recursive: true });
      fs.copyFileSync(iconSrc, path.join(outDir, 'ic_launcher.png'));
      fs.copyFileSync(iconSrc, path.join(outDir, 'ic_launcher_round.png'));
      fs.copyFileSync(iconSrc, path.join(outDir, 'ic_launcher_foreground.png'));
    }
    const drawableDir = path.join(androidResDir, 'drawable');
    fs.mkdirSync(drawableDir, { recursive: true });
    removeStaleCapSplashImages();
    fs.copyFileSync(coverSrc, path.join(drawableDir, 'splash.png'));
  }
}

if (fs.existsSync(path.join(customResDir, 'mipmap-xxxhdpi', 'ic_launcher.png'))) {
  if (fs.existsSync(path.join(customResDir, 'drawable', 'splash.jpg'))) {
    removeStaleCapSplashImages();
  }
  copyRecursive(customResDir, androidResDir);
} else {
  await generateAndroidIconsFromPublicAssets();
}

// 2. Ensure adaptive icon background & XMLs match Prime One Android pure black cover (#000000)
const valuesDir = path.join(androidResDir, 'values');
fs.mkdirSync(valuesDir, { recursive: true });
const bgValuesPath = path.join(valuesDir, 'ic_launcher_background.xml');
fs.writeFileSync(
  bgValuesPath,
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#000000</color>\n</resources>\n`,
  'utf8'
);

const anydpiDir = path.join(androidResDir, 'mipmap-anydpi-v26');
fs.mkdirSync(anydpiDir, { recursive: true });
const adaptiveIconXml = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background" />\n    <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n</adaptive-icon>\n`;
fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveIconXml, 'utf8');
fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveIconXml, 'utf8');

// 3. Patch AndroidManifest.xml safely (preserving AGP 8+ structure & FileProvider)
let manifest = fs.readFileSync(manifestPath, 'utf8');

const requiredPermissions = [
  `<uses-permission android:name="android.permission.INTERNET" />`,
  `<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />`,
  `<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />`,
  `<uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />`,
  `<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />`,
  `<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />`,
  `<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />`,
  `<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />`,
  `<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />`,
  `<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />`,
  `<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />`,
  `<uses-permission android:name="android.permission.WAKE_LOCK" />`,
  `<uses-permission android:name="android.permission.RECORD_AUDIO" />`,
  `<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />`,
  `<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />`,
  `<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />`,
];

for (const permTag of requiredPermissions) {
  const nameMatch = permTag.match(/android:name="([^"]+)"/);
  const permName = nameMatch ? nameMatch[1] : '';
  if (permName && !manifest.includes(`android:name="${permName}"`)) {
    manifest = manifest.replace('</manifest>', `    ${permTag}\n</manifest>`);
  }
}

// Add audio/* VIEW intent-filter inside MainActivity if missing
if (!manifest.includes('android:mimeType="audio/*"')) {
  const audioIntent = `            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="audio/*" />
            </intent-filter>`;
  manifest = manifest.replace('</activity>', `${audioIntent}\n        </activity>`);
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('Applied Prime One AndroidManifest permissions & launcher/splash resources.');
