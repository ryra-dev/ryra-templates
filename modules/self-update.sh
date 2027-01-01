umask 022
export LC_ALL=C
work=/var/lib/ryra/update
# Ryra's pages and the folder's deploy script read this one, as KEY=VALUE lines.
facts=/var/lib/ryra/updates
current=/run/current-system
profile=/nix/var/nix/profiles/system
templates=https://github.com/ryra-dev/ryra-templates
source_of='{owner:"ryra-dev",repo:"ryra-templates",type:"github"}'
NIX_CONFIG='extra-experimental-features = nix-command flakes'
export NIX_CONFIG

fact() { sed -n "s/^$1=//p" "$facts" 2>/dev/null || true; }
note() {
  local key value
  local -A held=()
  while IFS='=' read -r key value; do
    [ -z "$key" ] || held[$key]=$value
  done < <(cat "$facts" 2>/dev/null || true)
  while (($#)); do held[$1]=$2; shift 2; done
  for key in "${!held[@]}"; do
    [ -z "${held[$key]}" ] || printf '%s=%s\n' "$key" "${held[$key]}"
  done > "$facts.new"
  sync "$facts.new"
  mv "$facts.new" "$facts"
}
fail() {
  note failed "$1"
  touch "$work/said"
  echo "$1" >&2
  exit 1
}
running() { readlink -f "$current"; }
listed() { local IFS=,; printf '%s' "$*" | sed 's/,/, /g'; }
kernel_of() { readlink -f "$1/kernel" "$1/initrd" "$1/kernel-modules"; }

# One connection a look: sshd shuts out an address that opens many without logging in.
ssh_answers() {
  timeout 5 "$BASH" -c 'exec 3<> "/dev/tcp/127.0.0.1/$1"; read -r said <&3; [[ $said == SSH-* ]]' - "$SSH_PORT"
}
newly_failed() { comm -13 <(grep '^! ' "$1") <(grep '^! ' "$2") | sed 's/^! //'; }
# A backup or another job on a timer that the switch cut into is run once more, since its timer may be hours away.
again() {
  local unit
  while read -r unit; do
    [[ "$retried" != *" $unit "* ]] || continue
    case $(systemctl show -P TriggeredBy "$unit") in *.timer*) ;; *) continue ;; esac
    retried+="$unit "
    systemctl start --no-block "$unit" || true
  done < <(newly_failed "$1" "$2")
}
# What systemd does not start again, and no timer or socket either.
given_up() {
  local unit
  while read -r unit; do
    [ "$(systemctl show -P SubState "$unit")$(systemctl show -P TriggeredBy "$unit")" != failed ] || echo "$unit"
  done < <(newly_failed "$1" "$2")
}

# One line for each thing that works, and one for each service that does not run.
standing() {
  local system=$1 web=$2 unit pid port line pids
  ! timeout 300 "$system/etc/ryra/deploy/health" > "$work/health" 2>&1 || echo 'its own checks'
  ! ssh_answers 2> /dev/null || echo SSH
  ! timeout 30 git ls-remote -q "$templates" refs/heads/main > /dev/null 2>&1 || echo 'the internet'
  if command -v tailscale > /dev/null; then
    [ "$(tailscale status --json --peers=false 2> /dev/null | jq -r .BackendState)" != Running ] || echo Tailscale
  fi
  ss -H -ltnp | while read -r line; do
    port=$(awk '{print $4}' <<< "$line")
    port=${port##*:}
    [ "$port" -lt 32768 ] || continue
    pids=$(grep -o 'pid=[0-9]*' <<< "$line" | head -n 1) || continue
    pid=${pids#pid=}
    unit=$(sed -n 's|^0::/system.slice/||p' "/proc/$pid/cgroup" 2> /dev/null) || continue
    [ -n "$unit" ] || continue
    unit=${unit##*/}
    echo "$unit on port $port"
    [ "$web" = all ] || grep -qxF "$unit answering on port $port" "$web" || continue
    case $(curl -s -o /dev/null -m 10 -w '%{http_code}' "http://127.0.0.1:$port/" || true) in
      [1-4][0-9][0-9]) echo "$unit answering on port $port" ;;
    esac
  done
  { systemctl list-units --type=service --state=failed,auto-restart --plain --no-legend || true; } |
    awk '$1 !~ /^ryra-(self-update|switch)/ { print "! " $1 }'
}
broken() {
  comm -23 <(grep -v '^! ' "$1") <(grep -v '^! ' "$2")
  newly_failed "$1" "$2"
}
# Everything that worked before has to work for half a minute without a break.
settles() {
  local system=$1 before=$2 since='' end=$((SECONDS + 600)) retried=' '
  while :; do
    standing "$system" "$before" | sort -u > "$work/now"
    broken "$before" "$work/now" > "$work/broken"
    if [ -s "$work/broken" ]; then
      since=
      again "$before" "$work/now"
      given_up "$before" "$work/now" > "$work/given-up"
      if [ -s "$work/given-up" ]; then
        mv "$work/given-up" "$work/broken"
        return 1
      fi
      [ $SECONDS -lt $end ] || return 1
    else
      [ -n "$since" ] || since=$SECONDS
      [ $((SECONDS - since)) -lt 30 ] || return 0
    fi
    sleep 5
  done
}
stopped_working() {
  local lines
  mapfile -t lines < <(sed 's/\.service.*//' "$work/broken" | awk '!said[$0]++' | head -n 5)
  listed "${lines[@]}"
}
refuse() {
  printf '%s\n%s\n' "$1 $SOURCE" "$2" > "$work/refused.new"
  sync "$work/refused.new"
  mv "$work/refused.new" "$work/refused"
}

free_on() { df --output=avail -B1 "$1" | tail -n 1; }
# Without the snapshot NixOS takes before a switch: this changes only what the machine starts with.
starts_with() { NIXOS_NO_CHECK=1 "$1/bin/switch-to-configuration" boot; }
gigabytes() { awk -v bytes="$1" 'BEGIN { printf "%.1f", bytes / 1e9 }'; }

# Only versions an update made, never one somebody deployed, and never the last two.
forget_older() {
  local link target number keep=() gone=()
  mapfile -t keep < <(readlink -f /run/booted-system "$current" "$profile" "$@"; tail -n 2 "$work/made" 2>/dev/null || true)
  for link in "$profile"-*-link; do
    target=$(readlink -f "$link")
    grep -qxF "$target" "$work/made" 2>/dev/null || continue
    ! printf '%s\n' "${keep[@]}" | grep -xF "$target" > /dev/null || continue
    number=${link#"$profile"-}
    gone+=("${number%-link}")
  done
  [ ${#gone[@]} = 0 ] || nix-env -p "$profile" --delete-generations "${gone[@]}"
}

deploying() {
  systemctl is-active ryra-switch.service ryra-go-back.service ryra-go-back.timer \
    nixos-rebuild-switch-to-configuration.service 2> /dev/null | grep -E '^(de)?activ' > /dev/null
}

agent_works() {
  local pid login one env=()
  for pid in $(pgrep -x hc || true); do
    tr '\0' '\n' < "/proc/$pid/cmdline" 2> /dev/null | grep -x serve > /dev/null || continue
    login=$(stat -c %U "/proc/$pid") || continue
    env=()
    while IFS= read -r -d '' one; do
      case $one in HC_* | XDG_* | HOME=* | PATH=*) env+=("$one") ;; esac
    done < "/proc/$pid/environ"
    timeout 20 runuser -u "$login" -- env -i "${env[@]}" "/proc/$pid/exe" ls --json 2> /dev/null |
      jq -e 'any(.terminals[]; .status == "working")' > /dev/null || continue
    return 0
  done
  return 1
}

# Whether the restart an update waited for has been, and `started` is the one to say how it went.
from_another_start() {
  [ -e "$work/pending" ] && [ "$(sed -n 6p "$work/pending")" != "$(cat /proc/sys/kernel/random/boot_id)" ]
}

restart_when_quiet() {
  local since
  since=$(fact waits)
  if [ $(($(date +%s) - ${since:-0})) -lt $((7 * 86400 - 7200)) ] && agent_works; then
    note why agent
    echo 'An agent is working here, so the restart waits for the next night.'
    return 0
  fi
  case $(date +%H) in
    01 | 02 | 03 | 04 | 05) systemctl reboot ;;
    *) note why night; echo 'The restart waits for the night.' ;;
  esac
}

run() {
  local old new changed node have want fresh drv theirs name before after need free pause status one
  local files=() given=()
  mkdir -p "$work"
  chmod 700 "$work"
  rm -f "$work/said"
  tidy
  export XDG_CACHE_HOME=$work/cache
  while deploying || [ "$(systemctl show -P MainPID ryra-self-update-restart)" != 0 ]; do sleep 10; done
  old=$(running)
  if [ -e "$work/pending" ]; then
    if ! from_another_start && [ "$old" = "$(sed -n 3p "$work/pending")" ]; then
      restart_when_quiet
      return
    fi
    rm "$work/pending"
    note waits '' why ''
  fi

  if ! changed=$(diff -rq --no-dereference "$SOURCE" /etc/nixos); then
    mapfile -t files < <(sed "s|$SOURCE|/etc/nixos|g; s/^Files \(.*\) and .* differ\$/\1/; s/^Symbolic links \(.*\) and .* differ\$/\1/
      s|^Only in \(.*\): |\1/|; s|//*|/|g" <<< "$changed" | head -n 3)
    fail "Somebody changed $(listed "${files[@]}") on the server itself and has not built it. An update would undo that, so nothing was updated."
  fi
  node=$(jq -er '.nodes[.root].inputs["ryra-template"] | strings' "$SOURCE/flake.lock") &&
    jq -e --arg node "$node" ".nodes[\$node].original == $source_of" "$SOURCE/flake.lock" > /dev/null ||
    fail "The folder this server is built from chooses its own version of Ryra's templates, so the server cannot update itself."
  have=$(jq -er --arg node "$node" '.nodes[$node].locked.rev' "$SOURCE/flake.lock")

  for pause in 60 240 600 0; do
    rm -rf "$work/history"
    ! git clone -q --bare --filter=tree:0 --no-tags "$templates" "$work/history" || break
    [ "$pause" != 0 ] || fail 'GitHub could not be reached, so the server does not know whether there are newer versions.'
    sleep "$pause"
  done
  want=$(git -C "$work/history" rev-parse -q --verify refs/heads/checked) || want=
  if [ -z "$want" ] || [ "$want" = "$have" ] ||
    ! git -C "$work/history" merge-base --is-ancestor "$have" "$want" 2> /dev/null; then
    note failed '' looked "$(date +%s)"
    echo 'It has the newest versions that passed the checks.'
    return
  fi
  if [ "$(head -n 1 "$work/refused" 2> /dev/null)" = "$want $SOURCE" ]; then
    fail "$(sed -n 2p "$work/refused")"
  fi

  mend
  touch "$work/building"
  sync "$work/building" "$work"
  fresh=$work/source
  cp -r "$SOURCE" "$fresh"
  chmod -R u+w "$fresh"
  # Nix would write the exact commit as what the folder asks for, and `nix flake update` would then stay on it.
  nix flake lock --override-input ryra-template "github:ryra-dev/ryra-templates/$want" \
    --output-lock-file "$work/lock" "path:$fresh"
  jq ".nodes[.nodes[.root].inputs[\"ryra-template\"]].original = $source_of" "$work/lock" > "$fresh/flake.lock"

  read -r drv theirs < <(nix eval --raw --no-update-lock-file "path:$fresh#nixosConfigurations.\"$MACHINE\".config" \
    --apply 'c: "${c.system.build.toplevel.drvPath} ${builtins.toJSON c.ryra.updates.versions}"') || true
  [[ "$drv" == /nix/store/*.drv ]] || fail 'The newer versions could not be read together with the configuration of this server, so nothing was updated.'
  while IFS=$'\t' read -r name before after; do
    [ -n "$name" ] || continue
    fail "$name would go from $before to $after, which its data may not survive without a person, so nothing was updated."
  done < <(jq -rn --argjson old "$VERSIONS" --argjson new "$theirs" '
    def major: capture("^(?<it>0\\.[0-9]+|[0-9]+)").it;
    $old | to_entries[] | select($new[.key] and ($new[.key] | major) != (.value | major))
    | [.key, .value, $new[.key]] | @tsv')

  need=$(($(nix path-info -S "$old" | awk '{print $2}') + 1000000000))
  if [ "$(free_on /nix/store)" -lt "$need" ]; then
    forget_older
    nix-collect-garbage > /dev/null
    free=$(free_on /nix/store)
    [ "$free" -ge "$need" ] ||
      fail "The disk has $(gigabytes "$free") GB free and an update needs $(gigabytes "$need"), so nothing was updated."
  fi
  nix build --out-link "$work/new" --max-jobs 1 --fallback "$drv^out" ||
    fail 'The newer versions could not be built, so nothing was updated.'
  new=$(readlink -f "$work/new")
  sync

  while deploying; do sleep 10; done
  if [ "$(running)" != "$old" ]; then
    echo 'Somebody deployed to this server meanwhile, so the update waits for the next night.'
    return
  fi
  if [ "$(kernel_of "$old")" != "$(kernel_of "$new")" ]; then
    need=$(($(du -Lcb "$new/kernel" "$new/initrd" | tail -n 1 | cut -f1) + 5000000))
    if [ "$(free_on "$KERNELS")" -lt "$need" ]; then
      forget_older
      starts_with "$old"
      [ "$(free_on "$KERNELS")" -ge "$need" ] ||
        fail 'The boot partition is full, so nothing was updated. Removing older versions of the server makes room.'
    fi
  fi
  timeout 3600 "$new/etc/ryra/deploy/preflight" ||
    fail 'The backup before the update did not work, so nothing was updated.'

  # The name a deploy looks for, so that one waits for the other. The unit goes back by itself when it is cut off.
  for one in SOURCE SSH_PORT LOADER KERNELS SSL_CERT_FILE HOME http_proxy https_proxy all_proxy no_proxy; do
    [ -z "${!one:-}" ] || given+=(-E "$one")
  done
  status=0
  systemd-run --quiet --collect --pipe --wait --unit=ryra-switch -p RuntimeMaxSec=5400 -p TimeoutStopSec=1800 \
    -p "ExecStopPost=$0 back $old" "${given[@]}" \
    "$0" switch "$old" "$new" "$want" || status=$?
  [ $status = 0 ] || exit $status
  [ ! -e "$work/pending" ] || restart_when_quiet
}

# What NixOS says may not change under a running system, such as another D-Bus.
only_by_restart() {
  local none='{}'
  jq -en --argjson old "$(cat "$1/switch-inhibitors" 2> /dev/null || echo "$none")" \
    --argjson new "$(cat "$2/switch-inhibitors" 2> /dev/null || echo "$none")" \
    'any($old | to_entries[]; .key as $key | $new | has($key) and .[$key] != $old[$key])' > /dev/null
}

switch() {
  local old=$1 new=$2 want=$3 base live=yes now what
  if [ "$(running)" != "$old" ] || systemctl is-active --quiet ryra-go-back.timer; then
    echo 'Somebody deployed to this server meanwhile, so the update waits for the next night.'
    return
  fi
  standing "$old" all | sort -u > "$work/before"
  sync "$work/before"
  if only_by_restart "$old" "$new"; then
    live=no
  else
    echo "$old" > /run/ryra-self-update-trying
    "$new/bin/switch-to-configuration" test || echo 'The switch reported problems.'
    if [ "$(running)" != "$new" ] || ! settles "$new" "$work/before"; then
      what='the switch itself'
      [ "$(running)" != "$new" ] || what=$(stopped_working)
      go_back "$old"
      refuse "$want" "Newer versions were installed and taken back, because this stopped working with them: $what. The version before runs."
      fail "$(sed -n 2p "$work/refused")"
    fi
  fi

  base=$(fact base)
  if [ "$(fact system)" != "$old" ] || [ -z "$base" ]; then base=$old; fi
  now=$(date +%s)
  nix-env -p "$profile" --set "$new"
  echo "$new" >> "$work/made"
  forget_older "$old" "$new"
  if [ $live = no ] || [ "$(kernel_of /run/booted-system)" != "$(kernel_of "$new")" ]; then
    # The version that is known to start stays the one the machine starts with, until this one has.
    printf '%s\n' "$old" "$new" "$([ $live = yes ] && echo "$new" || echo "$old")" "$want" "$base" \
      "$(cat /proc/sys/kernel/random/boot_id)" > "$work/pending.new"
    sync "$work/pending.new"
    mv "$work/pending.new" "$work/pending"
    starts_with "$old"
    note waits "$now"
  else
    starts_with "$new"
  fi
  if [ $live = yes ]; then
    note system "$new" base "$base" revision "$want" at "$now"
  fi
  note failed '' looked "$now"
  rm -f /run/ryra-self-update-trying "$work/refused"
}
go_back() {
  NIXOS_NO_CHECK=1 "$1/bin/switch-to-configuration" test || echo 'Going back reported problems.'
  rm -f /run/ryra-self-update-trying
}
back() {
  [ -e /run/ryra-self-update-trying ] || return 0
  go_back "$1"
}

# A new version's sources are hundreds of megabytes that nothing reads again.
tidy() { rm -rf "$work"/{cache,history,source,lock,new}; }
stopped() {
  tidy
  sync
  rm -f "$work/building"
  [ "${SERVICE_RESULT:-success}" != success ] && [ ! -e "$work/said" ] || return 0
  note failed 'The update stopped before it was done, and the version before runs.'
}

# The entry of $1 as GRUB names it, through the submenus it is in.
grub_entry() {
  awk -v init="init=$1/init" '
    /^submenu "/ { split($0, part, "\""); under[++depth] = part[2] }
    /^menuentry "/ { split($0, part, "\""); title = part[2]; inside = 1 }
    /^  (linux|multiboot|module) / && title && depth && index($0 " ", init " ") {
      for (i = 1; i <= depth; i++) printf "%s>", under[i]
      print title
      exit
    }
    /^}/ { if (inside) inside = 0; else depth-- }' "$KERNELS/grub/grub.cfg"
}
# A restart starts the new version once. Any start after that is of the version before, until `started` has seen it work.
stopping() {
  local new entry=''
  [ "$(systemctl is-system-running || true)" = stopping ] && [ -e "$work/pending" ] || return 0
  [ "$(running)" = "$(sed -n 3p "$work/pending")" ] || return 0
  new=$(sed -n 2p "$work/pending")
  case $LOADER in
    grub)
      entry=$(grub_entry "$new")
      [ -z "$entry" ] || grub-editenv "$KERNELS/grub/grubenv" set "next_entry=$entry"
      ;;
    systemd-boot)
      entry=$(grep -lF "init=$new/init" "$KERNELS"/loader/entries/*.conf | head -n 1)
      [ -z "$entry" ] || bootctl set-oneshot "$(basename "$entry")"
      ;;
  esac
  [ -n "$entry" ] || starts_with "$new"
  touch "$work/armed"
  sync
}

# Nix calls a path valid before its files are on the disk, so a power cut can leave empty or missing ones.
# Nothing keeps what an update had made by then. Collecting removes what is on the disk, verifying forgets the rest.
mend() {
  [ -e "$work/building" ] || return 0
  nix-collect-garbage --option keep-outputs false --option keep-derivations false > /dev/null
  nix-store --verify || echo 'Something this server uses is missing from its disk.'
  sync
  rm -f "$work/building"
}
started() {
  judge
  mend
}
judge() {
  local old new want base why
  from_another_start || return 0
  { read -r old; read -r new; read -r _; read -r want; read -r base; } < "$work/pending"
  if [ "$(running)" = "$new" ]; then
    rm -f "$work/armed"
    if settles "$new" "$work/before"; then
      [ "$(running)" = "$new" ] || return 0
      starts_with "$new"
      note system "$new" base "$base" revision "$want" at "$(date +%s)" waits '' why ''
      rm "$work/pending"
      return
    fi
    [ "$(running)" = "$new" ] || return 0
    why="The server restarted with newer versions and went back, because this did not work after it: $(stopped_working)."
  elif [ "$(running)" = "$old" ] && [ -e "$work/armed" ]; then
    why='The server did not start with the newer versions, so it runs the version before.'
  else
    [ "$(running)" != "$old" ] || nix-env -p "$profile" --set "$old"
    rm -f "$work/pending" "$work/armed"
    note waits '' why ''
    return
  fi
  refuse "$want" "$why"
  nix-env -p "$profile" --set "$old"
  starts_with "$old"
  rm -f "$work/pending" "$work/armed"
  note failed "$why" waits '' why ''
  [ "$(running)" = "$old" ] || systemctl reboot
}

"$@"
