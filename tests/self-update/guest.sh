# shellcheck shell=bash
set -Eeuo pipefail
trap 'echo "failed at line $LINENO of guest.sh: $BASH_COMMAND" >&2' ERR
password=only-for-this-disposable-guest
work=$(mktemp -d)
port() { jq -er --arg app "$1" '.[$app] | (.port // .localPort // (.localUrl // .url | capture(":(?<port>[0-9]+)").port))' /etc/ryra/apps.json; }
linkding=http://127.0.0.1:$(port linkding)
forgejo=http://127.0.0.1:$(port forgejo)
grafana=http://127.0.0.1:$(port grafana)
forgejo() { curl -fsS --user "ryra-admin:$password" -H 'Content-Type: application/json' "$@"; }
grafana() { curl -fsS --user "admin:$password" -H 'Content-Type: application/json' "$@"; }
token() { sed -n 's/.*name="csrfmiddlewaretoken" value="\([^"]*\)".*/\1/p' "$1" | head -n 1; }
post() {
  local page=$1; shift
  curl -fsS -b "$work/cookies" -c "$work/cookies" "$linkding/$page" -o "$work/page"
  test "$(curl -sS -H "Origin: $linkding" -b "$work/cookies" -c "$work/cookies" -o /dev/null -w '%{http_code}' \
    --data-urlencode "csrfmiddlewaretoken=$(token "$work/page")" "$@" "$linkding/$page")" = 302
}
login() { post login/ --data-urlencode username=hosting-check --data-urlencode "password=$password"; }
case $1 in
  seed)
    login
    post bookmarks/new --data-urlencode url=https://example.test/kept --data-urlencode 'title=Kept through the update' --data-urlencode tag_string=ryra
    forgejo -d '{"name":"kept","auto_init":true,"private":true}' "$forgejo/api/v1/user/repos" > /dev/null
    forgejo -d '{"title":"Kept issue","body":"x"}' "$forgejo/api/v1/repos/ryra-admin/kept/issues" > /dev/null
    grafana -d '{"dashboard":{"uid":"kept","title":"Kept dashboard","panels":[]},"overwrite":true}' "$grafana/api/dashboards/db" > /dev/null
    ;;
  intact)
    for _ in {1..60}; do ! login 2> /dev/null || break; sleep 1; done
    curl -fsS -b "$work/cookies" "$linkding/bookmarks" | grep -F 'Kept through the update' > /dev/null
    forgejo "$forgejo/api/v1/repos/ryra-admin/kept/issues" | jq -e '.[0].title == "Kept issue"' > /dev/null
    forgejo "$forgejo/api/v1/repos/ryra-admin/kept/contents/README.md" | jq -e '.size > 0' > /dev/null
    grafana "$grafana/api/dashboards/uid/kept" | jq -e '.dashboard.title == "Kept dashboard"' > /dev/null
    echo 'The bookmark, the repository with its issue and the dashboard are there.'
    ;;
  watch)
    cat > /var/lib/test/watch.sh <<WATCH
    while :; do
      printf '%s %s %s %s\n' "\$(date +%s)" "\$(awk '/^MemAvailable/ { a = \$2 } /^SwapFree/ { s = \$2 } END { print int(a / 1024), int(s / 1024) }' /proc/meminfo)" \
        "\$(curl -s -o /dev/null -m 5 -w '%{http_code}' $linkding/login/)" "\$(df --output=avail -BM /nix | tail -n 1)"
      sleep 2
    done >> /var/lib/test/watch.log
WATCH
    systemctl is-active -q test-watch || systemd-run -q --unit=test-watch -E PATH=/run/current-system/sw/bin /run/current-system/sw/bin/bash /var/lib/test/watch.sh
    ;;
  watched)
    awk '{ if (!n || $2 < m) m = $2; if (!n || $3 < s) s = $3; n++; if ($4 != 200) bad++ } END {
      printf "Lowest memory available %d MB, lowest swap free %d MB, linkding silent in %d of %d looks.\n", m, s, bad, n }' /var/lib/test/watch.log
    journalctl -u earlyoom --no-pager -q -o cat | grep -E 'sending SIG(TERM|KILL) to' || echo 'Nothing was killed for memory.'
    ;;
esac
rm -rf "$work"
