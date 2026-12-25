import { expect, test } from 'vitest';
import { yamlProblems } from '../../scripts/lint-yaml';

test('valid YAML, an empty file and several documents are clean', () => {
    expect(yamlProblems('a: &x 1\nb: *x\n')).toEqual([]);
    expect(yamlProblems('')).toEqual([]);
    expect(yamlProblems('a: 1\n---\na: 2\n')).toEqual([]);
});

test.each([
    ['a duplicate key', 'a: 1\na: 2\n', /unique/],
    ['an undefined alias', 'a: *nope\n', /nope/],
    ['an unknown tag', 'a: !foo 1\n', /foo/],
    ['broken syntax', 'a: [1, 2\n', /sequence/],
    ['a mistake in a later document', 'a: 1\n---\nb: 1\nb: 2\n', /unique/],
])('%s is reported', (_, text, message) => {
    expect(yamlProblems(text).join('\n')).toMatch(message);
});
