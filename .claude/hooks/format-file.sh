#!/usr/bin/env bash
# PostToolUse hook for Edit and Write: formats the one file Claude just changed, with the tool that owns its type
# (Biome for code, JSON, CSS and Astro frontmatter; Prettier for Markdown and YAML). Both honour their ignore files.
# A formatter failure (a parse error) leaves the file as written and is shown to Claude: exit 2 with its output.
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
        run node_modules/.bin/biome format --write --no-errors-on-unmatched "$file" ;;
    *.md | *.yml | *.yaml)
        run node_modules/.bin/prettier --write --log-level warn "$file" ;;
esac
exit 0
