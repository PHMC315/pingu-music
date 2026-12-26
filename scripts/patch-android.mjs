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

import android.graphics.Color
import android.os.Bundle
import android.view.View
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.parseColor("#0E0E10")),
      navigationBarStyle = SystemBarStyle.dark(Color.parseColor("#16161A")),
    )
    super.onCreate(savedInstanceState)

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

console.log('Patched Android project: build.gradle.kts, MainActivity.kt, themes.xml');
