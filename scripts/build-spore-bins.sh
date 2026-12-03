#!/bin/sh
set -eu

apk add --no-cache \
  bash build-base git curl tar xz gzip unzip file ca-certificates \
  linux-headers musl-dev g++ cmake ninja python3 pkgconfig \
  libffi-dev zstd coreutils jq binutils

exec bash -euo pipefail -c '
OUT="/work/out-bins"
mkdir -p "$OUT"
rm -rf "$OUT"/*
WORK="/tmp/build-bins"
mkdir -p "$WORK"
cd "$WORK"

ONLY="${BUILD_ONLY:-}"
should_build() {
  if [ -z "$ONLY" ]; then return 0; fi
  echo ",$ONLY," | grep -q ",$1,"
}

check_static() {
  local name="$1"
  local path="$2"
  if [ ! -f "$path" ]; then
    echo "MISSING:$name" >> "$OUT/report.txt"
    return 1
  fi
  chmod +x "$path"
  local info
  info="$(file "$path")"
  echo "$name: $info" | tee -a "$OUT/report.txt"
  if echo "$info" | grep -qi "statically linked\|static-pie linked"; then
    cp "$path" "$OUT/$name"
    return 0
  else
    echo "DYNAMIC_SKIP:$name ($info)" >> "$OUT/report.txt"
    return 1
  fi
}

if should_build micropython; then
  echo "=== 1. micropython ==="
  (
    git clone --depth 1 --branch v1.24.1 https://github.com/micropython/micropython.git
    cd micropython
    git submodule update --init --depth 1 lib/micropython-lib
    make -C mpy-cross -j"$(nproc)"
    make -C ports/unix VARIANT=standard MICROPY_PY_FFI=0 MICROPY_PY_BTREE=0 MICROPY_PY_SSL=0 LDFLAGS_EXTRA="-static" -j"$(nproc)"
    check_static micropython ports/unix/build-standard/micropython
  ) || echo "FAIL:micropython" >> "$OUT/report.txt"
fi

if should_build rg; then
  echo "=== 2. ripgrep (rg) ==="
  (
    apk add --no-cache cargo rust
    git clone --depth 1 --branch 14.1.1 https://github.com/BurntSushi/ripgrep.git rg-src
    cd rg-src
    RUSTFLAGS="-C target-feature=+crt-static" cargo build --release
    check_static rg target/release/rg
  ) || echo "FAIL:rg" >> "$OUT/report.txt"
fi

if should_build esbuild; then
  echo "=== 3. esbuild ==="
  (
    ES_VER="$(curl -fsSL https://registry.npmjs.org/@esbuild/linux-arm64/latest | jq -r .version)"
    curl -fsSL "https://registry.npmjs.org/@esbuild/linux-arm64/-/linux-arm64-${ES_VER}.tgz" -o esbuild.tgz
    mkdir -p esbuild-ext
    tar -xzf esbuild.tgz -C esbuild-ext
    check_static esbuild esbuild-ext/package/bin/esbuild
  ) || echo "FAIL:esbuild" >> "$OUT/report.txt"
fi

if should_build llrt; then
  echo "=== 4. llrt ==="
  (
    LLRT_URL="$(curl -fsSL https://api.github.com/repos/awslabs/llrt/releases/latest | jq -r ".assets[] | select(.name == \"llrt-linux-arm64-no-sdk.zip\" or .name == \"llrt-linux-arm64.zip\") | .browser_download_url" | head -n1)"
    if [ -n "$LLRT_URL" ] && [ "$LLRT_URL" != "null" ]; then
      curl -fsSL "$LLRT_URL" -o llrt.zip
      mkdir -p llrt-ext
      unzip -q llrt.zip -d llrt-ext
      check_static llrt llrt-ext/llrt || true
    fi
  ) || echo "FAIL:llrt" >> "$OUT/report.txt"
fi

if should_build tcc; then
  echo "=== 5. tinycc (tcc + musl sysroot) ==="
  (
    git clone --depth 1 https://github.com/TinyCC/tinycc.git tcc-src
    cd tcc-src
    ./configure \
      --config-musl \
      --extra-cflags="-O2 -static" \
      --extra-ldflags="-static" \
      --tccdir=/opt/tcc \
      --crtprefix=/opt/tcc/lib:/usr/lib \
      --sysincludepaths=/opt/tcc/include:/usr/include \
      --libpaths=/opt/tcc/lib:/usr/lib
    make -j"$(nproc)"
    check_static tcc ./tcc
    mkdir -p "$WORK/tcc-sysroot/include" "$WORK/tcc-sysroot/lib"
    cp -a /usr/include/* "$WORK/tcc-sysroot/include/"
    cp -a include/* "$WORK/tcc-sysroot/include/" 2>/dev/null || true
    cp -a /usr/lib/crt1.o /usr/lib/crti.o /usr/lib/crtn.o /usr/lib/libc.a "$WORK/tcc-sysroot/lib/"
    cp -a libtcc1.a "$WORK/tcc-sysroot/lib/"
    for obj in runmain.o bt-exe.o bt-log.o; do
      [ -f "$obj" ] && cp -a "$obj" "$WORK/tcc-sysroot/lib/"
    done
    tar -czf "$OUT/tcc-sysroot.tar.gz" -C "$WORK/tcc-sysroot" include lib
  ) || echo "FAIL:tcc" >> "$OUT/report.txt"
fi

if should_build mlr; then
  echo "=== 6. miller (mlr) ==="
  (
    MLR_URL="$(curl -fsSL https://api.github.com/repos/johnkerl/miller/releases/latest | jq -r ".assets[] | select(.name | test(\"linux-arm64\\\\.tar\\\\.gz$\")) | .browser_download_url" | head -n1)"
    curl -fsSL "$MLR_URL" -o mlr.tar.gz
    mkdir -p mlr-ext
    tar -xzf mlr.tar.gz -C mlr-ext
    MLR_BIN="$(find mlr-ext -type f -name mlr | head -n1)"
    check_static mlr "$MLR_BIN"
  ) || echo "FAIL:mlr" >> "$OUT/report.txt"
fi

if should_build valkey; then
  echo "=== 7. valkey-server + valkey-cli ==="
  (
    git clone --depth 1 --branch 8.0.2 https://github.com/valkey-io/valkey.git valkey-src
    cd valkey-src
    make -j"$(nproc)" MALLOC=libc USE_SYSTEMD=no BUILD_TLS=no LDFLAGS="-static" valkey-server valkey-cli
    check_static valkey-server src/valkey-server
    check_static valkey-cli src/valkey-cli
  ) || echo "FAIL:valkey" >> "$OUT/report.txt"
fi

if should_build nats; then
  echo "=== 8. nats-server + nats cli ==="
  (
    NATS_URL="$(curl -fsSL https://api.github.com/repos/nats-io/nats-server/releases/latest | jq -r ".assets[] | select(.name | test(\"linux-arm64\\\\.tar\\\\.gz$\")) | .browser_download_url" | head -n1)"
    curl -fsSL "$NATS_URL" -o nats.tar.gz
    mkdir -p nats-ext
    tar -xzf nats.tar.gz -C nats-ext
    check_static nats-server "$(find nats-ext -type f -name nats-server | head -n1)"
    NATS_CLI_URL="$(curl -fsSL https://api.github.com/repos/nats-io/natscli/releases/latest | jq -r ".assets[] | select(.name | test(\"linux-arm64\\\\.zip$\")) | .browser_download_url" | head -n1)"
    if [ -n "$NATS_CLI_URL" ] && [ "$NATS_CLI_URL" != "null" ]; then
      curl -fsSL "$NATS_CLI_URL" -o natscli.zip
      mkdir -p natscli-ext
      unzip -q natscli.zip -d natscli-ext
      check_static nats "$(find natscli-ext -type f -name nats | head -n1)"
    fi
  ) || echo "FAIL:nats" >> "$OUT/report.txt"
fi

if should_build typst; then
  echo "=== 9. typst ==="
  (
    TYPST_URL="$(curl -fsSL https://api.github.com/repos/typst/typst/releases/latest | jq -r ".assets[] | select(.name | test(\"aarch64-unknown-linux-musl\\\\.tar\\\\.xz$\")) | .browser_download_url" | head -n1)"
    curl -fsSL "$TYPST_URL" -o typst.tar.xz
    mkdir -p typst-ext
    tar -xJf typst.tar.xz -C typst-ext
    check_static typst "$(find typst-ext -type f -name typst | head -n1)"
  ) || echo "FAIL:typst" >> "$OUT/report.txt"
fi

if should_build cadical; then
  echo "=== 10a. cadical ==="
  (
    git clone --depth 1 https://github.com/arminbiere/cadical.git cadical-src
    cd cadical-src
    CXXFLAGS="-O2 -static" LDFLAGS="-static" ./configure
    make -j"$(nproc)"
    check_static cadical build/cadical
  ) || echo "FAIL:cadical" >> "$OUT/report.txt"
fi

if should_build opa; then
  echo "=== 10b. opa ==="
  (
    OPA_URL="$(curl -fsSL https://api.github.com/repos/open-policy-agent/opa/releases/latest | jq -r ".assets[] | select(.name == \"opa_linux_arm64_static\") | .browser_download_url" | head -n1)"
    curl -fsSL "$OPA_URL" -o opa
    check_static opa ./opa
  ) || echo "FAIL:opa" >> "$OUT/report.txt"
fi

cd "$OUT"
strip micropython rg tcc valkey-server valkey-cli cadical 2>/dev/null || true
sha256sum * > SHA256SUMS.txt
ls -lh "$OUT"
cat "$OUT/report.txt"
'
