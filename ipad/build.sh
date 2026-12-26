#!/bin/bash
set -euo pipefail
sdk=iphoneos
arch=arm64
flags=(-O -whole-module-optimization)
out=build/YuStudy.app
suffix=""
platform=iPhoneOS
if [[ "$1" = simulator ]]; then
  sdk=iphonesimulator
  arch=$(uname -m)
  suffix=-simulator
  flags=(-D SIM_CHECK -Onone)
  platform=iPhoneSimulator
  out=build/sim/YuStudy.app
fi
mkdir -p "$out"
xcrun --sdk "$sdk" swiftc -swift-version 5 -parse-as-library -sdk "$(xcrun --sdk "$sdk" --show-sdk-path)" \
  -target "$arch-apple-ios18.0$suffix" "${flags[@]}" -module-name YuStudy ipad/*.swift -o "$out/YuStudy"
cp ipad/Info.plist "$out/Info.plist"
/usr/libexec/PlistBuddy -c 'Add :CFBundleSupportedPlatforms array' -c "Add :CFBundleSupportedPlatforms:0 string $platform" \
  -c "Add :DTPlatformName string $sdk" -c "Add :DTSDKName string $sdk$(xcrun --sdk "$sdk" --show-sdk-version)" "$out/Info.plist"
plutil -lint "$out/Info.plist"
for item in 76:76 76@2x:152 83.5@2x:167 40:40 40@2x:80 29:29 29@2x:58; do
  px=${item#*:}
  sips -z "$px" "$px" public/icon-512.png --out "$out/AppIcon${item%:*}.png" >/dev/null
done
if [[ "$1" = simulator ]]; then
  cp -R dist "$out/Web"
  node ipad/probe.mjs "$out/Web"
  cp ipad/check.js "$out/Web/"
  mkdir -p "$out/Web/proof-src"
  cp src/*.js "$out/Web/proof-src/"
else
  xcrun strip -x "$out/YuStudy"
fi
codesign --force --sign - --timestamp=none "$out"
codesign -vvv --verify "$out"
file "$out/YuStudy"
shasum -a 256 "$out/YuStudy"
