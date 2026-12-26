import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
    COMMIT,
    commit,
    GENERATED,
    git,
    makePrRepo,
    makeRepo,
    PR_CREATE,
    review,
    reviewBoth,
    SOURCE,
    write,
} from './review-gate-fixtures.mjs';

describe('review-gate pull request gate', () => {
    test('blocks gh pr create when the committed branch content was not reviewed', () => {
        const repo = makePrRepo();

        const result = commit(repo, PR_CREATE);

        assert.equal(result.status, 2);
        assert.match(result.stderr, /this pull request contains changes/u);
        assert.match(result.stderr, /\/review did not see: src\/a\.ts/u);
        assert.match(result.stderr, /\/ponytail:ponytail-review did not see: src\/a\.ts/u);
        assert.match(result.stderr, /Run \/review and \/ponytail:ponytail-review/u);
    });

    test('passes when both reviews saw the committed branch content', () => {
        const repo = makePrRepo();

        reviewBoth(repo);

        assert.equal(commit(repo, PR_CREATE).status, 0);
    });

    test('blocks again after an uncommitted tracked edit made after the reviews', () => {
        const repo = makePrRepo();

        reviewBoth(repo);
        write(repo, SOURCE, 'three\n');

        assert.equal(commit(repo, PR_CREATE).status, 2);
    });

    test('blocks when only one review ran', () => {
        const repo = makePrRepo();

        review(repo, 'review');

        const result = commit(repo, PR_CREATE);

        assert.equal(result.status, 2);
        assert.match(result.stderr, /ponytail-review did not see/u);
        assert.doesNotMatch(result.stderr, /\n {2}\/review did not see/u);
    });

    test('passes a PR whose changes are all generated paths', () => {
        const repo = makePrRepo(GENERATED, 'generated\n');

        assert.equal(commit(repo, PR_CREATE).status, 0);
    });

    test('finds gh pr create in a chain, a subshell and behind wrappers', () => {
        const repo = makePrRepo();

        for (const command of [
            `git push -u origin HEAD && ${PR_CREATE}`,
            `(${PR_CREATE})`,
            `echo $(${PR_CREATE})`,
            `GH_DEBUG=1 ${PR_CREATE}`,
            `rtk ${PR_CREATE}`,
            'gh pr -R owner/name create --fill',
            'gh pr --repo owner/name create --fill',
            'gh --repo owner/name pr create --fill',
            'gh -R owner/name pr new --fill',
            'gh pr new --title t',
        ]) {
            assert.equal(commit(repo, command).status, 2, command);
        }
    });

    test('ignores other gh commands and quoted mentions of gh pr create', () => {
        const repo = makePrRepo();

        for (const command of [
            'gh pr view 1',
            'gh pr list',
            'gh pr edit 1 --body x',
            `echo "${PR_CREATE}"`,
            `grep -n 'gh pr create' notes.md`,
            `git log --grep "${PR_CREATE}"`,
            'gh issue create --title t',
        ]) {
            const result = commit(repo, command);

            assert.equal(result.status, 0, command);
            assert.equal(result.stderr, '', command);
        }
    });

    test('checks the checkout a cd prefix names, and a review elsewhere does not count', () => {
        const repo = makePrRepo();
        const other = makeRepo();

        reviewBoth(other);

        const result = commit(other, `cd "${repo}" && ${PR_CREATE}`);

        assert.equal(result.status, 2);
        assert.match(result.stderr, /This pull request targets/u);
    });

    test('names both a commit and a pull request in one command', () => {
        const repo = makePrRepo();

        write(repo, SOURCE, 'four\n');
        git(repo, 'add', '-A');

        const result = commit(repo, `${COMMIT} && ${PR_CREATE}`);

        assert.equal(result.status, 2);
        assert.match(result.stderr, /this commit and pull request contains changes/u);
    });

    test('blocks committed branch content that the index and working tree no longer hold', () => {
        const repo = makePrRepo();

        git(repo, 'restore', '--source=origin/main', '--staged', '--worktree', SOURCE);
        reviewBoth(repo);

        const result = commit(repo, PR_CREATE);

        assert.equal(result.status, 2);
        assert.match(result.stderr, /src\/a\.ts/u);
    });

    test('blocks when a reviewed working-tree correction sits over unreviewed committed content', () => {
        const repo = makePrRepo();

        write(repo, SOURCE, 'corrected\n');
        reviewBoth(repo);

        assert.equal(commit(repo, PR_CREATE).status, 2);
    });

    test('measures from the base named by --base, not always main', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');

        assert.equal(commit(repo, PR_CREATE).status, 0);

        for (const flags of ['--base release', '--base=release', '-B release']) {
            assert.equal(commit(repo, `${PR_CREATE} ${flags}`).status, 2, flags);
        }
    });

    test('refuses a --head override it cannot check', () => {
        const repo = makePrRepo();

        reviewBoth(repo);

        for (const flags of ['--head feature', '--head=feature', '-H feature']) {
            const result = commit(repo, `${PR_CREATE} ${flags}`);

            assert.equal(result.status, 2, flags);
            assert.match(result.stderr, /only the checked-out branch/u);
        }
    });

    test('reads --base the way gh does: operands, last one wins, -B=x', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');

        // From main's own tip nothing differs (passes); against release the branch work differs (blocks).
        assert.equal(commit(repo, `${PR_CREATE} --title --base=release`).status, 0);
        assert.equal(commit(repo, `${PR_CREATE} --base nope --base release`).status, 2);
        assert.equal(commit(repo, `${PR_CREATE} --base release --base main`).status, 0);

        for (const flags of ['-B=release', ['-B', 'release'].join(''), '--base=release']) {
            assert.equal(commit(repo, `${PR_CREATE} ${flags}`).status, 2, flags);
        }
    });

    test('a branch switch in the same command cannot be checked, so it is refused', () => {
        const repo = makePrRepo();

        reviewBoth(repo);

        for (const command of ['git switch feature', 'git checkout feature', 'git -C . switch -c x']) {
            const result = commit(repo, `${command} && ${PR_CREATE}`);

            assert.equal(result.status, 2, command);
            assert.match(result.stderr, /separate call/u);
        }

        // Other git commands leave the normal checks in place.
        assert.equal(commit(repo, `git log --grep switch && ${PR_CREATE}`).status, 0);
    });

    test('keeps a commit block when a pull request entry in the same command cannot be resolved', () => {
        const repo = makePrRepo();

        write(repo, SOURCE, 'five\n');
        git(repo, 'add', '-A');

        for (const command of [`${COMMIT} && ${PR_CREATE} --base nope`, `${PR_CREATE} --base nope && ${COMMIT}`]) {
            const result = commit(repo, command);

            assert.equal(result.status, 2, command);
            assert.match(result.stderr, /this commit contains changes/u);
        }
    });

    test('without --base, uses the branch gh-merge-base, then the remote default branch', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');
        git(repo, 'update-ref', 'refs/remotes/origin/trunk', 'HEAD~1');

        // origin/main equals HEAD, so a main base has nothing to review.
        assert.equal(commit(repo, PR_CREATE).status, 0);

        git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
        assert.equal(commit(repo, PR_CREATE).status, 2);

        git(repo, 'config', `branch.${git(repo, 'branch', '--show-current').trim()}.gh-merge-base`, 'main');
        assert.equal(commit(repo, PR_CREATE).status, 0);
    });

    test('reads short clusters and treats an empty base as omitted', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');

        for (const flags of ['-dB release', '-dB=release', '-d -B release', ['-fdB', 'release'].join('')]) {
            assert.equal(commit(repo, `${PR_CREATE} ${flags}`).status, 2, flags);
        }

        // An empty --base falls back to the default base (main here, equal to HEAD), and a later empty one resets.
        for (const flags of ['--base=', '-B=', '--base release --base=']) {
            assert.equal(commit(repo, `${PR_CREATE} ${flags}`).status, 0, flags);
        }
    });

    test('refuses when the PR base cannot be determined, instead of guessing main', () => {
        const repo = makePrRepo();

        git(repo, 'symbolic-ref', '--delete', 'refs/remotes/origin/HEAD');
        reviewBoth(repo);

        const result = commit(repo, PR_CREATE);

        assert.equal(result.status, 2);
        assert.match(result.stderr, /base cannot be determined/u);
        assert.equal(commit(repo, `${PR_CREATE} --base main`).status, 0);
    });

    test('stops short-flag scanning at a boolean assignment', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');
        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

        // -d=t is draft mode; its "t" must not read as -t (title) and swallow -B.
        assert.equal(commit(repo, `${PR_CREATE} -d=t -B release`).status, 2);
    });

    test('refuses a --repo override it cannot check', () => {
        const repo = makePrRepo();

        reviewBoth(repo);

        for (const command of ['gh pr -R owner/upstream create --base main', 'gh --repo=owner/upstream pr create']) {
            const result = commit(repo, command);

            assert.equal(result.status, 2, command);
            assert.match(result.stderr, /only this checkout's own PRs/u);
        }
    });

    test('a switch from a subdirectory, or before a cd, is still refused', () => {
        const repo = makePrRepo();

        write(repo, 'scripts/x.txt', 'x\n');
        reviewBoth(repo);

        for (const command of [
            `git -C scripts switch feature && ${PR_CREATE}`,
            `git switch feature && cd scripts && ${PR_CREATE}`,
        ]) {
            assert.equal(commit(repo, command).status, 2, command);
        }
    });

    test('one pull request command cannot hide another in the same command line', () => {
        const repo = makePrRepo();

        reviewBoth(repo);

        for (const command of [
            `gh pr -R owner/upstream create --base main && ${PR_CREATE} --base main`,
            `${PR_CREATE} --base main && gh pr create --head feature`,
        ]) {
            assert.equal(commit(repo, command).status, 2, command);
        }
    });

    test('keeps the outer command across a command substitution in its arguments', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');

        // The arguments after the substitution (--base release) must still reach the PR's target.
        for (const command of [
            `${PR_CREATE} --title "$(printf t)" --base release`,
            `gh pr create --title $(printf t) --base=release --body "$(date)"`,
            `gh pr create --title "$(echo "$(printf t)")" -B release`,
        ]) {
            assert.equal(commit(repo, command).status, 2, command);
        }

        assert.equal(commit(repo, `${PR_CREATE} --title "$(printf t)"`).status, 0);
    });

    test('fails open when origin/main does not exist', () => {
        const repo = makeRepo();

        write(repo, SOURCE, 'two\n');
        git(repo, 'add', '-A');

        const result = commit(repo, `${PR_CREATE} --base main`);

        assert.equal(result.status, 0);
        assert.match(result.stderr, /review-gate: internal error, allowing/u);
    });
});
