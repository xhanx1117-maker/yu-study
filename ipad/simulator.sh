#!/bin/bash
set -euo pipefail
mkdir -p build/checks
id=$(xcrun simctl list devices available -j | python3 -c "import json,sys;ds=json.load(sys.stdin)['devices'];p=[(tuple(map(int,os.split('iOS-')[1].split('-'))),d) for os,li in ds.items() if 'iOS-' in os for d in li if 'iPad' in d['name']];vers,v=max(p,key=lambda t:('Pro 11' in t[1]['name'] and 'M5' in t[1]['name'], 'Pro 11' in t[1]['name'], t[0]));print(v['name'],vers,file=sys.stderr);print(v['udid'])")
echo "$id" > build/udid
bash ipad/build.sh simulator
xcrun simctl boot "$id"
xcrun simctl bootstatus "$id" -b
xcrun simctl install "$id" build/sim/YuStudy.app
app=com.yustudy.pencil
docs="$(xcrun simctl get_app_container "$id" "$app" data)/Documents"
xcrun simctl launch --stdout="$docs/stdout.log" --stderr="$docs/stderr.log" "$id" "$app" -AppleLanguages '(ko)' -AppleLocale ko_KR
for n in $(seq 1 150); do
  if [ -f "$docs/passed.txt" ] || [ -f "$docs/failed.txt" ]; then break; fi
  sleep 1
done
sleep 1
if [ -f "$docs/passed.txt" ]; then
  xcrun simctl terminate "$id" "$app"
  xcrun simctl launch "$id" "$app" -AppleLanguages '(ko)' -AppleLocale ko_KR -CheckReopen
  for n in $(seq 1 40); do
    if [ -f "$docs/restart.txt" ] || [ -f "$docs/failed.txt" ]; then break; fi
    sleep 1
  done
else
  find ~/Library/Logs/DiagnosticReports -name 'YuStudy*' -type f -exec cp {} build/checks/ \; || true
fi
xcrun simctl io "$id" screenshot build/checks/screen.png || true
cp -R "$docs/." build/checks/
tail -c 3500 "$docs"/stderr.log || true
cat "$docs"/*.txt || true
test -f "$docs/passed.txt"
test -f "$docs/restart.txt"
