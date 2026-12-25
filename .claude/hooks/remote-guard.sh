#!/usr/bin/env bash
# PreToolUse guard for Bash: forces a permission prompt before any command that
# writes to R2 or Cloudflare, or touches the secrets in .env / .dev.vars (see
# CLAUDE.md "Actions that need the owner's explicit go-ahead"). Permission rules
# cannot express "process, unless --no-upload", hence a hook. It also asks before
# git commands that throw away work: the gitignored source photos and an
# uncommitted manifest.json exist nowhere else (tests: scripts/hooks/remote-guard.test.mjs).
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

# Secrets: any mention of .env (other than .env.example) or .dev.vars, or a name that starts with a glob after its
# dot (`.[e]nv`, `.??v`, `.*v`, `.{e,x}nv`, quoted or not). Only jq's exact `.[]` and `.[0]` are removed first.
# A loop, not /g: each match consumes the next character, which in `.[].[0]` starts the next filter.
secrets=$(sed -E -e :a -e 's/\.\[[0-9]*\]([^[:alnum:]_]|$)/\1/' -e ta <<<"${cmd//.env.example/}")

if has "$secrets" "\.env($E|[^[:alnum:]_])|\.dev\.vars|\.(e|en|env|d|de|dev)[][*?{]|(^|$S|/|[\"'])\.[][*?{]"; then
    ask "This command touches .env or .dev.vars, which hold the R2 secrets."
fi

remote="deploy|wrangler|process|prune"
# Anything that hides the real command from a plain-text check gets a prompt.
# Destructive git words only: a plain `git` would also catch every `$(git rev-parse ...)`.
discard="(^|[^[:alnum:]_])git([^[:alnum:]_-].*)?[^[:alnum:]_-](reset|clean|checkout|restore|switch|stash|branch|push|rm|worktree)([^[:alnum:]_-]|\$)"

if has "$cmd" '\$\(|`|\\|(^|[^[:alnum:]])eval|(sh|bash|zsh)'"$S"'+-c' && { has "$cmd" "$remote" || has "$cmd" "$discard"; }; then
    ask "This command builds a deploy, process, wrangler or git call indirectly."
fi

# `git`, then any global options (`-C dir`, `-c key=value`, `--no-pager`), then the subcommand.
G="(^|$S)git($S+-[^[:space:]]+($S+[^-[:space:]][^[:space:]]*)?)*$S+"
# Option words, each with an optional value, between a tool and its subcommand: `pnpm -C . run -s deploy`.
O="($S+-[^[:space:]]+($S+[^-[:space:]][^[:space:]]*)?)*"
PM="(pnpm|npm|yarn|bun)$O($S+run$O)?$S+"

# A short-flag group holding one of the given letters: `-f`, `-uf`, `-df`.
flag() { printf '%s' "-[[:alpha:]]*[$1][[:alpha:]]*"; }

# shortcut: `git checkout <path>` without `--`, and `git -C "dir with spaces"`, are not caught (a path looks
# like a branch name); parse the arguments properly if an agent ever trips over it.

# shortcut: other .env readers are not caught (`find . -exec cat`, `xargs`, `git grep --untracked`, `cat $(ls -a | ...)`,
# a path built from variables); the guard is a seatbelt, so widen it only when an agent actually trips over one.

# Check each simple command on its own, so a safe first half cannot excuse a
# remote second half.
while IFS= read -r part; do
    if has "$part" "${G}reset$S(.*$S)?(--hard|--merge)$E|${G}clean$E|${G}rm$S(.*$S)?($(flag f)|--force)$E|${G}worktree$S+remove$S(.*$S)?($(flag f)|--force)$E|${G}checkout$S(.*$S)?(--|\.|$(flag f)|--force)$E|${G}switch$S(.*$S)?($(flag f)|--force|--discard-changes)$E"; then
        ask "This git command discards uncommitted work (gitignored source photos, manifest.json)."
    elif has "$part" "${G}restore$E" && ! { has "$part" "$S--staged$E" && ! has "$part" "$S(--worktree|-W)$E"; }; then
        ask "git restore discards uncommitted work in the working tree."
    elif has "$part" "${G}stash$S+(drop|clear)$E|${G}branch$S(.*$S)?($(flag DfM)|--force)$E"; then
        ask "This git command deletes a stash or a branch that may hold unmerged work."
    elif has "$part" "${G}push$S(.*$S)?($(flag fd)|--force|--force-with-lease(=[^[:space:]]*)?|--force-if-includes|--mirror|--delete|\+[^[:space:]]+|:[^[:space:]]+)$E"; then
        ask "This push rewrites or deletes remote history."
    elif has "$part" "${PM}deploy$E|scripts/process/prune"; then
        ask "This command deploys the site and deletes unreferenced R2 objects."
    elif has "$part" "wrangler$O$S+(rollback|delete|r2|secret|versions$S+deploy)$E"; then
        ask "This command changes the Cloudflare Worker or R2."
    elif has "$part" "wrangler$O$S+deploy$E" && ! has "$part" "(^|$S)--dry-run$E"; then
        ask "This command deploys the Worker."
    elif has "$part" "${PM}process$E|scripts/process/index" \
        && ! has "$part" "(^|$S)--no-upload$E"; then
        ask "This command uploads to R2 and rewrites manifest.json."
    elif has "$part" "(^|$S)grep$S(.*$S)?($(flag rR)|--recursive|--dereference-recursive|-[[:alpha:]]*d$S*recurse|--directories(=|$S+)recurse)$E" \
        || has "$part" "(^|$S)rg$S(.*$S)?($(flag u)|--unrestricted|--no-ignore[^[:space:]]*)$E"; then
        # Any recursive grep: it ignores .gitignore, and with no path or "$PWD" it still reaches .env.
        ask "A recursive grep, or rg without its ignore files, can read .env; use plain rg, which skips it."
    fi

done < <(printf '%s\n' "$cmd" | tr ';&|()' '\n\n\n\n\n')

exit 0
