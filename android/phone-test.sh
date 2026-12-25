#!/usr/bin/env bash
# Starts a virtual Android phone, installs the app and runs the tests on it. Pictures and logs end up in phone-out/.
set -euo pipefail
SDK="${ANDROID_HOME:?}"; PKG=de.melody.app.test
IMG='system-images;android-35;google_apis;x86_64'
export PATH="$SDK/cmdline-tools/latest/bin:$SDK/platform-tools:$SDK/emulator:$PATH"
# avdmanager and the emulator look in different folders unless both are told where the phone is stored.
export ANDROID_USER_HOME="${RUNNER_TEMP:-/tmp}/melody-android" ANDROID_AVD_HOME="${RUNNER_TEMP:-/tmp}/melody-android/avd"
mkdir -p phone-out "$ANDROID_AVD_HOME"
(yes 2>/dev/null || true) | sdkmanager --install "$IMG" emulator platform-tools > /dev/null
echo no | avdmanager create avd -n melody -k "$IMG" -d pixel_6 --force
emulator -avd melody -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 -partition-size 4096 > phone-out/emulator.log 2>&1 &
EMU=$!
trap 'timeout 20 adb logcat -d > phone-out/logcat.txt 2>/dev/null || true; kill $EMU 2>/dev/null || true' EXIT

ready=
for _ in $(seq 1 120); do
  kill -0 $EMU 2>/dev/null || break
  [ "$(timeout 5 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && { ready=1; break; }
  sleep 2
done
if [ -z "$ready" ]; then echo "Das simulierte Handy ist nicht gestartet:"; tail -60 phone-out/emulator.log; exit 1; fi
echo "Handy bereit nach ${SECONDS} s"

adb shell settings put global window_animation_scale 0
timeout 120 adb install -r -g android/app/build/outputs/apk/release/app-release.apk
timeout 120 adb install -r android/app/build/outputs/apk/androidTest/release/app-release-androidTest.apk
# Three rounds: mistakes in the interplay of app, service and web page often depend on the exact moment.
ok=1
for round in 1 2 3; do
  echo "Runde $round"
  adb shell pm clear "$PKG" > /dev/null # like freshly installed
  timeout 300 adb shell am instrument -w "$PKG.test/androidx.test.runner.AndroidJUnitRunner" | tee phone-out/result.txt || true
  grep -q '^OK (' phone-out/result.txt || { ok=; break; }
done
timeout 60 adb pull "/sdcard/Android/data/$PKG/files/." phone-out/ || true
if [ -z "$ok" ]; then
  echo "===== Protokoll des Handys ====="
  timeout 30 adb logcat -d -v time | grep -E "TestRunner.*(started|finished|failed)|I/Melody|CONSOLE|HardeningEnforcer|MediaFocusControl|FATAL|Background started FGS.*melody|onSessionPlaybackStateChanged.*melody|melody.*(Exception|NotAllowed)|MediaSessionService\(|MSessionImpl|MediaNtf" | tail -400 | cut -c1-300
  exit 1
fi
