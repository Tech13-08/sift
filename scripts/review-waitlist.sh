#!/usr/bin/env bash
# Review pending Gmail OAuth test-user waitlist requests one by one.
# Approve → open Cloud Console Audience page (you add the test user) → Enter → email them.
# Deny / skip / quit as prompted.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

DB_USER="${DB_USER:-$(kubectl get cm sift-config -o jsonpath='{.data.DB_USER}' 2>/dev/null || echo postgres)}"
DB_NAME="${DB_NAME:-$(kubectl get cm sift-config -o jsonpath='{.data.DB_NAME}' 2>/dev/null || echo sift)}"
GCP_PROJECT="${GCP_PROJECT:-${GOOGLE_CLOUD_PROJECT:-sift-emailreader}}"
AUDIENCE_URL="https://console.cloud.google.com/auth/audience?project=${GCP_PROJECT}"

psql_q() {
  kubectl exec -i deploy/postgres -- psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -At "$@"
}

copy_clipboard() {
  local text="$1"
  if command -v clip.exe >/dev/null 2>&1; then
    printf '%s' "$text" | clip.exe && return 0
  fi
  if command -v pbcopy >/dev/null 2>&1; then
    printf '%s' "$text" | pbcopy && return 0
  fi
  if command -v xclip >/dev/null 2>&1; then
    printf '%s' "$text" | xclip -selection clipboard && return 0
  fi
  if command -v xsel >/dev/null 2>&1; then
    printf '%s' "$text" | xsel --clipboard && return 0
  fi
  return 1
}

open_url() {
  local url="$1"
  if command -v cmd.exe >/dev/null 2>&1; then
    cmd.exe /c start "" "$url" >/dev/null 2>&1 && return 0
  fi
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 && return 0
  fi
  if command -v open >/dev/null 2>&1; then
    open "$url" >/dev/null 2>&1 && return 0
  fi
  echo "Open this URL manually: $url"
}

mark_status() {
  local id="$1"
  local status="$2"
  psql_q -c "UPDATE access_waitlist SET status='${status}', reviewed_at=NOW() WHERE id='${id}'::uuid;"
}

echo "Pending waitlist (project=${GCP_PROJECT})"
echo "Audience: ${AUDIENCE_URL}"
echo

mapfile -t ROWS < <(psql_q -c "
SELECT id::text || E'\t' || email || E'\t' || COALESCE(to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI'), '')
FROM access_waitlist
WHERE status = 'pending'
ORDER BY created_at ASC;
")

if [[ ${#ROWS[@]} -eq 0 ]]; then
  echo "No pending requests."
  exit 0
fi

echo "Found ${#ROWS[@]} pending."
echo

for row in "${ROWS[@]}"; do
  [[ -z "$row" ]] && continue
  IFS=$'\t' read -r id email created <<<"$row"
  echo "────────────────────────────────────────"
  echo "Email:   $email"
  echo "Requested: $created UTC"
  echo "id:      $id"
  echo
  while true; do
    read -r -p "approve / deny / skip / quit? [a/d/s/q] " ans || exit 1
    case "${ans,,}" in
      a|approve|y|yes)
        if copy_clipboard "$email"; then
          echo "Copied $email to clipboard."
        else
          echo "(clipboard unavailable — copy manually: $email)"
        fi
        echo "Opening Google Auth Audience (Test users)…"
        open_url "$AUDIENCE_URL"
        echo
        echo "Add this email as a test user in Console, then press Enter."
        read -r -p "Press Enter after adding (or type abort to cancel)… " confirm || exit 1
        if [[ "${confirm,,}" == "abort" ]]; then
          echo "Left pending."
          break
        fi
        echo "Sending access email…"
        if node "$ROOT/scripts/send-waitlist-access-email.js" "$email"; then
          mark_status "$id" approved
          echo "Approved + emailed: $email"
        else
          echo "Mail failed — left pending so you can retry." >&2
        fi
        break
        ;;
      d|deny|n|no)
        mark_status "$id" denied
        echo "Denied: $email"
        break
        ;;
      s|skip)
        echo "Skipped (still pending)."
        break
        ;;
      q|quit)
        echo "Done."
        exit 0
        ;;
      *)
        echo "Enter a, d, s, or q."
        ;;
    esac
  done
  echo
done

echo "Queue finished."
