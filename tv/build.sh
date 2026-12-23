#!/usr/bin/env bash
# Crea build/kitteviv-tv.apk. Da Git Bash: ./build.sh  (per un emulatore: ./build.sh x86_64 x86_64-linux-android)
# Servono Rust (rustup), un JDK 17 e l'SDK Android con NDK: qui sotto le cartelle.
set -euo pipefail
cd "$(dirname "$0")"
TOOLS=${ANDROID_TOOLS:-$HOME/Android}
SDK=$TOOLS/Sdk BT=$SDK/build-tools/35.0.0 JAR=$(cygpath -m "$SDK/platforms/android-35/android.jar")
NDK=$(ls -d "$SDK"/ndk/* | tail -1)/toolchains/llvm/prebuilt/windows-x86_64/bin
export JAVA_HOME=$(cygpath -m "$(ls -d "$TOOLS"/jdk/* | tail -1)")
export PATH="$HOME/.cargo/bin:$JAVA_HOME/bin:$(cygpath "$JAVA_HOME")/bin:$PATH"
MIN=22 OUT=build
VERSION=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
CODE=$(echo "$VERSION" | awk -F. '{ print $1 * 10000 + $2 * 100 + $3 }')
rm -rf $OUT/apk && mkdir -p $OUT/apk/lib $OUT/classes

one() { # cartella Android, bersaglio Rust, compilatore
  local up=$(echo "$2" | tr 'a-z-' 'A-Z_') low=${2//-/_} cc=$(cygpath -m "$NDK/$3$MIN-clang.cmd")
  export "CARGO_TARGET_${up}_LINKER=$cc" "CC_$low=$cc" "AR_$low=$(cygpath -m "$NDK/llvm-ar.exe")"
  export "CARGO_TARGET_${up}_RUSTFLAGS=-C link-arg=-Wl,-z,max-page-size=16384"
  cargo build --release --lib --target "$2"
  mkdir -p "$OUT/apk/lib/$1" && cp "target/$2/release/libkitteviv.so" "$OUT/apk/lib/$1/"
}
if [ $# -gt 0 ]; then one "$1" "$2" "$2"; else
  one armeabi-v7a armv7-linux-androideabi armv7a-linux-androideabi
  one arm64-v8a aarch64-linux-android aarch64-linux-android
fi

mkdir -p $OUT/assets && cp android/assets/* ../img/kitteviv.svg $OUT/assets/
rm -rf $OUT/res && mkdir -p $OUT/res/drawable-xhdpi && cp -r android/res/. $OUT/res/ && cp ../img/icona-192.png $OUT/res/drawable-xhdpi/icon.png
"$BT/aapt2.exe" compile --dir $OUT/res -o $OUT/res.zip
"$BT/aapt2.exe" link -o $OUT/app.apk -I "$JAR" --manifest android/AndroidManifest.xml -A $OUT/assets \
  ${KITTEVIV_TEST_CLOUD:+--debug-mode} --min-sdk-version $MIN --target-sdk-version 34 --version-code "$CODE" --version-name "$VERSION" $OUT/res.zip
rm -rf $OUT/classes/* && javac -encoding UTF-8 --release 8 -Xlint:-options -cp "$JAR" -d $OUT/classes android/java/com/kitteviv/tv/*.java
java -cp "$(cygpath -m "$BT/lib/d8.jar")" com.android.tools.r8.D8 --release --min-api $MIN --lib "$JAR" --output $OUT/apk $OUT/classes/com/kitteviv/tv/*.class
(cd $OUT/apk && jar uf ../app.apk classes.dex lib)
"$BT/zipalign.exe" -f -p 4 $OUT/app.apk $OUT/aligned.apk

# La firma: Android accetta un aggiornamento solo con la stessa chiave. Sta fuori dal progetto: va conservata.
KEY=$TOOLS/kitteviv.jks
if [ ! -f "$KEY" ]; then
  (umask 077; head -c 24 /dev/urandom | base64 | tr -d '\n' > "$KEY.pass")
  keytool -genkeypair -keystore "$(cygpath -m "$KEY")" -storepass:file "$(cygpath -m "$KEY.pass")" -alias kitteviv \
    -keyalg RSA -keysize 3072 -validity 20000 -dname "CN=Kitteviv" 2> /dev/null
fi
java -jar "$(cygpath -m "$BT/lib/apksigner.jar")" sign --ks "$(cygpath -m "$KEY")" --ks-pass "file:$(cygpath -m "$KEY.pass")" --out $OUT/kitteviv-tv.apk $OUT/aligned.apk
java -jar "$(cygpath -m "$BT/lib/apksigner.jar")" verify $OUT/kitteviv-tv.apk
ls -la $OUT/kitteviv-tv.apk
