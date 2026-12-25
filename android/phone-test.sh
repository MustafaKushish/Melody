#!/usr/bin/env bash
# Starts a virtual Android phone, installs the app and runs the tests on it. Pictures end up in phone-out/.
set -euo pipefail
SDK="${ANDROID_HOME:?}"; PKG=de.melody.app.test
IMG='system-images;android-35;google_apis;x86_64'
export PATH="$SDK/cmdline-tools/latest/bin:$SDK/platform-tools:$SDK/emulator:$PATH"
(yes || true) | sdkmanager --install "$IMG" emulator platform-tools > /dev/null
echo no | avdmanager create avd -n melody -k "$IMG" -d pixel_6 --force
emulator -avd melody -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 > emulator.log 2>&1 &
EMU=$!
trap 'mkdir -p phone-out; adb logcat -d > phone-out/logcat.txt || true; cp emulator.log phone-out/ || true; kill $EMU || true' EXIT
timeout 300 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb shell settings put global window_animation_scale 0
adb install -r -g android/app/build/outputs/apk/release/app-release.apk
adb install -r android/app/build/outputs/apk/androidTest/release/app-release-androidTest.apk
adb shell am instrument -w "$PKG.test/androidx.test.runner.AndroidJUnitRunner" | tee result.txt
mkdir -p phone-out
adb pull "/sdcard/Android/data/$PKG/files/." phone-out/ || true
grep -q '^OK (' result.txt
