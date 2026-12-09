#!/usr/bin/env bash
# Keeps the USB port forwards to the phone alive (development only).
# Some phones (e.g. Samsung) briefly reset the USB link on screen lock or USB
# mode change, which wipes `adb reverse`. This re-applies the forwards.
# Usage: scripts/phone-ports-watch.sh   (Ctrl+C to stop)
export PATH="${ANDROID_HOME:-$HOME/Android/Sdk}/platform-tools:$PATH"
PORTS=(54321 8080 8081)

while true; do
  if adb get-state >/dev/null 2>&1; then
    current=$(adb reverse --list 2>/dev/null)
    for p in "${PORTS[@]}"; do
      if ! grep -q "tcp:$p tcp:$p" <<<"$current"; then
        adb reverse "tcp:$p" "tcp:$p" >/dev/null 2>&1 && echo "$(date +%T) restored port $p"
      fi
    done
  fi
  sleep 3
done
