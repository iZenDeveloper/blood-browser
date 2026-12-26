#!/usr/bin/env python3
"""Make the LLVM IR that Blood 0.0.21 emits for macos-x64 build on an Intel Mac: prepare.py IR_DIR OUT_DIR

`blood build --target macos-x64 --emit ir` works, but two things in the result only suit Apple silicon.

- The place of a trap is {offset to the function's name, line}, and the names are all in one shard. x86-64
  Mach-O can't express the distance to a symbol of another object, so each shard gets its own copy.
- Before arm64 the file status calls had two forms; the plain names still mean the one with 32-bit inodes.
"""
import pathlib
import re
import sys

INODE64 = "stat|lstat|fstat|fstatat|statfs|fstatfs|getfsstat|opendir|fdopendir|readdir|readdir_r|seekdir|telldir|rewinddir|scandir"
CALL = re.compile(r'@"?(' + INODE64 + r')"?(?![\w$.])')
NAME = re.compile(r'^(@\.fn_[0-9a-f]+) = hidden unnamed_addr constant (\[\d+ x i8\] c"(?:[^"\\]|\\..)*")(.*)$')
WANT = re.compile(r'^(@\.fn_[0-9a-f]+) = external hidden constant i8\s*$')


def main(src, out):
    files = sorted(src.glob("*.ll"))
    names = {}
    for f in files:
        with f.open(encoding="utf-8") as lines:
            for line in lines:
                if line.startswith("@.fn_") and (m := NAME.match(line.rstrip("\n"))):
                    names[m[1]] = m[2] + m[3]
    if not names:
        sys.exit("No function names found: has the compiler's output changed?")
    out.mkdir(parents=True, exist_ok=True)
    copies = calls = 0
    for f in files:
        with f.open(encoding="utf-8") as lines, (out / f.name).open("w", encoding="utf-8") as to:
            for line in lines:
                if line.startswith("@.fn_") and (m := WANT.match(line)):
                    line = f"{m[1]} = internal unnamed_addr constant {names[m[1]]}\n"
                    copies += 1
                elif "stat" in line or "dir" in line:
                    line, n = CALL.subn(lambda m: f'@"\\01_{m[1]}$INODE64"', line)
                    calls += n
                to.write(line)
    print(f"{len(files)} shards, {copies} names copied, {calls} calls to 64-bit inode functions")


main(pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]))
