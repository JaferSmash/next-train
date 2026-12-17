#!/bin/bash
# Usage: VC=4 VN=1.3 UPD=https://raw.githubusercontent.com/<user>/next-train/main/ ./build.sh
set -e
cd /home/user/build
export JAVA_TOOL_OPTIONS= _JAVA_OPTIONS=
: "${VC:?set VC}" "${VN:?set VN}"; UPD=${UPD:-__UPDATE_BASE__}
rm -rf cls dex gen && mkdir -p cls dex gen
cp -r app/src/. gen/
sed -i "s|__VC__|$VC|; s|\"__UPDATE_BASE__\"|\"$UPD\"|" gen/au/dave/nexttrain/MainActivity.java
JH=$(dirname $(dirname $(readlink -f $(which javac))))
javac -nowarn --release 8 -cp /tmp/tools/android-all.jar -d cls gen/au/dave/nexttrain/*.java 2>&1 | grep -v "^warning\|^Note\|Picked\|^[0-9]* warning" || true
java -cp /tmp/tools/r8.jar com.android.tools.r8.D8 --release --min-api 24 --lib $JH --lib /tmp/tools/android-all.jar --output dex $(find cls -name '*.class') 2>&1 | grep -v Picked || true
test -s dex/classes.dex
python3 mkres.py stage >/dev/null
A=app/assets
python3 zipalign.py unsigned.apk stage/AndroidManifest.xml=AndroidManifest.xml stage/resources.arsc=resources.arsc stage/res/mipmap/ic.png=res/mipmap/ic.png dex/classes.dex=classes.dex \
  $A/index.html=assets/index.html $A/app.js=assets/app.js $A/core.js=assets/core.js $A/data.js=assets/data.js
KS=/mnt/project-files/next-train/signing
java --add-exports java.base/sun.security.x509=ALL-UNNAMED -cp /tmp/tools/apksig.jar:signer Sign $KS/nexttrain.p12 "$(cat $KS/password.txt)" unsigned.apk NextTrain.apk 2>&1 | grep -v Picked
ls -la NextTrain.apk
