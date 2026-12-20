#!/usr/bin/env bash
# Keeps exactly one open `feed-health` issue in step with the latest feed-health report:
#   level=warn, no open issue   -> open one (GitHub emails the owner once)
#   level=warn, status changed  -> update the body and comment (one email per change)
#   level=warn, unchanged       -> refresh the body silently
#   level=ok,   open issue      -> comment and close
# Inputs (env): LEVEL, SIGNATURE, TITLE, BODY (file), RUN_URL, GH_TOKEN, GH_REPO.
set -euo pipefail

label=feed-health
gh label create "$label" --color D93F0B --force \
  --description "An agency timetable is running out (opened and closed by CI)" >/dev/null

number=$(gh issue list --label "$label" --state open --limit 1 --json number --jq '.[0].number // empty')

if [[ "$LEVEL" == ok ]]; then
  if [[ -n "$number" ]]; then
    gh issue close "$number" --comment "Every timetable has at least 14 days of service again ($RUN_URL). Closing."
  fi
  exit 0
fi

if [[ -z "$number" ]]; then
  gh issue create --title "$TITLE" --label "$label" --body-file "$BODY"
  exit 0
fi

previous=$(gh issue view "$number" --json body --jq .body | grep -o -m1 '<!-- feed-health-signature: [^>]*-->' || true)
gh issue edit "$number" --title "$TITLE" --body-file "$BODY" >/dev/null
if [[ "$previous" != "<!-- feed-health-signature: $SIGNATURE -->" ]]; then
  gh issue comment "$number" --body "Status changed: **$TITLE**. Table above is current ($RUN_URL)."
fi
