#!/usr/bin/env bash
# Run one Blender script on the graphics machine and bring the results back. At most two run at once.
#   ./bench.sh SLICE "OUTPUT ..." SCRIPT ARGS...
#   ./bench.sh props "renders/phone.png" scripts/stage.py renders/phone.png phone 900 24
# Each slice has its own directory there. OUTPUT names files or folders to fetch into renders/SLICE/.
set -euo pipefail
cd "$(dirname "$0")"
slice=$1 outputs=$2 script=$3
shift 3
[[ $slice =~ ^[a-z0-9-]+$ && $script =~ ^scripts/[a-z_]+\.py$ ]] || exit 2
host=${RENDER_HOST:?set RENDER_HOST to the machine with Blender} remote=projects/pf-$slice
ssh "$host" "mkdir -p $remote/renders projects/pf-models"
[[ -n ${NOSYNC:-} ]] || rsync -a --delete --exclude=__pycache__ scripts textures "$host:$remote/"
[[ $script == scripts/build.py ]] && blend=(--factory-startup) || blend=(${BLEND:-})
[[ $script == scripts/stage.py || $script == scripts/site_batch.py ]] && blend=(--factory-startup)
printf -v line '%q ' "${blend[@]}" --python-exit-code 1 -P "$script" -- "$@"
log=run-$$.log
ssh "$host" bash -s <<REMOTE || { ssh "$host" "grep -vE 'Deprecation|use_nodes|^\$' $remote/$log | tail -30"; exit 1; }
cd $remote
find . -maxdepth 1 -name 'run-*.log' -mmin +120 -delete
for ((i = 0; ; i++)); do
    for slot in 0 1; do exec 9>/tmp/pf-slot-\$slot; flock -n 9 && break 2; done
    ((i < 3000)) || { echo 'no free slot' >&2; exit 75; }
    sleep 1
done
MASCOT_MODELS=\${MASCOT_MODELS:-\$HOME/projects/pf-models} nice -n 5 blender -b $line > $log 2>&1
REMOTE
mkdir -p "renders/$slice"
for o in $outputs; do rsync -a "$host:$remote/$o" "renders/$slice/"; done
