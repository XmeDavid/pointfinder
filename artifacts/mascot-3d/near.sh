#!/usr/bin/env bash
# near.sh OUT.png scene:VIEW,VIEW ...  -> one strip of close-ups
o=$1; shift; outs=; names=()
for j in "$@"; do s=${j%%:*}; IFS=, read -ra vs <<< "${j#*:}"; for v in "${vs[@]}"; do outs+=" renders/${s}__$v.png"; names+=("${s}__$v"); done; done
./bench.sh moments "$outs" scripts/moments_near.py renders 380 10 1.3 "$@" 2>&1 | tail -5
python3 - "$o" "${names[@]}" <<'P'
import sys
sys.path.insert(0, 'scripts')
import moments_sheet as m
ims = [(n, m.cutout('renders/moments', n)) for n in sys.argv[2:]]
m.grid(ims, 380, 5, '#f6f1e6', 4, m.INK).save(sys.argv[1])
P
