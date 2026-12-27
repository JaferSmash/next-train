#!/bin/bash
# Usage: VC=1 VN=1.0 UPD=https://raw.githubusercontent.com/<user>/next-train/main/mozzie-meter/ ./tools/build.sh
# Needs r8.jar, android-all.jar, apksig.jar and aapt2 in $TOOLS, and the signing key folder in $KS.
# Where Google's download site is blocked, apktool-lib on Maven Central has a copy of aapt2 inside, in prebuilt/linux/.
set -e
cd "$(dirname "$0")/.."
TOOLS=${TOOLS:-/tmp/tools}; KS=${KS:-/mnt/project-files/next-train/signing}
export JAVA_TOOL_OPTIONS= _JAVA_OPTIONS=
: "${VC:?set VC}" "${VN:?set VN}"; UPD=${UPD:-__UPDATE_BASE__}
B=$(mktemp -d); trap 'rm -rf "$B"' EXIT; mkdir -p $B/{gen,cls,dex,sign,x}
cp -r app/src/. $B/gen/
sed -i "s|__VC__|$VC|; s|__VN__|$VN|; s|\"__UPDATE_BASE__\"|\"$UPD\"|" $B/gen/au/dave/mozziemeter/MainActivity.java
$TOOLS/aapt2 compile --dir app/res -o $B/res.zip
$TOOLS/aapt2 link -I $TOOLS/android-all.jar --manifest app/AndroidManifest.xml --min-sdk-version 24 --target-sdk-version 34 --version-code $VC --version-name $VN --java $B/gen -o $B/res.apk $B/res.zip
unzip -q $B/res.apk -d $B/x
JH=$(dirname $(dirname $(readlink -f $(which javac))))
javac -nowarn --release 8 -cp $TOOLS/android-all.jar -d $B/cls $B/gen/au/dave/mozziemeter/*.java
java -cp $TOOLS/r8.jar com.android.tools.r8.D8 --release --min-api 24 --lib $JH --lib $TOOLS/android-all.jar --output $B/dex $(find $B/cls -name '*.class')
python3 tools/zipalign.py $B/unsigned.apk $(cd $B/x && find . -type f | sed 's|^\./||' | sort | sed "s|.*|$B/x/&=&|") $B/dex/classes.dex=classes.dex $(cd app/assets && ls | sed 's|.*|app/assets/&=assets/&|')
javac -nowarn -cp $TOOLS/apksig.jar -d $B/sign tools/signer/Sign.java
java --add-exports java.base/sun.security.x509=ALL-UNNAMED -cp $TOOLS/apksig.jar:$B/sign Sign $KS/nexttrain.p12 "$(cat $KS/password.txt)" $B/unsigned.apk MozzieMeter.apk
ls -la MozzieMeter.apk
