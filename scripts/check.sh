#!/usr/bin/env bash
# Runs the checks of this repository, several at once. `machine NAME`, `flake NAME SYSTEM` and `apps`,
# a server with every app, build one thing whole. `self-update` has a server update itself for a night, in
# a virtual machine, from what servers run now to what is here.
set -uo pipefail
cd "$(dirname "$0")/.." || exit
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
jobs=${RYRA_CHECK_JOBS:-$((($(nproc) + 1) / 2))}
run() {
  local name=$1; shift
  while (($(jobs -rp | wc -l) >= jobs)); do wait -n; done
  {
    started=$SECONDS
    log=$(mktemp "$logs/log.XXXXXX")
    if "$@" > "$log" 2>&1; then
      echo "ok $name, $((SECONDS - started))s"
    else
      echo "$name" >> "$logs/failed"
      printf 'FAILED %s, %ss\n%s\n' "$name" "$((SECONDS - started))" "$(tail -n 60 "$log")"
    fi
  } &
}
tools() { nix shell --inputs-from . nixpkgs#jq nixpkgs#python3 nixpkgs#rustc nixpkgs#gcc nixpkgs#openssl nixpkgs#bun --command "$@"; }
evaluate() { nix eval --impure --json "$@" >/dev/null; }
validate() { nix eval --json .#validate | tools jq -e '. == []' >/dev/null; }
# `--no-build` writes nothing to the Nix store, and so fails on a source nothing has copied there yet.
outputs() {
  nix eval --raw path:.#checks.x86_64-linux.computer-control.drvPath && nix flake check --no-build --all-systems path:.
}
# A server with an app Ryra has stopped offering is told so before anything is built for it.
retired() {
  local said
  if said=$(nix eval --impure --raw --file tests/retired.nix 2>&1); then echo 'It was evaluated without the app.'; return 1; fi
  echo "$said"
  grep -q 'Ryra no longer has Nextcloud' <<< "$said"
}
rust() {
  local out status
  out=$(mktemp -d)
  tools rustc --edition=2021 --test "$1" -o "$out/test" && tools "$out/test"
  status=$?
  rm -rf "$out"
  return $status
}
adapters() {
  tools bun install --frozen-lockfile --cwd adapters && tools bun run --cwd adapters check \
    && tools bun run --cwd adapters test && rust adapters/tests.rs
}
self_update() {
  local old status=0
  old=$(mktemp -d)
  git archive "$(git rev-parse -q --verify refs/heads/checked || echo HEAD)" | tar -x -C "$old"
  tests/self-update/run.sh "$old" . night || status=$?
  rm -rf "$old"
  return $status
}
checks() {
  # Alone: on an empty Nix store, several copying the same source at once fail each other.
  run flake outputs
  wait
  run catalog tools bash scripts/catalog.sh --check
  run validate validate
  for file in access organization templates shared-folders updates guided-network; do
    run "$file" evaluate --file "tests/$file.nix"
  done
  for file in hosting service-access; do
    run "$file" evaluate --expr "import ./tests/$file.nix {}"
  done
  for file in services/*/check.nix; do
    run "$file" evaluate --file "$file"
  done
  for file in check_access check_shared_folders check_templates; do
    run "$file" tools python3 "tests/$file.py"
  done
  run retired retired
  run unittest tools env PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests
  run adapters adapters
  run desktop-control rust tests/control.rs
  run certificate rust lib/certificate-test.rs
  run update-runtime nix build --impure --no-link --file tests/update-runtime.nix
  run gateway-http nix build --impure --no-link --file tests/service-access.nix --arg httpCheck true
  run proxy nix build --impure --no-link --file tests/apps.nix proxy
  run supplied-certificate nix build --impure --no-link --file tests/service-access.nix --arg certificateCheck true
}
case "${1:-checks}" in
  checks) checks ;;
  machine) run "$*" nix build --impure --no-link -L --file tests/machines.nix "${2:?Name a machine}.config.system.build.toplevel" ;;
  flake) run "$*" nix build --no-link -L ".#checks.${3:?Name a system}.${2:?Name a check}" ;;
  self-update) run self-update self_update ;;
  apps) run apps nix build --impure --no-link -L --file tests/apps.nix whole ;;
  *) echo 'Use checks, machine NAME, flake NAME SYSTEM, apps or self-update.' >&2; exit 2 ;;
esac
wait
if [ -e "$logs/failed" ]; then
  sed 's/^/Failed: /' "$logs/failed"
  exit 1
fi
echo 'Every check passes.'
