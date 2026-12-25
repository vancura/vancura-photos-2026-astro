import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseAllDocuments } from 'yaml';

/** What Prettier lets through in a YAML text: duplicate keys, undefined aliases and unknown tags. Empty when clean. */
export function yamlProblems(text: string): string[] {
    return [...parseAllDocuments(text)].flatMap((doc) => {
        const found = [...doc.errors, ...doc.warnings].map((e) => e.message);

        if (found.length === 0) {
            try {
                doc.toJS(); // an undefined alias only shows up here
            } catch (e) {
                found.push(e instanceof Error ? e.message : String(e));
            }
        }

        return found;
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    // Files from lint-staged or the Claude hook, otherwise every YAML file git does not ignore.
    const args = process.argv.slice(2);
    const files = args.length
        ? args
        : execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '*.yml', '*.yaml'], {
              encoding: 'utf8',
          })
              .split('\0')
              .filter((file) => existsSync(file)); // git still lists a file deleted but not staged

    for (const file of files) {
        // Fixtures are broken on purpose; the lockfile is pnpm's.
        if (/(^|\/)(tests\/fixtures\/|pnpm-lock\.yaml$)/.test(file)) {
            continue;
        }

        for (const problem of yamlProblems(readFileSync(file, 'utf8'))) {
            console.error(`${file}: ${problem}`);
            process.exitCode = 1;
        }
    }
}
