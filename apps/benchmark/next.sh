#!/bin/sh
# Between runs: records memory after the previous run, then restarts the next app with a cold file cache.
# next.sh <device> <results dir> <previous package|-> <previous label> <next package> <next label>
dev=$1; dir=$2
if [ "$3" != "-" ]; then
  printf '%s after ' "$4" >> "$dir/mem.txt"; "$(dirname "$0")/mem.sh" "$dev" "$3" >> "$dir/mem.txt"
fi
adb -s "$dev" shell am force-stop "$5"
adb -s "$dev" shell am start -n "$5/.MainActivity" >/dev/null
sleep 6
# COLD=1 drops the file cache so the photos are read from storage. It also evicts the system photo
# picker's own files, which made it stall on a loaded emulator, so runs default to a warm cache.
if [ "$COLD" = "1" ]; then
  adb -s "$dev" shell "su 0 sh -c 'sync; echo 3 > /proc/sys/vm/drop_caches'"
  sleep 1
fi
printf '%s idle ' "$6" >> "$dir/mem.txt"; "$(dirname "$0")/mem.sh" "$dev" "$5" >> "$dir/mem.txt"
