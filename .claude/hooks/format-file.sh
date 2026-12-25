#!/usr/bin/env bash
# PostToolUse hook for Edit and Write: formats and lints the one file Claude just changed, with the tool that owns its
# type (Biome for code, JSON, CSS and Astro; Prettier and lint-yaml.ts for Markdown and YAML). A failure (a parse error,
# or a lint error with no safe fix) is shown to Claude: exit 2 with its output.
file=$(jq -r '.tool_input.file_path // empty' 2>/dev/null) || exit 0
[ -f "$file" ] || exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 0

run() {
    out=$("$@" 2>&1) && return
    printf 'format-file: %s failed on %s:\n%s\n' "${1##*/}" "$file" "$out" >&2
    exit 2
}

case "$file" in
    *.ts | *.js | *.mjs | *.json | *.jsonc | *.css | *.astro)
        # Unused code is left to `pnpm run lint`: an import is often added one edit before the code that uses it.
        run node_modules/.bin/biome check --write --no-errors-on-unmatched \
            --skip=correctness/noUnusedImports --skip=correctness/noUnusedVariables "$file" ;;
    *.md)
        run node_modules/.bin/prettier --write --log-level warn "$file" ;;
    *.yml | *.yaml)
        run node_modules/.bin/prettier --write --log-level warn "$file"
        run node_modules/.bin/tsx scripts/lint-yaml.ts "$file" ;;
esac
exit 0
