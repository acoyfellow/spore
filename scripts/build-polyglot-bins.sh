#!/usr/bin/env bash
set -euo pipefail

OUT_DIR="$(cd "$(dirname "$0")/.." && pwd)/.cache/polyglot-bins"
WORK_DIR="/tmp/spore-polyglot-build"
rm -rf "$WORK_DIR"
mkdir -p "$OUT_DIR" "$WORK_DIR/go" "$WORK_DIR/rs" "$WORK_DIR/lua" "$WORK_DIR/janet"

ZIG_CC="$WORK_DIR/zig-aarch64-cc.sh"
printf '%s\n' '#!/usr/bin/env bash' 'exec zig cc -target aarch64-linux-musl "$@"' > "$ZIG_CC"
chmod +x "$ZIG_CC"

cat <<'EOF' > "$WORK_DIR/go/main.go"
package main

import (
	"bufio"
	"fmt"
	"os"
	"strings"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "--pipe" {
		sc := bufio.NewScanner(os.Stdin)
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if line == "" {
				continue
			}
			fmt.Printf("go|%d|%s\n", len(line), line)
		}
		return
	}
	fmt.Println("hello from static go (aarch64-linux)")
}
EOF

(
	cd "$WORK_DIR/go"
	CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags="-s -w" -o "$OUT_DIR/hello-go" main.go
)

cat <<'EOF' > "$WORK_DIR/rs/main.rs"
use std::io::{self, BufRead};

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() > 1 && args[1] == "--pipe" {
        let stdin = io::stdin();
        for line in stdin.lock().lines().flatten() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let digest = fnv1a64(trimmed.as_bytes());
            println!("rs|{:016x}|{}", digest, trimmed);
        }
        return;
    }
    println!("hello from static rust (aarch64-linux-musl)");
}
EOF

RUSTC_BIN="$(rustup which rustc 2>/dev/null || command -v rustc)"
"$RUSTC_BIN" \
	--target aarch64-unknown-linux-musl \
	-O \
	-C opt-level=z \
	-C linker="$ZIG_CC" \
	-C link-self-contained=no \
	-C target-feature=+crt-static \
	-C strip=symbols \
	"$WORK_DIR/rs/main.rs" \
	-o "$OUT_DIR/hello-rs"

curl -fsSL https://www.lua.org/ftp/lua-5.4.7.tar.gz -o "$WORK_DIR/lua.tar.gz"
tar -xzf "$WORK_DIR/lua.tar.gz" -C "$WORK_DIR/lua" --strip-components=1
(
	cd "$WORK_DIR/lua/src"
	LUA_SRCS=""
	for f in *.c; do
		if [ "$f" = "luac.c" ] || [ "$f" = "onelua.c" ]; then
			continue
		fi
		LUA_SRCS="$LUA_SRCS $f"
	done
	zig cc -target aarch64-linux-musl -Os -static -s -DLUA_USE_POSIX $LUA_SRCS -lm -o "$OUT_DIR/lua"
)

git clone --depth 1 --branch v1.37.1 https://github.com/janet-lang/janet.git "$WORK_DIR/janet-src"
(
	cd "$WORK_DIR/janet-src"
	make -j4 build/c/janet.c build/c/shell.c
	zig cc -target aarch64-linux-musl -Os -static -s \
		-DJANET_NO_DYNAMIC_MODULES -DJANET_NO_FFI \
		-Isrc/conf -Isrc/include -Ibuild/c \
		build/c/janet.c build/c/shell.c -lm -lpthread -o "$OUT_DIR/janet"
)

chmod +x "$OUT_DIR/lua" "$OUT_DIR/janet" "$OUT_DIR/hello-go" "$OUT_DIR/hello-rs"
ls -lh "$OUT_DIR"
file "$OUT_DIR/lua" "$OUT_DIR/janet" "$OUT_DIR/hello-go" "$OUT_DIR/hello-rs"
