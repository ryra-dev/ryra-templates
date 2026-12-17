#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
temporary="$(mktemp catalog.json.XXXXXX)"
views="$(mktemp views.json.XXXXXX)"
icons="$(mktemp icons.json.XXXXXX)"
trap 'rm -f "$temporary" "$views" "$views.next" "$icons" "$icons.next"' EXIT
# Views are not Nix, and machines evaluate `index`, so they join only the published catalog.
# A preview is a binary file, which `nix eval` cannot read and Ryra does not fetch beside
# catalog.json, so it goes in as base64.
# One thing a view template brings beside its view, as a line of JSON: where it goes, what
# kind of thing it is, and the file whose text it holds where it holds any.
thing() {
  if [ -n "${3:-}" ]; then
    jq -cn --arg path "$1" --arg kind "$2" --rawfile text "$3" '{path: $path, kind: $kind, text: $text}'
  else
    jq -cn --arg path "$1" --arg kind "$2" '{path: $path, kind: $kind}'
  fi
}
# What the template in the folder $1 brings: the files under with/, a folder for every
# directory there and under sample/ and for every folder start/ names, what a new note of a
# folder starts as, and the notes of sample/ as examples.
brings() {
  local directory="${1%/}" file path
  if [ -d "$directory/with" ]; then
    while IFS= read -r file; do
      thing "${file#"$directory/with/"}" file "$file"
    done < <(find "$directory/with" -type f | LC_ALL=C sort)
  fi
  {
    for part in with sample; do
      if [ -d "$directory/$part" ]; then
        (cd "$directory/$part" && find . -mindepth 1 -type d | sed 's|^\./||')
      fi
    done
    if [ -d "$directory/start" ]; then
      (cd "$directory/start" && find . -type f -name '*.md' | sed 's|^\./||; s|\.md$||')
    fi
  } | LC_ALL=C sort -u | while IFS= read -r path; do
    thing "$path" folder
  done
  if [ -d "$directory/start" ]; then
    while IFS= read -r file; do
      path="${file#"$directory/start/"}"
      thing "${path%.md}" start "$file"
    done < <(find "$directory/start" -type f -name '*.md' | LC_ALL=C sort)
  fi
  if [ -d "$directory/sample" ]; then
    while IFS= read -r file; do
      case "$file" in
        *.md) thing "${file#"$directory/sample/"}" example "$file" ;;
        *) echo "$file is not a note: what a template always brings goes under with/" >&2; return 1 ;;
      esac
    done < <(find "$directory/sample" -type f | LC_ALL=C sort)
  fi
}
echo '{}' > "$views"
for directory in views/*/; do
  name="$(basename "$directory")"
  [ -f "$directory/view.base" ] || continue
  entry="$(jq --arg directory "views/$name" --rawfile base "$directory/view.base" \
    '. + {directory: $directory, base: $base}' "$directory/view.json")"
  # A template that is its view alone is made as it always was, and its sample is only what
  # its preview is drawn from.
  if [ -d "$directory/with" ] || [ -d "$directory/start" ]; then
    brought="$(brings "$directory" | jq -cs .)"
    entry="$(jq --argjson brings "$brought" '. + {brings: $brings}' <<< "$entry")"
  fi
  if [ -f "$directory/preview.png" ]; then
    entry="$(jq --rawfile preview <(base64 < "$directory/preview.png" | tr -d '\n') \
      '. + {preview: $preview}' <<< "$entry")"
  fi
  jq --arg name "$name" --argjson entry "$entry" '. + {($name): $entry}' "$views" > "$views.next"
  mv "$views.next" "$views"
done
# A service's icon.svg joins its entry the same way, as base64, so whatever reads the catalog
# draws the service's own mark without carrying a copy of it. An icon whose licence asks for
# credit has it in icon-credit.txt beside it, and the credit travels with it as iconCredit.
echo '{}' > "$icons"
for icon in services/*/icon.svg; do
  [ -f "$icon" ] || continue
  directory="$(dirname "$icon")"
  name="$(basename "$directory")"
  credit=""
  [ -f "$directory/icon-credit.txt" ] && credit="$(tr -d '\n' < "$directory/icon-credit.txt")"
  jq --arg name "$name" --arg credit "$credit" --rawfile icon <(base64 < "$icon" | tr -d '\n') \
    '. + {($name): ({icon: $icon} + (if $credit == "" then {} else {iconCredit: $credit} end))}' "$icons" > "$icons.next"
  mv "$icons.next" "$icons"
done
nix eval --json --no-write-lock-file .#index \
  | jq --slurpfile views "$views" --slurpfile icons "$icons" \
    '. + {views: $views[0]} | reduce ($icons[0] | to_entries[]) as $i (.; if .services[$i.key] then .services[$i.key] += $i.value else error("services/\($i.key)/icon.svg has no service beside it") end)' \
  > "$temporary"
case "${1:-}" in
  --check)
    if ! cmp -s catalog.json "$temporary"; then
      echo 'catalog.json is out of date. Run bash scripts/catalog.sh and commit it with the definitions.' >&2
      exit 1
    fi
    ;;
  '')
    chmod 644 "$temporary"
    mv "$temporary" catalog.json
    ;;
  *)
    echo 'Usage: bash scripts/catalog.sh [--check]' >&2
    exit 2
    ;;
esac
