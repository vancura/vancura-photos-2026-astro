// Shared by the review-gate test files, which are separate so that node runs them at the same time.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';

import { gitEnv } from './git-env.mjs';

const SCRIPT = fileURLToPath(new URL('./review-gate.mjs', import.meta.url));
export const SOURCE = 'src/a.ts';
export const GENERATED = 'manifest.json';
export const COMMIT = 'git commit -m change';

export const fixtures = [];

after(() => {
    for (const dir of fixtures) {
        rmSync(dir, { recursive: true, force: true });
    }
});

export const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: gitEnv(), encoding: 'utf8', stdio: 'pipe' });

/** @param {string} repo @param {string} path @param {string} content */
export function write(repo, path, content) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
}

/** A fresh repo with one committed source file. Signing is off in this throwaway repo only. */
export function makeRepo() {
    const repo = mkdtempSync(join(tmpdir(), 'review-gate-'));

    fixtures.push(repo);

    git(repo, 'init', '--quiet');
    git(repo, 'config', 'user.email', 'test@example.com');
    git(repo, 'config', 'user.name', 'Test');
    git(repo, 'config', 'commit.gpgsign', 'false');
    write(repo, SOURCE, 'one\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '--quiet', '-m', 'initial');

    return repo;
}

export const hook = (payload, env = gitEnv()) =>
    spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(payload), encoding: 'utf8', env });

export const review = (cwd, skill) =>
    hook({ hook_event_name: 'PostToolUse', tool_name: 'Skill', tool_input: { skill }, cwd });

export const reviewBoth = (cwd) => {
    review(cwd, 'review');
    review(cwd, 'ponytail:ponytail-review');
};

export const commit = (cwd, command = COMMIT, env = undefined) =>
    hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd }, env);

export const PR_CREATE = 'gh pr create --title t --body b';

/** A repo with origin/main at the initial commit and one committed, unreviewed source change on the branch. */
export function makePrRepo(path = SOURCE, content = 'two\n') {
    const repo = makeRepo();

    git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    write(repo, path, content);
    git(repo, 'add', '-A');
    git(repo, 'commit', '--quiet', '-m', 'branch work');

    return repo;
}
