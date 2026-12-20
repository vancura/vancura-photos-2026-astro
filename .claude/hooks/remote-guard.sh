#!/usr/bin/env bash
# PreToolUse guard for Bash: forces a permission prompt before any command that
# writes to R2 or Cloudflare, or touches the secrets in .env / .dev.vars (see
# CLAUDE.md "Actions that need the owner's explicit go-ahead"). Permission rules
# cannot express "process, unless --no-upload", hence a hook.
#
# This is a seatbelt against Claude's own mistakes, not a sandbox: it errs on the
# side of asking, and asks whenever it cannot tell.
set -euo pipefail

ask() {
  # Plain printf, not jq, so this still works when jq is the thing that failed.
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"%s"}}\n' "$1"
  exit 0
}
trap 'ask "remote-guard could not check this command, so it asks."' ERR

cmd=$(jq -r '.tool_input.command // empty')
[ -z "$cmd" ] && exit 0

# Here-string, not a pipe: with pipefail, grep -q quitting early can SIGPIPE the
# writer and turn a match into a failure, which would let the command through.
has() { grep -Eq -- "$2" <<<"$1"; }
S='[[:space:]]'
E="($S|\$)"

# Secrets: any mention of .env (other than .env.example) or .dev.vars.
if has "${cmd//.env.example/}" "\.env($E|[^[:alnum:]_])|\.dev\.vars|\.(e|en|env|d|de|dev)[][*?{]"; then
  ask "This command touches .env or .dev.vars, which hold the R2 secrets."
fi

remote="deploy|wrangler|process|prune"
# Anything that hides the real command from a plain-text check gets a prompt.
if has "$cmd" "$remote" && has "$cmd" '\$\(|`|\\|(^|[^[:alnum:]])eval|(sh|bash|zsh)'"$S"'+-c'; then
  ask "This command builds a deploy, process or wrangler call indirectly."
fi

# Check each simple command on its own, so a safe first half cannot excuse a
# remote second half.
while IFS= read -r part; do
  if has "$part" "(pnpm|npm|yarn|bun)($S+run)?$S+deploy$E|scripts/process/prune"; then
    ask "This command deploys the site and deletes unreferenced R2 objects."
  elif has "$part" "wrangler$S+(rollback|delete|r2|secret|versions$S+deploy)$E"; then
    ask "This command changes the Cloudflare Worker or R2."
  elif has "$part" "wrangler$S+deploy$E" && ! has "$part" "(^|$S)--dry-run$E"; then
    ask "This command deploys the Worker."
  elif has "$part" "(pnpm|npm|yarn|bun)($S+run)?$S+process$E|scripts/process/index" \
    && ! has "$part" "(^|$S)--no-upload$E"; then
    ask "This command uploads to R2 and rewrites manifest.json."
  fi
done < <(printf '%s\n' "$cmd" | tr ';&|()' '\n\n\n\n\n')

exit 0
