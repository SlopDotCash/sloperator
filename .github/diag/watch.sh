#!/bin/bash
# Runs the CI chain from a cold state N times; on a hang, records what is stuck.
set -u
DIAG="$RUNNER_TEMP/diag"; mkdir -p "$DIAG"
REAL=$(node -e 'import("vibelang/binary").then(({findBinary})=>console.log(findBinary()))' 2>/dev/null)
[ -x "$REAL" ] || REAL=$(ls -d node_modules/.pnpm/vibelang-darwin-*/node_modules/vibelang-darwin-*/bin/vibelang | head -1)
echo "real compiler: $REAL"
mv "$REAL" "$REAL.real"
cat > "$REAL" <<WRAP
#!/bin/bash
echo "\$\$ \$(date +%s) \$*" >> "$DIAG/calls"
exec 2> >(tee -a "$DIAG/stderr-\$\$.log" >&2)
GOTRACEBACK=all exec "$REAL.real" "\$@"
WRAP
chmod +x "$REAL"
hung=0
for n in $(seq 1 "$ROUNDS"); do
  git clean -fdxq -e node_modules -e .github
  find . -type d -name .cache -path '*node_modules*' -not -path '*/.pnpm/*' -prune -exec rm -rf {} + 2>/dev/null
  rm -rf node_modules/.cache "${TMPDIR:-/tmp}"/vibelang-* 2>/dev/null
  start=$(date +%s)
  pnpm exec spec tasks @repo/tui#typecheck > "$DIAG/round-$n.log" 2>&1 &
  pid=$!
  while kill -0 $pid 2>/dev/null && [ $(( $(date +%s) - start )) -lt "$LIMIT" ]; do sleep 2; done
  if kill -0 $pid 2>/dev/null; then
    hung=1
    echo "::error::round $n hung after $LIMIT s"
    ps -axo pid,ppid,etime,state,%cpu,command | grep -E 'vibelang|spec|turbo|node' | grep -v grep | cut -c1-300 | tee "$DIAG/ps-$n.txt"
    lsof -U -n > "$DIAG/lsof-unix-$n.txt" 2>&1
    for v in $(pgrep -f "bin/vibelang.real"); do
      parent=$(ps -o ppid= -p "$v" | tr -d ' ')
      sample "$parent" 3 -file "$DIAG/sample-parent-$n-$parent.txt" >/dev/null 2>&1
      lsof -n -p "$parent" > "$DIAG/lsof-parent-$n-$parent.txt" 2>&1
      for peer in $(lsof -n -a -p "$v" -d 0 | awk 'NR>1 {print $NF}' | sed 's/^->//'); do
        echo "== stdin of $v: peer $peer is held by:"; grep -F "$peer" "$DIAG/lsof-unix-$n.txt"
        self=$(lsof -n -a -p "$v" -d 0 | awk 'NR>1 {print $(NF-1)}')
        echo "== and its own end $self appears in:"; grep -F "$self" "$DIAG/lsof-unix-$n.txt"
      done | tee "$DIAG/holders-$n.txt"
      echo "== parent $parent sample (top)"; grep -E "uv_run|kevent|spawn|SpawnSync|uv__|write|read" "$DIAG/sample-parent-$n-$parent.txt" | head -40
    done
    for v in $(pgrep -f "bin/vibelang"); do
      sample "$v" 3 -file "$DIAG/sample-$n-$v.txt" >/dev/null 2>&1
      lsof -p "$v" > "$DIAG/lsof-$n-$v.txt" 2>&1
      kill -QUIT "$v"
    done
    sleep 5
    for f in "$DIAG"/stderr-*.log; do echo "== $f"; head -c 200000 "$f"; done
    for f in "$DIAG"/sample-$n-*.txt; do echo "== $f"; head -120 "$f"; done
    pkill -9 -f "spec.js|turbo|vibelang" ; wait $pid 2>/dev/null
    break
  fi
  wait $pid; code=$?
  echo "round $n: exit $code in $(( $(date +%s) - start )) s"
  rm -f "$DIAG"/stderr-*.log
done
tail -5 "$DIAG/calls"
exit $hung
