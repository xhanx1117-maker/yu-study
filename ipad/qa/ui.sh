#!/bin/bash
set -euo pipefail
mkdir -p build/interactions
id=$(cat build/udid)
if ! ruby -rxcodeproj -e 'puts Xcodeproj::VERSION'; then
  gem install xcodeproj -v 1.27.0 --user-install --no-document
fi
ruby ipad/qa/ui.rb
xcrun simctl terminate "$id" com.yustudy.pencil || true
xcrun simctl uninstall "$id" com.yustudy.pencil
set +e
xcodebuild -project Finger.xcodeproj -scheme YuStudy -destination "platform=iOS Simulator,id=$id" -parallel-testing-enabled NO \
  -resultBundlePath build/Touch.xcresult -derivedDataPath build/Touch -only-testing:FingerTests test \
  >build/interactions/ui.log 2>&1
code=$?
set -e
tail -n 28 build/interactions/ui.log
xcrun simctl io "$id" screenshot build/interactions/end.png || true
if [ -d build/Touch.xcresult ]; then
  xcrun xcresulttool export attachments --path build/Touch.xcresult --output-path build/interactions/shots || \
  xcrun xcresulttool export attachments --path build/Touch.xcresult --output-path build/interactions/images || true
fi
exit "$code"
