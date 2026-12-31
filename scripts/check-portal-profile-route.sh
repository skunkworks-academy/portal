#!/usr/bin/env bash
set -euo pipefail

url="https://api.skunkworksacademy.com/api/me/profile"
origin="https://portal.skunkworksacademy.com"
headers=$(mktemp)
trap 'rm -f "$headers"' EXIT
status=$(curl --silent --show-error --max-time 20 -X OPTIONS -D "$headers" -o /dev/null -w '%{http_code}' \
  -H "Origin: $origin" -H 'Access-Control-Request-Method: PATCH' -H 'Access-Control-Request-Headers: authorization,content-type' "$url")
header() {
  awk -v key="$1" 'tolower(substr($0,1,length(key)+1)) == key ":" {line=substr($0,length(key)+2); sub(/^[[:blank:]]*/,"",line); sub(/\r$/,"",line); print tolower(line)}' "$headers"
}
allowed=$(header access-control-allow-origin)
methods=$(header access-control-allow-methods)
accepted=$(header access-control-allow-headers)
printf 'Profile preflight HTTP %s, allowed origin %s, methods %s, headers %s\n' "$status" "$allowed" "$methods" "$accepted"
[[ "$status" == 200 || "$status" == 204 ]]
[[ "$allowed" == "$origin" && "$methods" == *patch* ]]
[[ "$accepted" == *authorization* && "$accepted" == *content-type* ]]
# A newly published Function package can return 404 while Azure indexes the
# PATCH handler. Retry ONLY that startup status, for a bounded number of probes;
# never interpret a persistent 404, 200, 302 or 5xx as protected or ready.
for attempt in {1..12}; do
  patch_status=$(curl --silent --show-error --max-time 20 -X PATCH -H "Origin: $origin" -o /dev/null -w '%{http_code}' "$url" || true)
  echo "Unauthenticated Academy profile PATCH attempt $attempt: HTTP $patch_status."
  case "$patch_status" in
    401|403) exit 0 ;;
    404)
      if [[ "$attempt" -lt 12 ]]; then sleep 5; continue; fi
      ;;
  esac
  echo "Academy profile PATCH must require authentication; received HTTP $patch_status after $attempt probe(s)." >&2
  exit 1
done
exit 1
