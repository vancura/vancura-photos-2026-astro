import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
    COMMIT,
    commit,
    fixtures,
    git,
    makePrRepo,
    PR_CREATE,
    reviewBoth,
    SOURCE,
    write,
} from './review-gate-fixtures.mjs';

describe('review-gate command substitutions', () => {
    test('refuses a base that comes from a command substitution', () => {
        const repo = makePrRepo();

        reviewBoth(repo);

        for (const flags of [
            '--base "$(printf release)"',
            '--base=$(printf release)',
            '-B "$(printf release)"',
            '--base "rel$(printf ease)"',
            '--base rel$(printf ease)',
            '--base "$(printf rel)ease"',
            '-B=re$(printf lease)',
        ]) {
            const result = commit(repo, `${PR_CREATE} ${flags}`);

            assert.equal(result.status, 2, flags);
            assert.match(result.stderr, /pass the base name literally/u, flags);
        }
    });

    test('a substitution that never closes still leaves its outer commit or PR judged', () => {
        const repo = makePrRepo();

        write(repo, SOURCE, 'six\n');
        git(repo, 'add', '-A');

        for (const command of [
            `git commit -m "$(cat <<'EOF'\nit's (not closed\nEOF`,
            'git commit -m "$(cat',
            `${PR_CREATE} --title "$(printf`,
        ]) {
            assert.equal(commit(repo, command).status, 2, command);
        }
    });

    test('reads a heredoc: a quoted body is inert, an unquoted body still runs $(, apostrophes are literal', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');
        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

        // A quoted body with an apostrophe closes cleanly, so --base release after it is read and checked.
        const quoted = `gh pr create --body "$(cat <<'EOF'\nIt's ready.\nEOF\n)" --base release`;
        const blocked = commit(repo, quoted);

        assert.equal(blocked.status, 2);
        assert.match(blocked.stderr, /did not see/u);

        reviewBoth(repo);

        assert.equal(commit(repo, quoted).status, 0);

        // Unquoted: the substitution runs, whatever the apostrophe before it.
        for (const body of ["It's # PR $(@@)", '# PR $(@@)', "x 'y $(@@)"]) {
            const command = `cat <<EOF\n${body.replace('@@', PR_CREATE)}\nEOF`;

            assert.equal(commit(makePrRepo(), command).status, 2, command);
        }

        // The same text in a quoted heredoc never runs, and the delimiter line ends the body.
        assert.equal(commit(makePrRepo(), `cat <<'EOF'\n$(${PR_CREATE})\nEOF`).status, 0);
        assert.equal(commit(makePrRepo(), `cat <<-EOF\n\t$(echo hi)\n\tEOF\n${PR_CREATE}`).status, 2);
    });

    test('ignores a shell comment, so its apostrophe does not swallow the PR command', () => {
        const repo = makePrRepo();

        for (const command of [
            `# Don't forget the description.\n${PR_CREATE}`,
            `echo hi # it's fine\n${PR_CREATE}`,
            `${COMMIT.replace('commit', 'status')} # don't\n${PR_CREATE}`,
        ]) {
            assert.equal(commit(repo, command).status, 2, command);
        }

        // A hash inside a word or a quoted string is not a comment.
        assert.equal(commit(repo, `echo a#b "# c"; ${PR_CREATE}`).status, 2);
        assert.equal(commit(repo, 'echo a#b "x # y" && echo done').status, 0);
    });

    test('refuses an unterminated PR command even from a directory that is not a repository', () => {
        const repo = makePrRepo();
        const elsewhere = mkdtempSync(join(tmpdir(), 'review-gate-cwd-'));

        fixtures.push(elsewhere);

        const result = commit(repo, `cd ${elsewhere} && gh pr create --title "$(cat`);

        assert.equal(result.status, 2);
        assert.match(result.stderr, /never closes/u);
    });

    test('ignores a substitution in an ordinary comment, which bash never runs', () => {
        const repo = makePrRepo();

        for (const command of [
            `echo ready # $(${PR_CREATE})`,
            `# note $(${PR_CREATE}) it's\necho done`,
            `echo x # it's $(${PR_CREATE})\necho y`,
        ]) {
            const result = commit(repo, command);

            assert.equal(result.status, 0, command);
            assert.equal(result.stderr, '', command);
        }

        // The command after the comment line is a real command and is still judged.
        assert.equal(commit(repo, `# it's\n${PR_CREATE}`).status, 2);
    });

    test('refuses gh pr create after a cd whose target comes from a substitution', () => {
        const repo = makePrRepo();

        reviewBoth(repo);

        for (const command of [`cd "$(mktemp -d)" && ${PR_CREATE}`, `cd x$(pwd) && ${PR_CREATE} --base main`]) {
            const result = commit(repo, command);

            assert.equal(result.status, 2, command);
            assert.match(result.stderr, /directory from a command substitution/u, command);
        }

        // A subshell restores the directory, and a reviewed branch passes.
        assert.equal(commit(repo, `(cd "$(mktemp -d)"); ${PR_CREATE}`).status, 0);
        assert.equal(commit(repo, `cd "$(git rev-parse --show-toplevel)" && ${COMMIT}`).status, 0);
    });

    test('fails closed when a substitution opened in a heredoc body never closes', () => {
        const repo = makePrRepo();

        reviewBoth(repo);

        // The unquoted body runs $(, which never closes; the apostrophe after it could hide the real command below.
        const result = commit(repo, `cat <<EOF\n$(it's\nEOF\n${PR_CREATE} --base main`);

        assert.equal(result.status, 2);
        assert.match(result.stderr, /unclosed \$\( inside a heredoc body/u);

        // A closed substitution, and a comment that merely looks like one, are not refused.
        assert.equal(commit(repo, "cat <<EOF\n$(date) it's\nEOF\necho y").status, 0);
        assert.equal(commit(repo, "echo x # $(it's\necho y").status, 0);
    });

    test('does not read an arithmetic shift as a heredoc', () => {
        const repo = makePrRepo();

        for (const command of [
            `echo $((1<<3))\n${PR_CREATE}\n3`,
            `(( x = 1<<3 ))\n${PR_CREATE}\n3`,
            `echo $(( (1<<3) + 1 ))\n${PR_CREATE}\n3`,
        ]) {
            assert.equal(commit(repo, command).status, 2, command);
        }

        // A real heredoc inside a substitution that sits in arithmetic text is still a heredoc.
        assert.equal(commit(repo, `echo $(( $(cat <<EOF\n1\nEOF\n) ))\n${PR_CREATE}`).status, 2);
    });

    test('an escaped $( in an unquoted heredoc body is literal; an even run of backslashes is not an escape', () => {
        const repo = makePrRepo();
        const body = (slashes) => `cat <<EOF\n${slashes}$(${PR_CREATE})\nEOF`;

        // Odd run: the last backslash escapes the $, so nothing runs. Even run: the $( runs.
        for (const slashes of ['\\', '\\\\\\']) {
            assert.equal(commit(repo, body(slashes)).status, 0, slashes);
        }

        for (const slashes of ['', '\\\\', '\\\\\\\\']) {
            assert.equal(commit(repo, body(slashes)).status, 2, slashes);
        }
    });

    test('reads here-strings, heredocs queued around substitutions, and joined delimiter lines like bash', () => {
        const repo = makePrRepo();

        for (const command of [
            // `<<<` takes one word; the lines after it are commands.
            `cat <<< ""\n${PR_CREATE}\n\necho done`,
            // The outer heredoc waits for its own newline; the substitution's newline must not consume it.
            `printf '%s\\n' <<'EOF' "$(\n${PR_CREATE}\n)"\nignored\nEOF`,
            // An unquoted body joins EO\\ + F into the delimiter, so the PR command after it runs.
            `cat <<EOF\nEO\\\nF\n${PR_CREATE}\n: <<'EOF'\nEOF`,
        ]) {
            assert.equal(commit(repo, command).status, 2, command);
        }

        // A quoted body keeps backslash-newline literal, so the same text is still just body.
        assert.equal(commit(repo, `cat <<'EOF'\nEO\\\nF\n${PR_CREATE}\nEOF`).status, 0);
        // And an ordinary heredoc after an ordinary command still passes.
        assert.equal(commit(repo, `cat <<'EOF'\nbody\nEOF\necho done`).status, 0);
    });

    test('a redirection operand is not a command argument', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');
        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

        // Without the operand the base is release, so the unreviewed change is seen; main alone would be empty.
        for (const redirect of [
            `<<< '--base=main'`,
            `< --base=main`,
            `> --base=main`,
            `>> --base=main`,
            `2> --base=main`,
        ]) {
            assert.equal(commit(repo, `${PR_CREATE} --base release --body-file - ${redirect}`).status, 2, redirect);
        }

        // Ordinary redirections leave the arguments alone, and a quoted > is a plain character.
        assert.equal(commit(repo, `${PR_CREATE} --base main 2>&1 | cat`).status, 0);
        assert.equal(commit(repo, `${PR_CREATE} --base main > /dev/null`).status, 0);
        assert.equal(commit(repo, `${PR_CREATE} --title '>' --base release`).status, 2);
    });

    test('only a plain digit run before > is a file descriptor, and scopes do not leak', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
        git(repo, 'update-ref', 'refs/remotes/origin/2', 'HEAD~1');

        // A quoted or escaped digit is the base `2`, not an fd; unquoted `2>` is an fd and leaves the base alone.
        assert.equal(commit(repo, `${PR_CREATE} --base "2">/dev/null --title t`).status, 2);
        assert.equal(commit(repo, `${PR_CREATE} --base \\2>/dev/null --title t`).status, 2);
        assert.equal(commit(repo, `${PR_CREATE} --base main 2>/dev/null`).status, 0);

        // A `>` in arithmetic only costs the word after it; the line below is still judged.
        assert.equal(commit(repo, `echo $((1>2))\n${PR_CREATE} --base 2`).status, 2);

        // A word built before a substitution does not decide whether digits after it are an fd.
        assert.equal(commit(repo, `echo "a"$(echo 2>/dev/null) && ${PR_CREATE} --base 2`).status, 2);

        // `$((` that is really a subshell: a redirection operand there is still not an argument.
        assert.equal(commit(repo, `$((${PR_CREATE} --base 2 > --base=main))`).status, 2);
    });

    test('a substitution as a redirection operand does not turn its output into the command name', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');
        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

        for (const command of [
            `<<< "$(printf body)" ${PR_CREATE} --base release --body-file -`,
            `< "$(printf f)" ${PR_CREATE} --base release`,
            `${PR_CREATE} --base release > "$(printf f)" --title t`,
        ]) {
            assert.equal(commit(repo, command).status, 2, command);
        }

        assert.equal(commit(repo, `<<< "$(printf body)" ${PR_CREATE} --base main`).status, 0);
    });

    test('a process substitution is a word of the command, not a redirection', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');
        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

        // <(true) is an argument; it must not swallow the --base that follows. Release shows the unreviewed change.
        for (const command of [
            `${PR_CREATE} --base main <(true) --base release`,
            `${PR_CREATE} --base main >(cat) --base release`,
            `${PR_CREATE} --base main < <(true) --base release`,
            `${PR_CREATE} --base release <(true) --base main --title t`,
        ]) {
            assert.equal(commit(repo, command).status, command.includes('release <(') ? 0 : 2, command);
        }

        // Inside quotes it is just text, and the commands inside a process substitution are judged.
        assert.equal(commit(repo, `${PR_CREATE} --base main --title "<(x)"`).status, 0);
        assert.equal(commit(repo, `cat <(${PR_CREATE} --base release)`).status, 2);
    });

    test('inside arithmetic, <( is a comparison and a paren, so << there is still a shift', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');
        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

        const command = `$(( 1<(1<<"E"\n+ $(${PR_CREATE} --base release) ) ))\nE`;

        assert.equal(commit(repo, command).status, 2);
        // Outside arithmetic the same text is a process substitution and a real heredoc, and is read as such.
        assert.equal(commit(repo, `cat <(cat <<'E'\n${PR_CREATE} --base release\nE\n)`).status, 0);
    });

    test('&> and &>> are redirections, not a command separator', () => {
        const repo = makePrRepo();

        git(repo, 'update-ref', 'refs/remotes/origin/release', 'HEAD~1');
        git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

        for (const operator of ['&>', '&>>']) {
            assert.equal(commit(repo, `${PR_CREATE} ${operator}/dev/null --base release`).status, 2, operator);
            assert.equal(commit(repo, `${PR_CREATE} ${operator} /dev/null --base release`).status, 2, operator);
        }

        // A real `&` still ends the command, and what follows it is judged on its own.
        assert.equal(commit(repo, `${PR_CREATE} --base main & echo done`).status, 0);
        assert.equal(commit(repo, `echo hi & ${PR_CREATE} --base release`).status, 2);
    });

    test('a directory taken from a substitution leaves the directory unchanged', () => {
        const repo = makePrRepo();

        write(repo, SOURCE, 'six\n');
        git(repo, 'add', '-A');

        for (const command of [
            `cd "$(git rev-parse --show-toplevel)" && ${COMMIT}`,
            `git -C "$(pwd)" commit -m change`,
        ]) {
            const result = commit(repo, command);

            assert.equal(result.status, 2, command);
            assert.doesNotMatch(result.stderr, /internal error/u, command);
        }
    });
});
