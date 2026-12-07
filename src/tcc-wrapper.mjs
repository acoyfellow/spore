export const TCC_WRAPPER_SH = `#!/bin/sh
set -e
NEED_EXTRACT=0
if [ ! -s /tmp/tcc/lib/libc.a ] || [ ! -f /tmp/tcc/include/alloca.h ]; then
  NEED_EXTRACT=1
elif [ -f /opt/spore/tcc-sysroot.tar.gz ] && { [ ! -s /tmp/tcc/lib/crt1.o ] || [ ! -s /tmp/tcc/lib/crti.o ] || [ ! -s /tmp/tcc/lib/crtn.o ] || [ ! -s /tmp/tcc/lib/libtcc1.a ]; }; then
  NEED_EXTRACT=1
fi
if [ "$NEED_EXTRACT" = "1" ]; then
  TMP_SYSROOT="/tmp/.tcc-sysroot-$$"
  rm -rf "$TMP_SYSROOT"
  mkdir -p "$TMP_SYSROOT"
  tar -xzf /opt/spore/tcc-sysroot.tar.gz -C "$TMP_SYSROOT" lib include/stdio.h include/stdlib.h include/alloca.h include/string.h include/strings.h include/features.h include/bits include/stddef.h include/stdarg.h include/stdint.h include/stdbool.h include/limits.h include/ctype.h include/errno.h include/unistd.h include/fcntl.h include/math.h include/time.h include/signal.h include/sys 2>/dev/null || tar -xzf /opt/spore/tcc-sysroot.tar.gz -C "$TMP_SYSROOT"
  rm -rf /tmp/tcc
  mv "$TMP_SYSROOT" /tmp/tcc
fi
ln -sfn /tmp/tcc /opt/tcc

RUN_MODE=0
HAS_STATIC=0
NO_LINK=0
for arg in "$@"; do
  case "$arg" in
    -run) RUN_MODE=1 ;;
    -static) HAS_STATIC=1 ;;
    -c|-E|-S|-shared|-v|-vv|--version|-h|--help) NO_LINK=1 ;;
  esac
done

if [ "$RUN_MODE" = "1" ]; then
  TMPBIN="/tmp/.tcc-run-$$"
  TMPSRC=""
  COMPILE_ARGS=""
  PROG_ARGS=""
  SEEN_RUN=0
  GOT_SRC=0
  for arg in "$@"; do
    if [ "$SEEN_RUN" = "0" ]; then
      if [ "$arg" = "-run" ]; then
        SEEN_RUN=1
      else
        COMPILE_ARGS="$COMPILE_ARGS '$arg'"
      fi
    elif [ "$GOT_SRC" = "0" ]; then
      case "$arg" in
        -)
          TMPSRC="/tmp/.tcc-src-$$.c"
          cat > "$TMPSRC"
          COMPILE_ARGS="$COMPILE_ARGS '$TMPSRC'"
          GOT_SRC=1
          ;;
        -*)
          COMPILE_ARGS="$COMPILE_ARGS '$arg'"
          ;;
        *)
          COMPILE_ARGS="$COMPILE_ARGS '$arg'"
          GOT_SRC=1
          ;;
      esac
    else
      PROG_ARGS="$PROG_ARGS '$arg'"
    fi
  done
  trap 'rm -f "$TMPBIN" "$TMPSRC"' EXIT INT TERM
  eval "/opt/spore/tcc -static $COMPILE_ARGS -o '$TMPBIN'"
  eval "'$TMPBIN' $PROG_ARGS"
  RC=$?
  rm -f "$TMPBIN" "$TMPSRC"
  exit $RC
fi

if [ "$HAS_STATIC" = "0" ] && [ "$NO_LINK" = "0" ]; then
  exec /opt/spore/tcc -static "$@"
fi
exec /opt/spore/tcc "$@"
`;
