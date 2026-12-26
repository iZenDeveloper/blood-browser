#!/bin/sh
# On an Intel Mac: link.sh IR_DIR OUT_FILE. Compiles what prepare.py wrote and links it with the system's SDK.
set -eu
ir=$1 out=$2
work=$(mktemp -d "${TMPDIR:-/tmp}/blood-x64.XXXXXXXX")
flags='-O3 -march=x86-64-v3 -ffp-contract=off -Wno-override-module -ffunction-sections -fdata-sections --target=x86_64-apple-macosx15.0'
export flags work
find "$ir" -name '*.ll' -print0 | xargs -0 -P "${JOBS:-$(getconf _NPROCESSORS_ONLN)}" -I {} sh -c 'clang -c $flags "$1" -o "$work/$(basename "$1").o"' _ {}
# shellcheck disable=SC2086
clang --target=x86_64-apple-macosx15.0 -Wl,-dead_strip -o "$out" "$work"/*.o -lm ${LINK_FLAGS:-}
codesign --force --sign - --identifier dev.context.blood-browser "$out"
echo "$out: $(du -h "$out" | cut -f1), objects in $work"
