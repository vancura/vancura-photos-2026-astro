/**
 * Prettier formats Markdown and YAML only. TypeScript, JavaScript, JSON, CSS and Astro frontmatter belong to Biome.
 * The JS-looking options still apply to fenced code blocks inside Markdown, and singleQuote to YAML.
 *
 * @type {import('prettier').Config}
 */
export default {
  singleQuote: true,
  trailingComma: 'all',
  printWidth: 120,
  endOfLine: 'lf',
  proseWrap: 'always',
  // Long YAML values (cache keys, expressions) stay on one line.
  overrides: [{ files: ['*.yml', '*.yaml'], options: { proseWrap: 'preserve' } }],
};
