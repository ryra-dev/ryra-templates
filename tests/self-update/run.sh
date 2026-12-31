#!/usr/bin/env bash
# run.sh OLD NEW [CASE...]: a server installed from the templates in OLD, with data in its apps, updates itself at
# night to the templates in NEW. Each CASE, a function at the end, starts from the same disk. KEEP=DIRECTORY keeps
# that disk for the next runs, several of which can then go on at once.
# shellcheck disable=SC2001,SC2016
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
old_tree=$(realpath "$1") new_tree=$(realpath "$2")
shift 2
cases=("$@")
[ $# -gt 0 ] || cases=(night)
[ -w /dev/kvm ] || { echo 'This needs /dev/kvm.' >&2; exit 1; }
work=${KEEP:-$(mktemp -d /var/tmp/ryra-self-update.XXXXXX)}
mkdir -p "$work"
work=$(realpath "$work")
memory=${MEMORY:-4096}
github=$((20000 + RANDOM % 5000)) ssh_port=$((25000 + RANDOM % 5000))
server='' machine=''
n=(nix --extra-experimental-features 'nix-command flakes' --option extra-substituters https://pkg.ryra.com/nix
  --option extra-trusted-public-keys 'pkg.ryra.dev-1:qEsDonu2htqZKiBtiMH2aBgBDZpCP+LgBtRRxsBv++o=')
if [ -z "${RYRA_TEST_TOOLS:-}" ]; then
  tools=$("${n[@]}" build --no-link --print-out-paths --inputs-from "path:$new_tree" nixpkgs#{age.out,sops.out,socat.out,python3.out,jq.bin,gitMinimal.out,openssl.bin,qemu_kvm.out,openssh.out})
  PATH=$(sed 's|$|/bin|' <<< "$tools" | paste -sd:):$PATH
fi

off() {
  [ -z "$machine" ] || { kill "$machine" 2> /dev/null || true; wait "$machine" 2> /dev/null || true; }
  machine=
}
cleanup() {
  local status=$?
  if [ $status != 0 ] && [ -n "$machine" ]; then
    echo "It ended in: ${here_now:-the start}"
    guest 'cat /var/lib/ryra/updates; systemctl --failed --no-legend; journalctl --no-pager -u ryra-self-update -u ryra-switch -u ryra-self-update-restart -n 120' || tail -n 40 "$run/console.log"
  fi
  # Last, since whoever reads this is shown only the end.
  [ -z "${not_so:-}" ] || echo "NOT SO: $not_so" >&2
  off
  [ -z "$server" ] || kill "$server" 2> /dev/null || true
  rm -rf "$run"
  [ -n "${KEEP:-}" ] || rm -rf "$work"
  exit $status
}
trap cleanup EXIT
trap 'exit 130' INT TERM

run=$(mktemp -d "$work/run.XXXXXX")
echo "run: $run"
folder=$work/folder history=$work/github/ryra-dev/ryra-templates.git tree=$work/tree
g() { git -C "$tree" -c user.name=test -c user.email=test@example.test -c commit.gpgsign=false "$@"; }
# version NAME PARENT: what is in the tree now becomes a version of the templates.
version() {
  g add -A
  g commit -q --allow-empty -m "$1"
  g push -q -f origin "HEAD:refs/heads/$1"
}
sha() { git --git-dir="$history" rev-parse "refs/heads/$1"; }
from() { g checkout -q -f "$(sha "$1")"; g clean -qfdx; }
only() { find "$tree" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +; (cd "$1" && tar -c --exclude=./.git .) | tar -x -C "$tree"; }
checked() { git --git-dir="$history" update-ref refs/heads/checked "$(sha "$1")"; }
module() { sed -i "s|^  imports = \[|&\n    ($1)|" "$tree/modules/default.nix"; grep -qF "$1" "$tree/modules/default.nix"; }

versions() {
  mkdir -p "$(dirname "$history")"
  git init -q --bare "$history"
  git --git-dir="$history" config http.uploadpack true
  git --git-dir="$history" config uploadpack.allowFilter true
  git clone -q "$history" "$tree" 2> /dev/null
  only "$old_tree"
  if [ ! -e "$tree/modules/self-update.nix" ]; then
    only "$new_tree"
    cp "$old_tree/flake.lock" "$tree/flake.lock"
  fi
  version old
  only "$new_tree"
  module '{ environment.etc."newer".text = "real"; }'
  version new
  from old
  module '{ environment.etc."newer".text = "small"; }'
  version small
  from old
  module '{ lib, ... }: { systemd.services.linkding.serviceConfig.ExecStart = lib.mkForce "/run/current-system/sw/bin/false"; }'
  version broken
  from old
  module '{ boot.initrd.availableKernelModules = [ "dummy" ]; environment.etc."newer".text = "restart"; }'
  version restarts
  module '{ lib, pkgs, ... }: { systemd.services.linkding.preStart = lib.mkBefore "test ! -e /run/booted-system/etc/newer"; }'
  version broken-after-restart
  from old
  module '{ boot.initrd.systemd.services.never = { requiredBy = [ "initrd-root-fs.target" ]; before = [ "initrd-root-fs.target" ]; unitConfig.DefaultDependencies = false; unitConfig.OnFailure = "panic.target"; script = "echo c > /proc/sysrq-trigger"; }; }'
  version never-starts
  git --git-dir="$history" symbolic-ref HEAD refs/heads/main
  git --git-dir="$history" update-ref refs/heads/main "$(sha new)"
}

make_folder() {
  local modules=$folder/machines/server/modules at narhash
  mkdir -p "$folder/machines"
  cp "$old_tree/machines/base/flake.nix" "$folder/"
  cp -r "$old_tree/machines/base" "$folder/machines/server"
  chmod -R u+w "$folder"
  rm "$folder"/machines/server/{flake.nix,catalog.nix,README.md}
  printf '[org]\nname = "Night"\n\n[[machines]]\nname = "server"\nhost = "192.0.2.10"\ntemplate = "ryra/base"\n' > "$folder/organization.toml"
  echo '{ "system": "x86_64-linux", "desktop": false, "updates": true, "time_zone": "Europe/Oslo" }' > "$modules/ryra/hardware.json"
  cp "$here/../hosting/machine/modules/ryra/"{auth.json,services.json,settings.nix} "$modules/ryra/"
  mkdir -p "$modules/test"
  cp "$here/server.nix" "$modules/test/"
  cp "$work/keys/"{ca.pem,ssh.pub,age-key.txt,secrets.yaml} "$modules/test/"
  from old
  mkdir -p "$work/source"
  git --git-dir="$history" archive "$(sha old)" | tar -x -C "$work/source"
  at=$("${n[@]}" store add-path --name source "$work/source")
  narhash=$("${n[@]}" path-info --json --json-format 1 "$at" | jq -r '.[].narHash')
  "${n[@]}" flake lock --override-input ryra-template "path:$at" "path:$folder"
  jq --arg rev "$(sha old)" --arg hash "$narhash" --argjson at "$(g log -1 --format=%ct)" '
    .nodes["ryra-template"] |= (.original = {owner: "ryra-dev", repo: "ryra-templates", type: "github"}
      | .locked = {lastModified: $at, narHash: $hash, owner: "ryra-dev", repo: "ryra-templates", rev: $rev, type: "github"})' \
    "$folder/flake.lock" > "$work/lock"
  cp "$work/lock" "$folder/flake.lock"
}

source_of() { "${n[@]}" flake archive --json "path:$new_tree" | jq -r ".inputs.\"$1\".path"; }

keys() {
  mkdir -p "$work/keys"
  ssh-keygen -q -t ed25519 -N '' -C test -f "$work/keys/ssh"
  age-keygen -o "$work/keys/age-key.txt" 2> /dev/null
  sed -n "/<<'SECRETS'/,/^SECRETS\$/p" "$here/../hosting/run.sh" | sed '1d;$d' > "$work/keys/plain.yaml"
  echo 'grafana-adminpass: only-for-this-disposable-guest' >> "$work/keys/plain.yaml"
  sops --config /dev/null --encrypt --age "$(age-keygen -y "$work/keys/age-key.txt")" --input-type yaml --output-type yaml \
    "$work/keys/plain.yaml" > "$work/keys/secrets.yaml"
  (
    cd "$work/keys"
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 3650 -subj '/CN=Test only' -keyout ca.key -out ca.pem
    openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj '/CN=github.com' -keyout github.key -out github.csr
    openssl x509 -req -in github.csr -CA ca.pem -CAkey ca.key -days 3650 -out github.pem \
      -extfile <(printf 'subjectAltName=DNS:github.com')
  ) 2> /dev/null
}

guest() {
  ssh -n -o BatchMode=yes -o ConnectTimeout=5 -o ServerAliveInterval=5 -o LogLevel=ERROR -o StrictHostKeyChecking=no \
    -o UserKnownHostsFile=/dev/null -i "$work/keys/ssh" -p "$ssh_port" root@127.0.0.1 "$@"
}
in_guest() {
  ssh -o BatchMode=yes -o LogLevel=ERROR -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
    -i "$work/keys/ssh" -p "$ssh_port" root@127.0.0.1 bash -s -- "$1" < "$here/guest.sh"
}
wait_for() {
  local seconds=$1 end=$((SECONDS + $1)); shift
  until guest "$@" > /dev/null 2>&1; do
    [ $SECONDS -lt $end ] || { echo "Not so after $seconds s: $*" >&2; return 1; }
    kill -0 "$machine" 2> /dev/null || { echo 'The machine stopped.' >&2; return 1; }
    sleep 3
  done
}
on() {
  qemu-kvm -machine q35,accel=kvm -cpu host -smp 2 -m "$memory" -nographic -monitor "unix:$run/monitor,server,nowait" \
    -serial "file:$run/console.log" -device virtio-rng-pci \
    -drive "file=$1,if=virtio,format=qcow2,discard=unmap" -rtc "base=${CLOCK:-$(date -u -d tomorrow +%F)T00:30:00}" \
    -netdev "user,id=net,hostfwd=tcp:127.0.0.1:$ssh_port-:22,guestfwd=tcp:10.0.2.100:443-cmd:$(command -v socat) - TCP:127.0.0.1:$github" \
    -device virtio-net-pci,netdev=net < /dev/null > "$run/qemu.log" 2>&1 &
  machine=$!
}
deploy() {
  local built
  built=$("${n[@]}" build --no-link --print-out-paths "$1#nixosConfigurations.server.config.system.build.toplevel")
  NIX_SSHOPTS="-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -i $work/keys/ssh -p $ssh_port" \
    "${n[@]}" copy --substitute-on-destination --to ssh://root@127.0.0.1 "$built"
  guest "systemd-run --quiet --collect --pipe --wait --unit=ryra-switch -E PATH=/run/current-system/sw/bin /run/current-system/sw/bin/bash -c 'nix-env -p /nix/var/nix/profiles/system --set $built && $built/bin/switch-to-configuration switch'" ||
    [ "$(guest 'readlink -f /run/current-system')" = "$built" ]
  wait_for 600 "$healthy"
}
healthy='systemctl is-active -q multi-user.target && /etc/ryra/deploy/health'

prepare() {
  local image
  keys
  versions
  make_folder
  echo '== The disk of an old server is made.'
  "${n[@]}" build --out-link "$work/image" --override-input ryra-template/disko "path:$(source_of disko)" \
    "path:$folder#nixosConfigurations.server.config.system.build.diskoImages"
  cp --sparse=always "$work"/image/*.qcow2 "$work/seeded.qcow2"
  image=$(readlink -f "$work/image")
  rm "$work/image"
  "${n[@]}" store delete "$image" > /dev/null 2>&1 || true
  chmod u+w "$work/seeded.qcow2"
}
serve() {
  cp -r "$work/github" "$run/github"
  history=$run/github/ryra-dev/ryra-templates.git
  python3 "$here/github.py" "$run/github" "$work/keys/github.pem" "$work/keys/github.key" "$github" > "$run/github.log" 2>&1 &
  server=$!
}
seed() {
  on "$work/seeded.qcow2"
  wait_for 600 "$healthy"
  deploy "path:$folder"
  in_guest seed
  in_guest intact
  guest 'test "$(readlink -f /run/current-system)" = "$(readlink -f /nix/var/nix/profiles/system)"; uname -r; systemctl list-timers ryra-self-update --no-pager'
  guest 'sync; systemctl poweroff' || true
  wait "$machine"
  machine=
  touch "$work/ready"
}
begin() {
  off
  rm -f "$run/disk.qcow2" "$run/github/down"
  git --git-dir="$history" update-ref -d refs/heads/checked
  qemu-img create -q -f qcow2 -b "$work/seeded.qcow2" -F qcow2 "$run/disk.qcow2"
  on "$run/disk.qcow2"
  wait_for 600 "$healthy"
  before=$(guest 'readlink -f /run/current-system')
  started_before=$(boots)
  in_guest watch
}
# The timer does the rest, with nobody there.
three_at_night() { guest 'day=today; [ "$(date +%H%M)" -lt 0259 ] || day=tomorrow; date -s "$(date -d $day +%F) 02:59:50" > /dev/null; hwclock -w --utc'; }
# Waits for the timer to have run the update to its end, whatever became of it.
over() {
  wait_for 120 'systemctl show ryra-self-update.timer -p LastTriggerUSec --value | grep -qF "$(date +%F) 03:0"'
  wait_for "${1:-3600}" 'systemctl show ryra-self-update -p ActiveState --value | grep -Eqx "inactive|failed"'
}
system() { guest 'readlink -f /run/current-system'; }
said() { guest "sed -n 's/^$1=//p' /var/lib/ryra/updates"; }
check() { if "${@:2}"; then echo "  ok: $1"; else not_so="in ${here_now:-the start}, $1"; exit 1; fi; }
same() { [ "$1" = "$2" ]; }
kept() {
  wait_for 300 "$healthy"
  in_guest intact
  in_guest watched
}

is_old() {
  check 'the version before runs' same "$(system)" "$before"
  check 'and is what it starts with' same "$(guest 'readlink -f /nix/var/nix/profiles/system')" "$before"
}
is_new() {
  check "it runs the newer version ($1)" same "$(guest 'cat /etc/newer')" "$2"
  check 'and starts with it' guest 'test "$(readlink -f /nix/var/nix/profiles/system)" = "$(readlink -f /run/current-system)"'
  check 'which its page is told' same "$(said system) $(said base) $(said failed)" "$(system) $before "
}
gives_up() {
  check 'it says that it failed' guest 'systemctl is-failed -q ryra-self-update || grep -q ^failed= /var/lib/ryra/updates'
  echo "  $(said failed)"
  check "and why: $1" grep -qF "$1" <<< "$(said failed)"
}
# 1 when the version it runs starts with another kernel than $1, or changes what NixOS says only a restart may.
restarts_from() {
  guest "of() { readlink -f \$1/kernel \$1/initrd \$1/kernel-modules; }
    held() { cat \$1/switch-inhibitors 2> /dev/null || echo '{}'; }
    if [ \"\$(of $1)\" != \"\$(of /run/current-system)\" ] ||
      jq -en --argjson old \"\$(held $1)\" --argjson new \"\$(held /run/current-system)\" \
        'any(\$old | to_entries[]; .key as \$key | \$new | has(\$key) and .[\$key] != \$old[\$key])' > /dev/null
    then echo 1; else echo 0; fi"
}
boots() { guest 'journalctl --list-boots --no-pager -q | wc -l'; }
cut_power() {
  kill -9 "$machine"
  wait "$machine" 2> /dev/null || true
  CLOCK=$(date -u -d '+3 days' +%F)T00:30:00 on "$run/disk.qcow2"
  wait_for 600 "$healthy"
  is_old
  kept
}

night() {
  checked new
  three_at_night
  wait_for 7200 "grep -qx 'revision=$(sha new)' /var/lib/ryra/updates && test ! -e /var/lib/ryra/update/pending"
  is_new 'as the templates are here' real
  local restarts
  restarts=$(restarts_from "$before")
  echo "  Restarts this update needs: $restarts"
  check 'it restarted only when it had to' same "$(boots)" $((started_before + restarts))
  check 'and runs the kernel of that version' guest 'test "$(readlink -f /run/booted-system/kernel)" = "$(readlink -f /run/current-system/kernel)"'
  guest 'uname -r; systemctl --version | head -n 1; cat /var/lib/ryra/updates; echo "Started $(journalctl --list-boots --no-pager -q | wc -l) times"; ls -l /nix/var/nix/profiles; df -h /boot /nix | cat'
  kept
}
small() {
  checked small
  three_at_night
  over
  is_new 'no restart needed' small
  check 'it did not restart' same "$(boots)" "$started_before"
  kept
  local ran
  ran=$(system)
  three_at_night
  over
  check 'a night without anything newer changes nothing' same "$(system) $(said failed)" "$ran "
}
broken() {
  checked broken
  three_at_night
  over
  gives_up linkding
  is_old
  kept
  local switches
  switches=$(guest 'journalctl -u ryra-switch -q -o cat | grep -c "switching to system configuration"')
  three_at_night
  over
  check 'it does not try the same again' same "$(guest 'journalctl -u ryra-switch -q -o cat | grep -c "switching to system configuration"')" "$switches"
}
restarts() {
  checked restarts
  three_at_night
  wait_for 3600 "grep -qx 'revision=$(sha restarts)' /var/lib/ryra/updates && test ! -e /var/lib/ryra/update/pending"
  is_new 'after a restart' restart
  check 'it restarted once' same "$(boots)" $((started_before + 1))
  kept
}
broken_after_restart() {
  checked broken-after-restart
  three_at_night
  wait_for 5400 'grep -q ^failed= /var/lib/ryra/updates && test ! -e /var/lib/ryra/update/pending'
  wait_for 300 "test \"\$(readlink -f /run/current-system)\" = $before"
  gives_up linkding
  is_old
  kept
}
never_starts() {
  checked never-starts
  three_at_night
  wait_for 5400 'grep -q ^failed= /var/lib/ryra/updates && test ! -e /var/lib/ryra/update/pending'
  gives_up 'did not start'
  is_old
  kept
}
power_cut_in_the_build() {
  checked small
  three_at_night
  wait_for 1800 'journalctl -u ryra-self-update -q -o cat | grep -q "^building"'
  cut_power
  three_at_night
  over
  is_new 'the next night' small
}
power_cut_in_the_switch() {
  checked restarts
  three_at_night
  wait_for 3600 'test -e /run/ryra-self-update-trying'
  cut_power
  three_at_night
  wait_for 3600 "grep -qx 'revision=$(sha restarts)' /var/lib/ryra/updates && test ! -e /var/lib/ryra/update/pending"
  is_new 'the next night' restart
}
turned_off() {
  sed 's/"updates": true/"updates": false/' "$folder/machines/server/modules/ryra/hardware.json" > "$run/hardware.json"
  cp -r "$folder" "$run/folder"
  cp "$run/hardware.json" "$run/folder/machines/server/modules/ryra/hardware.json"
  deploy "path:$run/folder"
  before=$(system)
  checked small
  three_at_night
  sleep 45
  check 'nothing here updates it' guest '! systemctl cat ryra-self-update.timer ryra-self-update.service 2> /dev/null | grep -q .'
  is_old
}
changed_by_hand() {
  guest 'sed -i "s/^{$/{ # tried something/" /etc/nixos/machines/server/configuration.nix'
  checked small
  three_at_night
  over
  gives_up /etc/nixos/machines/server/configuration.nix
  is_old
  check 'what somebody changed is there' guest 'grep -q "tried something" /etc/nixos/machines/server/configuration.nix'
}
no_room() {
  guest 'fallocate -l $(($(df --output=avail -B1 /var/lib | tail -n 1) - 3000000000)) /var/lib/test/full'
  checked small
  three_at_night
  over
  gives_up 'The disk has'
  is_old
}
no_network() {
  checked small
  touch "$run/github/down"
  three_at_night
  over
  gives_up 'GitHub could not be reached'
  is_old
}
under_a_deploy() {
  checked small
  guest 'systemd-run -q --unit=ryra-switch sleep 60'
  three_at_night
  sleep 30
  check 'it waits for the deploy' guest 'systemctl is-active -q ryra-switch && ! journalctl -u ryra-self-update -q -o cat | grep -q unpacking'
  over
  is_new 'after the deploy' small
}


[ -e "$work/keys/ca.pem" ] || prepare
serve
[ -e "$work/ready" ] || seed
for one in "${cases[@]}"; do
  echo "== $one"
  started=$SECONDS
  here_now=$one
  begin
  "$one"
  echo "== $one passed, $((SECONDS - started)) s"
done
