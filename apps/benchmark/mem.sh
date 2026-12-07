#!/bin/sh
# Prints the app's current and peak resident memory in MB: mem.sh <device> <package>
pid=$(adb -s "$1" shell pidof "$2")
[ -z "$pid" ] && { echo "not running"; exit 1; }
adb -s "$1" shell cat /proc/"$pid"/status | awk '/VmRSS|VmHWM/ { printf "%s %.0f MB  ", $1, $2 / 1024 } END { print "" }'
