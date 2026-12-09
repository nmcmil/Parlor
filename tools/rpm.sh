#!/bin/sh
# Build the RPM from a packed tree (run on the build host as luma-dev). ARCH=x64|arm64.
set -e
cd "$(dirname "$0")/.."
A=${ARCH:-x64}; V=$(node -p 'require("./package.json").version'); D=dist/parlor-$V-linux-$A
node tools/build-skin.mjs >/dev/null && node tools/pack.mjs >/dev/null
cp packaging/parlor.sh packaging/com.simplyluma.Parlor.desktop "$D/"; cp assets/parlor-512.png "$D/com.simplyluma.Parlor.png"
mkdir -p rpm/SOURCES; tar -C dist -czf "rpm/SOURCES/parlor-$V-linux-$A.tar.gz" "parlor-$V-linux-$A"
rpmbuild -bb --quiet --define "_topdir $PWD/rpm" --define "ver $V" --define "earch $A" packaging/parlor.spec
ls rpm/RPMS/*/parlor-$V-*.rpm
