#!/usr/bin/env bash
# run.sh WIDTH SAMPLES QUALITY names... -> renders/moments/name.png. bench.sh lets two jobs run at once.
w=$1 s=$2 q=$3; shift 3
jobs=(); outs=
for n in "$@"; do jobs+=("${MOD:-moments}:$n:$w"); outs+=" renders/$n.png"; done
t=$(date +%s)
./bench.sh moments "$outs" scripts/site_batch.py renders "$s" "$q" "${jobs[@]}" > /tmp/pf-run-$$.txt 2>&1 &
p=$!; wait $p || tail -8 /tmp/pf-run-$$.txt
ssh "$RENDER_HOST" "cd projects/pf-moments; grep -hE 'SCENE|FAILED|Error|REACH|FIT|line ' run-$p.log"
rm -f /tmp/pf-run-$$.txt
echo "took $(( $(date +%s) - t ))s"
