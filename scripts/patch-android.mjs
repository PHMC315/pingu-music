import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const androidDir = join(rootDir, 'src-tauri', 'gen', 'android');

if (!existsSync(androidDir)) {
  console.log('src-tauri/gen/android not found; run `npx tauri android init --ci` first.');
  process.exit(0);
}

const gradlePath = join(androidDir, 'app', 'build.gradle.kts');
const gradleSource = readFileSync(gradlePath, 'utf8');
const patchedGradle = gradleSource.replace(
  'manifestPlaceholders["usesCleartextTraffic"] = "false"',
  'manifestPlaceholders["usesCleartextTraffic"] = "true"',
);
if (patchedGradle !== gradleSource) {
  writeFileSync(gradlePath, patchedGradle, 'utf8');
}

const mainActivityPath = join(
  androidDir,
  'app',
  'src',
  'main',
  'java',
  'com',
  'pingumusic',
  'app',
  'MainActivity.kt',
);
mkdirSync(dirname(mainActivityPath), { recursive: true });
writeFileSync(
  mainActivityPath,
  `package com.pingumusic.app

import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.parseColor("#0E0E10")),
      navigationBarStyle = SystemBarStyle.dark(Color.parseColor("#16161A")),
    )
    super.onCreate(savedInstanceState)

    if (Build.VERSION.SDK_INT >= 36) {
      val localNetPerm = "android.permission.ACCESS_LOCAL_NETWORK"
      if (ContextCompat.checkSelfPermission(this, localNetPerm) != PackageManager.PERMISSION_GRANTED) {
        ActivityCompat.requestPermissions(this, arrayOf(localNetPerm), 1001)
      }
    }

    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(Color.parseColor("#0E0E10"))
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, windowInsets ->
      val insets = windowInsets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
      )
      view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }
}
`,
  'utf8',
);

const themesPath = join(
  androidDir,
  'app',
  'src',
  'main',
  'res',
  'values',
  'themes.xml',
);
mkdirSync(dirname(themesPath), { recursive: true });
writeFileSync(
  themesPath,
  `<resources xmlns:tools="http://schemas.android.com/tools">
    <!-- Base application theme. -->
    <style name="Theme.pingu_music" parent="Theme.Material3.DayNight.NoActionBar">
        <item name="android:windowBackground">#0E0E10</item>
        <item name="android:statusBarColor">#0E0E10</item>
        <item name="android:navigationBarColor">#16161A</item>
        <item name="android:windowLightStatusBar">false</item>
    </style>
</resources>
`,
  'utf8',
);

const filePathsDir = join(androidDir, 'app', 'src', 'main', 'res', 'xml');
mkdirSync(filePathsDir, { recursive: true });
writeFileSync(
  join(filePathsDir, 'file_paths.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <cache-path name="updates" path="updates/" />
</paths>
`,
  'utf8',
);

const manifestPath = join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
if (existsSync(manifestPath)) {
  let manifest = readFileSync(manifestPath, 'utf8');
  if (!manifest.includes('android.permission.ACCESS_LOCAL_NETWORK')) {
    manifest = manifest.replace(
      '<application',
      '    <uses-permission android:name="android.permission.ACCESS_LOCAL_NETWORK" />\n    <application',
    );
  }
  if (!manifest.includes('android.permission.REQUEST_INSTALL_PACKAGES')) {
    manifest = manifest.replace(
      '<application',
      '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <application',
    );
  }
  if (!manifest.includes('androidx.core.content.FileProvider')) {
    manifest = manifest.replace(
      '</application>',
      `        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>
    </application>`,
    );
  }
  writeFileSync(manifestPath, manifest, 'utf8');
}

console.log('Patched Android project: build.gradle.kts, MainActivity.kt, themes.xml, AndroidManifest.xml, file_paths.xml');
