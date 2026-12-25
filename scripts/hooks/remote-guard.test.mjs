import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../.claude/hooks/remote-guard.sh', import.meta.url));

/** The guard's verdict for one Bash command: 'ask' (permission prompt) or 'allow'. */
function verdict(command) {
    const result = spawnSync('bash', [SCRIPT], {
        input: JSON.stringify({ tool_input: { command } }),
        encoding: 'utf8',
    });

    assert.equal(result.status, 0, result.stderr);

    return result.stdout.includes('"permissionDecision":"ask"') ? 'ask' : 'allow';
}

const cases = (expected, commands) => {
    for (const command of commands) {
        test(`${expected}: ${command}`, () => assert.equal(verdict(command), expected));
    }
};

describe('remote-guard: git commands that throw work away ask', () => {
    cases('ask', [
        'git reset --hard HEAD~1',
        'git -C /tmp/x reset --hard',
        'git clean -fdx',
        'git --no-pager clean -n',
        'git checkout -- src/a.ts',
        'git checkout main -- src/a.ts',
        'git checkout .',
        'git checkout -f main',
        'git switch -f main',
        'git switch --discard-changes main',
        'git restore src/a.ts',
        'git restore --staged --worktree a.ts',
        'git stash drop',
        'git stash clear',
        'git branch -D old',
        'git branch -f main HEAD~1',
        'git branch -df old',
        'git push --force origin main',
        'git push -f',
        'git push -uf origin main',
        'git push -d origin old',
        'git push --force-with-lease',
        'git push origin +main',
        'git push origin :old',
        'git push --delete origin old',
        'git status && git reset --hard',
        'rtk git clean -fd',
    ]);
});

describe('remote-guard: everyday git commands pass', () => {
    cases('allow', [
        'git reset HEAD src/a.ts',
        'git checkout -b feat',
        'git checkout --track origin/feat',
        'git switch main',
        'git switch -c feat',
        'git branch --list',
        'git restore --staged a.ts',
        'git stash',
        'git branch -d merged',
        'git push origin main',
        'git push -u origin feat',
        'rtk git push -q origin main && rtk git log --oneline origin/main -1',
        'git log --grep reset',
        'git diff --stat',
    ]);
});

describe('remote-guard: the existing remote rules still hold', () => {
    cases('ask', ['pnpm run deploy', 'pnpm run process', 'wrangler deploy', 'cat .env']);
    cases('allow', ['pnpm run process --no-upload', 'wrangler deploy --dry-run', 'cat .env.example']);
});

describe('remote-guard: audit holes (VV-586)', () => {
    cases('ask', [
        'pnpm -s run deploy',
        'pnpm --silent deploy',
        'pnpm run --silent deploy',
        'pnpm -C . run deploy',
        'pnpm run -s process',
        'npx wrangler --config wrangler.jsonc deploy',
        'wrangler -c wrangler.jsonc deploy',
        'wrangler --env production r2 object delete x',
        'bash -c "git reset --hard"',
        "sh -c 'git clean -fdx'",
        'echo `git clean -fdx`',
        'git rm -f src/a.ts',
        'git rm -rf photos',
        'git worktree remove --force ../wt',
        'git reset --merge',
        'git branch -M main',
        'grep -rn R2_ .',
        'grep -R R2_ *',
        'cat .[e]nv',
        'cat .??v',
    ]);
    cases('allow', [
        'pnpm run -s process --no-upload',
        'pnpm -C . run deploy:check',
        'npx wrangler --config wrangler.jsonc deploy --dry-run',
        'wrangler -c wrangler.jsonc deployments list',
        'cd "$(git rev-parse --show-toplevel)" && git status',
        'cd "$(git rev-parse --show-toplevel)" && pnpm run format',
        'git rm --cached src/a.ts',
        'git worktree list',
        'git branch -m old new',
        'rg -n R2_ .',
        'rg "a.?b" src',
    ]);
});

describe('remote-guard: .env globs and recursive greps (VV-586 follow-up)', () => {
    cases('ask', [
        'cat .*v',
        'cat .{e,x}nv',
        'cat ".[e]nv"',
        "cat './.??v'",
        'grep -r R2_',
        'grep -rn R2_ "$PWD"',
        'grep -r R2_ /Users/x/repo',
        'grep -rn R2_ src',
        'rg -uu R2_',
        'rg --no-ignore R2_ .',
    ]);
    cases('allow', ["jq '.[] | .name' a.json", "jq -r '.[0].id' a.json", 'rg -n R2_ src', 'grep -n R2_ README.md']);
});

describe('remote-guard: grep -d recurse and bracket globs (VV-586 second follow-up)', () => {
    cases('ask', [
        'grep -d recurse R2_ .',
        'grep -d recurse R2_ src',
        'grep -nd recurse R2_',
        'grep -nd recurse -i R2_',
        'grep --directories=recurse R2_',
        'grep --directories recurse R2_',
        'cat .[]e]nv',
        "jq '.[0]' .[e]nv",
    ]);
    cases('allow', ['jq .[] x.json', "jq '.[0]' x.json", "jq '.[].name, .[12]' a.json", 'grep -d skip R2_ src']);
});

describe('remote-guard: chained jq filters (VV-595)', () => {
    cases('allow', ["jq '.[].[0]' x.json", "jq '.[].[].[]' x.json"]);
});
