#!/usr/bin/env bash
# PreToolUse guard for Bash: forces a permission prompt before any command that
# writes to R2 or Cloudflare (see CLAUDE.md "Actions that need the owner's explicit
# go-ahead"). Permission rules cannot express "process, unless --no-upload", hence a hook.
set -euo pipefail

cmd=$(jq -r '.tool_input.command // empty')
[ -z "$cmd" ] && exit 0

reason=""
# Check each simple command of a chain on its own, so a safe first half
# cannot excuse a remote second half.
while IFS= read -r part; do
  if printf '%s' "$part" | grep -Eq 'pnpm( run)? deploy\b|scripts/process/prune'; then
    reason="deploys the site and deletes unreferenced R2 objects"
  elif printf '%s' "$part" | grep -Eq 'wrangler (rollback|delete|r2|secret|versions deploy)\b'; then
    reason="changes the Cloudflare Worker or R2"
  elif printf '%s' "$part" | grep -Eq 'wrangler deploy\b' && ! printf '%s' "$part" | grep -q -- '--dry-run'; then
    reason="deploys the Worker"
  elif printf '%s' "$part" | grep -Eq 'pnpm( run)? process\b|scripts/process/index' && ! printf '%s' "$part" | grep -q -- '--no-upload'; then
    reason="uploads to R2 and rewrites manifest.json"
  fi
  [ -n "$reason" ] && break
done < <(printf '%s\n' "$cmd" | sed -E 's/(&&|\|\||;|\|)/\n/g')

[ -z "$reason" ] && exit 0

jq -n --arg r "This command $reason. CLAUDE.md requires the owner's explicit go-ahead." '{
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "ask",
    permissionDecisionReason: $r
  }
}'
