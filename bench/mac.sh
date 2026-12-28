#!/bin/bash
# On the Mac: bareweb in a Linux container, blood-lite and ego lite as installed.
export PATH=$PATH:/usr/local/bin; W=$(cd "$(dirname "$0")" && pwd); L=~/.blood-lite/app/lite
colima start >/dev/null 2>&1; docker info --format 'docker {{.ServerVersion}} cpus {{.NCPU}}'
docker build -q -t bw-bench - <<'DF'
FROM rust:1-bookworm AS b
RUN apt-get update -qq && apt-get install -y -qq libbrotli-dev >/dev/null
RUN git clone -q https://github.com/chetanchet/bareweb /s && cd /s && git checkout -q 0f77459 && cargo build --release 2>&1 | tail -3
FROM debian:bookworm-slim
RUN apt-get update -qq && apt-get install -y -qq ca-certificates libssl3 libbrotli1 >/dev/null
COPY --from=b /s/target/release/bareweb /usr/local/bin/bareweb
DF
printf '#!/bin/bash\nexec docker run -i --rm --name bwrun --cap-drop ALL --add-host host.docker.internal:host-gateway bw-bench bareweb "$@"\n' > "$W/bareweb"; chmod +x "$W/bareweb"
export BW_STATS="docker exec bwrun sh -c 'grep VmHWM /proc/1/status; cut -d\" \" -f14,15 /proc/1/stat'"
peak() { while sleep 0.3; do ps -axo rss=,command= | grep -E "$1" | grep -vE 'grep |mac.sh' | awk '{s+=$1} END {print int(s/1024)}'; done > "/tmp/peak-$2" & PK=$!; }
echo "== parity bareweb"; (echo 'globalThis.PARITY_BIND="0.0.0.0";globalThis.PARITY_HOST="host.docker.internal";'; cat $L/test/parity.js) > "$W/par.mjs"; node "$W/bw.mjs" "$W/bareweb" "$W/par.mjs"
cp "$W/real.js" "$W/real.mjs"
for r in 1 2; do for e in bareweb blood ego bareweb-nojs; do
  echo "== real $e $r"; echo $e > /tmp/bench-name; t=$(date +%s)
  case $e in
    bareweb) node "$W/bw.mjs" "$W/bareweb" "$W/real.mjs";;
    bareweb-nojs) node "$W/bw.mjs" "$W/bareweb" "$W/real.mjs" --no-js;;
    blood) peak '[/]blood-browser --' blood; (cd $L && node bin/blood-lite.mjs nodejs "$W/real.js"); kill $PK;;
    ego) sed -i '' "s/createTaskSpace('bench[^']*')/createTaskSpace('bench $r')/" "$W/real.js"; peak '/ego lite.app/' ego; ~/.local/bin/ego-browser nodejs < "$W/real.js"; kill $PK;;
  esac
  echo "WALL $e $(( $(date +%s)-t ))s"; [ -s /tmp/peak-$e ] && echo "PEAK $e first $(head -1 /tmp/peak-$e) max $(sort -n /tmp/peak-$e | tail -1) MB"
done; done 2>&1
python3 - <<'PY'
import glob,re,os
w=lambda f:set(re.findall(r'\w{3,}',open(f,encoding='utf-8',errors='replace').read().lower())) if os.path.exists(f) else set()
for f in sorted(glob.glob('/tmp/bench-out/ego-*.txt')):
    n=os.path.basename(f)[4:-4];b=w(f)
    if b: print('RECALL',n,len(b),*(f"{e} {100*len(b&w(f'/tmp/bench-out/{e}-{n}.txt'))//len(b)}%" for e in ('blood','bareweb','bareweb-nojs')))
PY
docker rmi bw-bench rust:1-bookworm debian:bookworm-slim >/dev/null 2>&1; docker builder prune -f >/dev/null 2>&1; colima stop >/dev/null 2>&1; echo ALLDONE
