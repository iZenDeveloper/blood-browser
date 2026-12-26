# A program for Intel Macs

Upstream builds for Apple silicon only, because Blood's compiler doesn't run on Intel Macs. It does know the target: the **Mac x64** workflow emits LLVM IR on Linux (`--target macos-x64 --emit ir`), `prepare.py` settles the two things in it that only suit arm64, and `link.sh` compiles and links on an Intel runner with Apple's SDK. The smoke and lite tests then run there.

It needs macOS 15 and a processor with AVX2 (2013 or later). The signature is ad hoc, as upstream's is, so macOS stops a copy that carries the quarantine mark (downloaded with a browser, or by a program that marks its files) until its owner allows it.

```sh
gh run download -R iZenDeveloper/blood-browser -n blood-browser-macos-x64 -D ~/.blood-lite/bin
chmod +x ~/.blood-lite/bin/blood-browser
```

GitHub plans to end its Intel runners in autumn 2027. `link.sh` works on any Intel Mac with the Command Line Tools.
