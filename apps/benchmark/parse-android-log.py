"""Reads `adb logcat -v epoch -b main,events` output and prints one CSV row per picker run.

open_ms:   button press in JavaScript until the photo picker activity resumed.
result_ms: the photo picker finished (the user tapped Done) until the result reached JavaScript.
"""
import re
import sys

START = re.compile(r'^\s*(\d+\.\d+).*PICKBENCH start label="([^"]+)"')
DONE = re.compile(r'^\s*(\d+\.\d+).*PICKBENCH done label="([^"]+)" n=(\d+) bytes=(\d+) dims=(\S+)')
RESUMED = re.compile(r'^\s*(\d+\.\d+).*wm_on_resume_called: \[\d+,com\.android\.photopicker\.MainActivity')
FINISHED = re.compile(r'^\s*(\d+\.\d+).*wm_finish_activity: .*photopicker\.MainActivity,app-request')

def main(path, run_name):
    run = {}
    for line in open(path, errors='replace'):
        if m := START.match(line):
            run = {'label': m[2], 'start': float(m[1])}
        elif (m := RESUMED.match(line)) and 'start' in run and 'resumed' not in run:
            run['resumed'] = float(m[1])
        elif (m := FINISHED.match(line)) and 'start' in run:
            run['finished'] = float(m[1])
        elif (m := DONE.match(line)) and run.get('label') == m[2]:
            open_ms = round((run['resumed'] - run['start']) * 1000) if 'resumed' in run else ''
            result_ms = round((float(m[1]) - run['finished']) * 1000) if 'finished' in run else ''
            print(f'{run_name},{m[2]},{m[3]},{m[4]},{open_ms},{result_ms},{m[5]}')
            run = {}

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else '')
