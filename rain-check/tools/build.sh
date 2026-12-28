#!/bin/bash
# Usage: VC=1 VN=1.0 UPD=https://raw.githubusercontent.com/<user>/next-train/main/rain-check/ ./tools/build.sh
# Needs r8.jar, android-all.jar and apksig.jar in $TOOLS, and the signing key folder in $KS.
set -e
cd "$(dirname "$0")/.."; ROOT=$PWD
TOOLS=${TOOLS:-/tmp/tools}; KS=${KS:-/mnt/project-files/next-train/signing}
export JAVA_TOOL_OPTIONS= _JAVA_OPTIONS=
: "${VC:?set VC}" "${VN:?set VN}"; UPD=${UPD:-__UPDATE_BASE__}
B=$(mktemp -d); trap 'rm -rf "$B"' EXIT; mkdir -p $B/{gen,cls,dex,sign,stage}
cp -r app/src/. $B/gen/
sed -i "s|__VC__|$VC|; s|\"__UPDATE_BASE__\"|\"$UPD\"|" $B/gen/au/dave/raincheck/MainActivity.java
JH=$(dirname $(dirname $(readlink -f $(which javac))))
javac -nowarn --release 8 -cp $TOOLS/android-all.jar -d $B/cls $B/gen/au/dave/raincheck/*.java
java -cp $TOOLS/r8.jar com.android.tools.r8.D8 --release --min-api 24 --lib $JH --lib $TOOLS/android-all.jar --output $B/dex $(find $B/cls -name '*.class')
python3 tools/mkres.py $B/stage
A=app/assets
python3 tools/zipalign.py $B/unsigned.apk $B/stage/AndroidManifest.xml=AndroidManifest.xml $B/stage/resources.arsc=resources.arsc $B/stage/res/mipmap/ic.png=res/mipmap/ic.png $B/dex/classes.dex=classes.dex \
  $A/index.html=assets/index.html $A/app.js=assets/app.js $A/core.js=assets/core.js $A/places.js=assets/places.js $A/maps.js=assets/maps.js
X="--add-exports java.base/sun.security.x509=ALL-UNNAMED"
javac -nowarn -cp $TOOLS/apksig.jar -d $B/sign tools/signer/Sign.java
java $X -cp $TOOLS/apksig.jar:$B/sign Sign $KS/nexttrain.p12 "$(cat $KS/password.txt)" $B/unsigned.apk RainCheck.apk
ls -la RainCheck.apk
