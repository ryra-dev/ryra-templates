#!/usr/bin/env bash
# check-majors.sh BEFORE AFTER, each what versions.nix gave: refuses a major version that changed,
# because a server already running keeps its data in the format of the one before. A 0.x release
# counts as a major one.
set -euo pipefail
changed=$(jq -rn --slurpfile before "$1" --slurpfile after "$2" '
  def major: capture("^(?<it>0\\.[0-9]+|[0-9]+)").it;
  if ($before[0] | length) == 0 then error("no versions to compare") else . end |
  $before[0] | to_entries[] | .key as $state | .value | to_entries[] |
  .value as $old | $after[0][$state][.key] as $new |
  select(($old | major) != ($new | major)) | "\(.key) \($old) -> \($new), for servers of NixOS \($state)"')
[ -z "$changed" ] || {
  printf 'A service that keeps data changed its major version, which a person has to look at:\n%s\n' "$changed" >&2
  exit 1
}
