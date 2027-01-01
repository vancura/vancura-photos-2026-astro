import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { COMMIT, commit, makePrRepo, PR_CREATE, reviewBoth, SOURCE, write } from './review-gate-fixtures.mjs';

describe('review-gate unresolved directories', () => {
    for (const [kind, gated, inDir] of [
        ['commit', COMMIT, (dir) => `git -C ${dir} commit -m change`],
        ['pull request', PR_CREATE, null],
    ]) {
        test(`blocks a ${kind} from a directory the gate cannot resolve, even when all content was reviewed`, () => {
            const repo = makePrRepo();
            reviewBoth(repo);

            // Controls: the same reviewed content passes from a directory that resolves.
            assert.equal(commit(repo, gated).status, 0);
            assert.equal(commit(repo, `cd src && ${gated}`).status, 0);

            for (const dir of ['sr*', '"$TARGET"', 'missing', SOURCE, '"$(pwd)"']) {
                for (const command of [`cd ${dir} && ${gated}`, ...(inDir ? [inDir(dir)] : [])]) {
                    const result = commit(repo, command);

                    assert.equal(result.status, 2, command);
                    assert.match(result.stderr, /directory/u, command);
                    assert.doesNotMatch(result.stderr, /internal error/u, command);
                }
            }
        });
    }

    test('a substitution outside the directory does not block a reviewed commit', () => {
        const repo = makePrRepo();
        write(repo, SOURCE, 'three\n');
        reviewBoth(repo);

        assert.equal(commit(repo, 'git commit -am "$(printf change)"').status, 0);
        assert.equal(commit(repo, `(cd "$(pwd)") && ${COMMIT}`).status, 0);
    });

    test('an unresolved directory cannot hide behind a resolved commit in the same command', () => {
        const repo = makePrRepo();
        reviewBoth(repo);

        assert.equal(commit(repo, `cd "$(pwd)" && ${COMMIT}; cd src; ${COMMIT}`).status, 2);
        assert.equal(commit(repo, `git -C "$(pwd)" commit -m a && ${COMMIT}`).status, 2);
    });
});
