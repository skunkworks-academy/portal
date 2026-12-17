#!/usr/bin/env bash
set -euo pipefail

# No production requests. Mock only curl/sleep to exercise the actual
# deployment probe and preserve its strict 401/403 acceptance contract.
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/curl" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
headers=""
method=""
while (( "$#" )); do
  case "$1" in
    -D) headers="$2"; shift 2 ;;
    -X) method="$2"; shift 2 ;;
    *) shift ;;
  esac
done
if [[ "$method" == "OPTIONS" ]]; then
  cat > "$headers" <<'HEADERS'
Access-Control-Allow-Origin: https://portal.skunkworksacademy.com
Access-Control-Allow-Methods: GET,POST,PATCH,PUT,DELETE,OPTIONS
Access-Control-Allow-Headers: authorization,content-type
HEADERS
  printf '204'
  exit 0
fi
count="$(cat "$PROBE_ATTEMPTS")"
count=$((count + 1))
printf '%s' "$count" > "$PROBE_ATTEMPTS"
case "$PROBE_SCENARIO" in
  recovery) if (( count < 3 )); then printf 404; else printf 401; fi ;;
  protected) printf 403 ;;
  missing) printf 404 ;;
  public) printf 200 ;;
  server-error) printf 503 ;;
  *) exit 2 ;;
esac
SH
cat > "$tmp/sleep" <<'SH'
#!/usr/bin/env bash
exit 0
SH
chmod +x "$tmp/curl" "$tmp/sleep"
export PATH="$tmp:$PATH" PROBE_ATTEMPTS="$tmp/attempts"
for case in recovery protected missing public server-error; do
  export PROBE_SCENARIO="$case"
  printf '0' > "$PROBE_ATTEMPTS"
  if [[ "$case" == recovery || "$case" == protected ]]; then
    bash "$root/scripts/check-portal-profile-route.sh" > "$tmp/output" 2>&1
  else
    if bash "$root/scripts/check-portal-profile-route.sh" > "$tmp/output" 2>&1; then
      echo "Unsafe profile route unexpectedly passed: $case" >&2
      exit 1
    fi
  fi
  count="$(cat "$PROBE_ATTEMPTS")"
  case "$case" in
    recovery) [[ "$count" == 3 ]] ;;
    protected) [[ "$count" == 1 ]] ;;
    missing) [[ "$count" == 12 ]] ;;
    public|server-error) [[ "$count" == 1 ]] ;;
  esac
done
echo 'Verified profile route retries only temporary 404, and fails closed otherwise.'
