#!/usr/bin/env bash
set -euo pipefail

mkdir -p android-standalone-evidence
APK="android/app/build/outputs/apk/release/app-release.apk"
test -s "$APK" || { echo "FAIL: standalone release candidate missing"; exit 1; }

# Inspect once; zip/unzip piped through grep -q can falsely fail with SIGPIPE.
APK_CONTENTS="$(unzip -Z1 "$APK")"
grep -Fxq 'assets/index.android.bundle' <<< "$APK_CONTENTS" || {
  echo "FAIL: standalone APK missing embedded JS"; exit 1;
}
grep -Eq '^lib/(arm64-v8a|armeabi-v7a)/[^/]+[.]so$' <<< "$APK_CONTENTS" || {
  echo "FAIL: standalone APK missing native Android phone libraries"; exit 1;
}
echo "PASS: standalone JS bundle and native phone libraries verified"

# Emulator is an isolated CI runner. Do not start Metro or connect to production.
adb_call() { timeout 75 adb "$@"; }
capture() {
  local label="$1"
  timeout 60 adb logcat -d -t 1500 > "android-standalone-evidence/$label-logcat.txt" || true
  timeout 45 adb shell dumpsys activity activities > "android-standalone-evidence/$label-activity.txt" || true
  timeout 45 adb shell dumpsys window windows > "android-standalone-evidence/$label-window.txt" || true
  timeout 45 adb shell screencap -p /sdcard/mali-ci-screen.png || true
  timeout 45 adb pull /sdcard/mali-ci-screen.png "android-standalone-evidence/$label-screen.png" || true
}
fail() {
  echo "FAIL: $1"
  capture "failure" || true
  exit 1
}
read_focus() {
  local win_dump disp_dump act_dump
  win_dump="$(adb_call shell dumpsys window windows)" || return 1
  disp_dump="$(adb_call shell dumpsys window displays 2>/dev/null || true)"
  act_dump="$(adb_call shell dumpsys activity activities)" || return 1
  printf '%s\n%s\n%s\n' "$win_dump" "$disp_dump" "$act_dump" | grep -E 'mCurrentFocus=' | tail -n 1 || true
}
check_app() {
  local label="$1" pid activities focus attempt
  # A process PID alone is not proof of a usable screen: system ANR dialogs
  # can obscure Mali while its process and Activity remain alive.
  sleep 20
  pid="$(adb_call shell pidof com.aybholiday.mali | tr -d '\r')" || fail "$label: adb pidof timed out"
  [[ -n "$pid" ]] || fail "$label: Mali did not stay running"
  capture "$label"
  activities="$(cat "android-standalone-evidence/$label-activity.txt" 2>/dev/null || true)"
  grep -Eq '(ResumedActivity|topResumedActivity|mResumedActivity): .*com[.]aybholiday[.]mali' <<< "$activities" ||
    fail "$label: Mali is not the resumed Activity"
  if grep -Eqi 'Window #[0-9]+.*(Application Not Responding|isn.t responding)' \
      "android-standalone-evidence/$label-window.txt"; then
    fail "$label: Android ANR dialog is present over Mali"
  fi
  # Require the actual focused window, not just an Activity record. AOSP can
  # show "Process system isn't responding" over a healthy Mali process.
  # Android 11+ prints mCurrentFocus under activity activities / window displays
  # rather than `dumpsys window windows`.
  focus="$(cat "android-standalone-evidence/$label-window.txt" "android-standalone-evidence/$label-activity.txt" 2>/dev/null | grep -E 'mCurrentFocus=' | tail -n 1 || true)"
  for attempt in 1 2 3; do
    if [[ "$focus" == *"Application Not Responding"* || "$focus" == *"isn't responding"* ]]; then
      fail "$label: Android ANR dialog has focus: $focus"
    fi
    [[ "$focus" == *"com.aybholiday.mali"* ]] && break
    [[ "$attempt" -eq 3 ]] && break
    sleep 5
    focus="$(read_focus)" || fail "$label: cannot inspect focused Android window"
  done
  printf '%s\n' "$focus" > "android-standalone-evidence/$label-focus.txt"
  [[ "$focus" == *"com.aybholiday.mali"* ]] ||
    fail "$label: Mali is not the focused window: ${focus:-missing mCurrentFocus}"
  if grep -Eqi 'Unable to load script|Failed to connect to development server|Could not connect to development server' \
      "android-standalone-evidence/$label-logcat.txt"; then
    fail "$label: app attempted Metro/dev server connection"
  fi
  echo "PASS: $label Mali resumed and focused (PID $pid), no blocking Android dialog"
}
echo "Step 1: wait for clean emulator"
timeout 90 adb wait-for-device || fail "Android emulator ADB unavailable"
adb_call shell input keyevent KEYCODE_WAKEUP || true
adb_call shell wm dismiss-keyguard || true
adb_call logcat -c || true
echo "Step 2: install signed standalone APK"
# The emulator runner can report boot-completed before Android package manager
# has recovered from its cold-start workload. Wait for that service explicitly.
wait_package_manager() {
  local attempt result
  for attempt in $(seq 1 15); do
    result="$(timeout 20 adb shell service check package 2>&1 || true)"
    if [[ "$result" == *"Service package: found"* ]]; then
      return 0
    fi
    echo "Waiting for Android package service ($attempt/15): $result"
    sleep 5
  done
  return 1
}
wait_package_manager || fail "Android package manager service did not become ready"
# ADB push is separate from PackageManager to distinguish transfer errors from
# installation failures. Verify the file exists on the isolated emulator.
timeout 300 adb push "$APK" /data/local/tmp/mali-release.apk ||
  fail "APK transfer to emulator timed out"
adb_call shell ls -l /data/local/tmp/mali-release.apk > android-standalone-evidence/pushed-apk.txt ||
  fail "Transferred APK missing on emulator"
# Retry at most once ONLY for an emulator service transport interruption.
# INSTALL_FAILED_* and signature/package validation errors are hard failures.
installed=false
for attempt in 1 2; do
  if timeout 240 adb shell pm install -r /data/local/tmp/mali-release.apk > android-standalone-evidence/install.txt 2>&1; then
    if grep -Eq '^Success[[:space:]]*$' android-standalone-evidence/install.txt; then
      installed=true
      break
    fi
  fi
  echo "APK install attempt $attempt failed:"
  cat android-standalone-evidence/install.txt
  cp android-standalone-evidence/install.txt "android-standalone-evidence/install-attempt-$attempt.txt"
  if [[ "$attempt" -eq 2 ]] ||
    ! grep -Eqi 'Broken pipe|Failure calling service package|DeadObjectException|Package manager has died|service package.*not found' android-standalone-evidence/install.txt; then
    fail "Android rejected APK or package installer failed (see install-attempt-$attempt.txt)"
  fi
  echo "Detected transient emulator package-service disconnect; retrying once after recovery."
  timeout 45 adb wait-for-device || fail "Emulator ADB did not recover"
  wait_package_manager || fail "Package manager did not recover after transient disconnect"
  sleep 10
done
[[ "$installed" == true ]] || fail "APK installation did not succeed"
adb_call shell pm path com.aybholiday.mali > android-standalone-evidence/installed-package.txt ||
  fail "PackageManager cannot report Mali APK after installation"
grep -q '^package:' android-standalone-evidence/installed-package.txt ||
  fail "PackageManager has no installed Mali package after installation"
adb_call shell rm /data/local/tmp/mali-release.apk || true
echo "Step 3: launch Mali Android release with no Metro"
# Give Android's post-install broadcast storm (PermissionController, MediaProvider, Launcher, SystemUI) time to settle before cold launching Mali.
timeout 45 adb shell am wait-for-broadcast-idle >/dev/null 2>&1 || true
sleep 15
adb_call shell am force-stop com.aybholiday.mali || true
adb_call shell am start -n com.aybholiday.mali/.MainActivity ||
  fail "Mali MainActivity could not start"
check_app "first"
echo "Step 4: force-stop and relaunch independently"
adb_call shell am force-stop com.aybholiday.mali ||
  fail "force-stop unsuccessful"
adb_call logcat -c || true
adb_call shell am start -n com.aybholiday.mali/.MainActivity ||
  fail "restart failed"
check_app "second"
echo "PASS: Mali ARM64-capable standalone Android APK installed and launched twice without Metro"
echo "NOTE: simulator smoke proof only; production signing, full native finance E2E and real-device acceptance remain separate"