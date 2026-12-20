#!/usr/bin/env bash
# PostToolUse hook for Edit and Write: formats the one file Claude just changed, with the tool that owns its type
# (Biome for code, JSON, CSS and Astro frontmatter; Prettier for Markdown and YAML). Both honour their ignore files.
# Never fails the edit: a formatter problem leaves the file as written.
file=$(jq -r '.tool_input.file_path // empty' 2>/dev/null) || exit 0
[ -f "$file" ] || exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 0
case "$file" in
  *.ts | *.js | *.mjs | *.json | *.jsonc | *.css | *.astro)
    node_modules/.bin/biome format --write --no-errors-on-unmatched "$file" >/dev/null 2>&1 ;;
  *.md | *.yml | *.yaml)
    node_modules/.bin/prettier --write --log-level silent "$file" >/dev/null 2>&1 ;;
esac
exit 0
