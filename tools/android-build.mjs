#!/usr/bin/env node
/**
 * Builds the Android app (android/) into android/dist/app.apk, then puts it into out/main/phone/app.apk
 * (the phone server hands that one file out; the package already includes out/**).
 * Needs JDK 17, the Android SDK and Gradle; `npm run phone:build` does not. A later phone:build keeps copying it.
 *   npm run android:build
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = os.homedir();
const win = process.platform === 'win32';
const pick = (...c) => c.find((p) => p && fs.existsSync(p));
const gradle = process.env.GRADLE ?? pick(win ? path.join(home, 'tools/gradle-8.14.3/bin/gradle.bat') : '', win ? '' : '/usr/bin/gradle') ?? (win ? 'gradle.bat' : 'gradle');
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? pick(path.join(home, 'AppData/Local/Android/Sdk'), path.join(home, 'Android/Sdk'));
if (!sdk) { console.error('No Android SDK found: set ANDROID_HOME.'); process.exit(1); }
const r = spawnSync(gradle, ['--max-workers=6', '-q', 'testDebugUnitTest', 'assembleRelease'], { cwd: path.join(root, 'android'), stdio: 'inherit', shell: win, env: { ...process.env, ANDROID_HOME: sdk } });
// The daemon would otherwise stay in memory.
spawnSync(gradle, ['--stop'], { cwd: path.join(root, 'android'), stdio: 'ignore', shell: win, env: { ...process.env, ANDROID_HOME: sdk } });
if (r.status !== 0) process.exit(r.status ?? 1);
const apk = path.join(root, 'android/app/build/outputs/apk/release/app-release.apk');
if (!fs.existsSync(apk)) { console.error('Build finished but no APK at ' + apk); process.exit(1); }
const dist = path.join(root, 'android/dist/app.apk');
fs.mkdirSync(path.dirname(dist), { recursive: true });
fs.copyFileSync(apk, dist);
const out = path.join(root, 'out/main/phone/app.apk');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.copyFileSync(dist, out);
console.log(`android app: ${path.relative(root, dist)} (${(fs.statSync(dist).size / 1024).toFixed(0)} KB), copied to out/main/phone/app.apk`);
