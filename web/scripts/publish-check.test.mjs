import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = new URL('../../scripts/publish-check.sh', import.meta.url).pathname;
const SHA = 'a'.repeat(40);
const gift = (position, credits) => ({ position: String(position), credits: String(credits), text: null, commitment: '0'.repeat(64), at: 1 });
const snapshot = (size, rows, takenAt) =>
  JSON.stringify({ version: 2, talliesKey: 'k', takenAt, tallies: JSON.stringify({ size: String(size), campaigns: Object.fromEntries(Object.entries(rows).map(([id, [through, ...donations]]) => [id, { fingerprint: 'f', through: String(through), donations }])) }) });

describe('publish-check.sh', () => {
  let work;
  beforeEach(() => {
    work = mkdtempSync(join(tmpdir(), 'publish-check-'));
    mkdirSync(join(work, 'bin'));
    mkdirSync(join(work, 'pages'));
    mkdirSync(join(work, 'site'));
    // Serves the gh-pages branch from `pages`, or fails as GitHub does when the file is missing or the API is down.
    writeFileSync(
      join(work, 'bin', 'gh'),
      `#!/usr/bin/env bash
[ -e "${work}/down" ] && { echo "gh: Server Error (HTTP 502)" >&2; exit 1; }
[ -e "${work}/signed-out" ] && { echo "gh: To get started with GitHub CLI, please run: gh auth login" >&2; exit 4; }
file=\${4#repos/*/contents/}
file=\${file%%\\?*}
[ -f "${work}/pages/$file" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }
cat "${work}/pages/$file"
`,
    );
    chmodSync(join(work, 'bin', 'gh'), 0o755);
    // The same branch as raw.githubusercontent.com serves it.
    writeFileSync(
      join(work, 'bin', 'curl'),
      `#!/usr/bin/env bash
[ -e "${work}/down" ] && { echo "curl: (22) The requested URL returned error: 502" >&2; exit 22; }
file=\${@: -1}
file=\${file##*/gh-pages/}
[ -f "${work}/pages/$file" ] || { echo "curl: (22) The requested URL returned error: 404" >&2; exit 22; }
cat "${work}/pages/$file"
`,
    );
    chmodSync(join(work, 'bin', 'curl'), 0o755);
  });
  afterEach(() => rmSync(work, { recursive: true, force: true }));

  const page = (name, text) => writeFileSync(join(work, 'pages', name), text);
  const ours = (text) => writeFileSync(join(work, 'site', 'snapshot.json'), text);
  let sha = SHA;
  let cwd;
  let fetched;
  let extra = {};
  let status = 0;
  const run = (...args) => {
    const output = join(work, 'output');
    rmSync(output, { force: true });
    const result = spawnSync('bash', [script, ...args], { cwd, env: { ...process.env, PATH: `${join(work, 'bin')}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/site', GITHUB_SHA: sha, GITHUB_OUTPUT: output, ...(fetched ? { PAGES_CHECKOUT: fetched } : {}), ...extra }, encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(status);
    let decision = null;
    try {
      decision = readFileSync(output, 'utf8').trim();
    } catch {
      // `--coverage` writes no decision.
    }
    return { decision, stdout: result.stdout.trim() };
  };
  const decide = () => run(join(work, 'site')).decision;

  it('publishes a first site, and any build of another commit', () => {
    expect(decide()).toBe('publish=true');
    page('version.json', JSON.stringify({ commit: 'b'.repeat(40) }));
    expect(decide()).toBe('publish=true');
  });

  it('refreshes only the published commit from a timed rebuild, which runs no tests', () => {
    extra = { GITHUB_EVENT_NAME: 'schedule' };
    try {
      expect(decide()).toBe('publish=false');
      page('version.json', JSON.stringify({ commit: 'b'.repeat(40) }));
      expect(decide()).toBe('publish=false');
      page('version.json', JSON.stringify({ commit: SHA }));
      page('snapshot.json', snapshot(2048, { a: [2048] }, 10));
      ours(snapshot(2048, { a: [2048] }, 20));
      expect(decide()).toBe('publish=true');
    } finally {
      extra = {};
    }
  });

  it('does not publish when the site cannot be read, and fails unless a timed rebuild will try again', () => {
    writeFileSync(join(work, 'down'), '');
    status = 1;
    try {
      expect(decide()).toBe('publish=false');
      status = 0;
      extra = { GITHUB_EVENT_NAME: 'schedule' };
      expect(decide()).toBe('publish=false');
    } finally {
      status = 0;
      extra = {};
    }
  });

  it('reads the site without gh when gh is not signed in', () => {
    writeFileSync(join(work, 'signed-out'), '');
    expect(decide()).toBe('publish=true');
    page('version.json', JSON.stringify({ commit: SHA }));
    expect(decide()).toBe('publish=false');
    page('snapshot.json', snapshot(2048, { a: [2048] }, 10));
    expect(run('--coverage').stdout).toBe('2048');
  });

  it('reads the site from the revision a checkout fetched, whatever gh and the web answer', () => {
    writeFileSync(join(work, 'down'), '');
    fetched = join(work, 'fetched');
    mkdirSync(fetched);
    const git = (args, input) => {
      const result = spawnSync('git', args, { cwd: fetched, input, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.org', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.org' } });
      expect(result.status, result.stderr).toBe(status);
      return result.stdout.trim();
    };
    try {
      git(['init', '-q']);
      expect(decide()).toBe('publish=true');
      const version = git(['hash-object', '-w', '--stdin'], JSON.stringify({ commit: SHA }));
      const totals = git(['hash-object', '-w', '--stdin'], snapshot(2048, { a: [2048] }, 10));
      const tree = git(['mktree'], `100644 blob ${version}\tversion.json\n100644 blob ${totals}\tsnapshot.json\n`);
      writeFileSync(join(fetched, '.git', 'FETCH_HEAD'), `${git(['commit-tree', tree, '-m', 'site'])}\t\tbranch 'gh-pages' of site\n`);
      expect(decide()).toBe('publish=false');
      expect(run('--coverage').stdout).toBe('2048');
      ours(snapshot(2048, { a: [2048] }, 20));
      expect(decide()).toBe('publish=true');
      const unknown = git(['hash-object', '-w', '--stdin'], JSON.stringify({ commit: 'c'.repeat(40) }));
      const other = git(['mktree'], `100644 blob ${unknown}\tversion.json\n`);
      writeFileSync(join(fetched, '.git', 'FETCH_HEAD'), `${git(['commit-tree', other, '-m', 'site'])}\t\tbranch 'gh-pages' of site\n`);
      expect(decide()).toBe('publish=false');
      extra = { PUBLISH_UNRELATED: '0' };
      expect(decide()).toBe('publish=false');
      extra = { PUBLISH_UNRELATED: '1' };
      expect(decide()).toBe('publish=true');
    } finally {
      fetched = undefined;
      extra = {};
    }
  });

  it('does not put an earlier commit over a later one that is published', () => {
    cwd = join(work, 'repo');
    mkdirSync(cwd);
    const git = (...args) => {
      const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.org', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.org' } });
      expect(result.status, result.stderr).toBe(status);
      return result.stdout.trim();
    };
    git('init', '-q');
    const tree = git('hash-object', '-t', 'tree', '-w', '/dev/null');
    const earlier = git('commit-tree', tree, '-m', 'earlier');
    const later = git('commit-tree', tree, '-p', earlier, '-m', 'later');
    const aside = git('commit-tree', tree, '-p', earlier, '-m', 'aside');
    try {
      page('version.json', JSON.stringify({ commit: later }));
      sha = earlier;
      expect(decide()).toBe('publish=false');
      page('version.json', JSON.stringify({ commit: earlier }));
      sha = later;
      expect(decide()).toBe('publish=true');
      // A checkout without the history, as a shallow clone is, reads it from the repository it is given.
      const history = cwd;
      cwd = undefined;
      fetched = join(work, 'none');
      mkdirSync(fetched);
      spawnSync('git', ['init', '-q'], { cwd: fetched });
      const site = (commit) => {
        const version = spawnSync('git', ['hash-object', '-w', '--stdin'], { cwd: fetched, input: JSON.stringify({ commit }), encoding: 'utf8' }).stdout.trim();
        const listing = spawnSync('git', ['mktree'], { cwd: fetched, input: `100644 blob ${version}\tversion.json\n`, encoding: 'utf8' }).stdout.trim();
        const made = spawnSync('git', ['commit-tree', listing, '-m', 'site'], { cwd: fetched, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.org', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.org' } }).stdout.trim();
        writeFileSync(join(fetched, '.git', 'FETCH_HEAD'), `${made}\t\tbranch 'gh-pages' of site\n`);
      };
      site(earlier);
      expect(decide()).toBe('publish=false');
      extra = { HISTORY_CHECKOUT: history };
      expect(decide()).toBe('publish=true');
      site(later);
      sha = earlier;
      expect(decide()).toBe('publish=false');
      site(aside);
      sha = later;
      expect(decide()).toBe('publish=false');
      extra = { HISTORY_CHECKOUT: history, PUBLISH_UNRELATED: '1' };
      expect(decide()).toBe('publish=true');
      // When the history it was given could not be read, the checkout's own still counts, both ways.
      const empty = join(work, 'empty');
      mkdirSync(empty);
      spawnSync('git', ['init', '-q', '--bare'], { cwd: empty });
      cwd = history;
      site(later);
      sha = earlier;
      extra = { HISTORY_CHECKOUT: empty, PUBLISH_UNRELATED: '1' };
      expect(decide()).toBe('publish=false');
      site(earlier);
      sha = later;
      extra = { HISTORY_CHECKOUT: empty };
      expect(decide()).toBe('publish=true');
      // A replacement ref in the checkout does not make a commit on another branch an ancestor.
      git('replace', '--graft', aside, later);
      site(later);
      sha = aside;
      expect(decide()).toBe('publish=false');
      extra = { HISTORY_CHECKOUT: empty, PUBLISH_UNRELATED: '1' };
      expect(decide()).toBe('publish=true');
    } finally {
      sha = SHA;
      cwd = undefined;
      fetched = undefined;
      extra = {};
    }
  });

  it('publishes another build of the same commit only with later totals complete over at least as much of the pool', () => {
    page('version.json', JSON.stringify({ commit: SHA }));
    expect(decide()).toBe('publish=false');
    ours(snapshot(2048, { a: [2048, gift(0, 5)] }, 20));
    expect(decide()).toBe('publish=true');
    page('snapshot.json', snapshot(2048, { a: [2048, gift(0, 5)] }, 10));
    expect(decide()).toBe('publish=true');
    page('snapshot.json', snapshot(2048, { a: [2048, gift(0, 5)] }, 30));
    expect(decide()).toBe('publish=false');
    page('snapshot.json', snapshot(4096, {}, 10));
    expect(decide()).toBe('publish=false');
  });

  it('keeps a snapshot complete over 2,048 notes over a later one whose size is 2,048 but whose totals stop at 2,047', () => {
    page('version.json', JSON.stringify({ commit: SHA }));
    page('snapshot.json', snapshot(2048, { a: [2048, gift(0, 5)], b: [2048, gift(2047, 7)] }, 10));
    ours(snapshot(2048, { a: [2047, gift(0, 5)] }, 20));
    const { decision, stdout } = run(join(work, 'site'));
    expect(decision).toBe('publish=false');
    expect(stdout).toContain('complete over 2048 notes');
    expect(stdout).toContain('complete over 2047 notes');
  });

  it('treats a published snapshot in the earlier format as having no totals', () => {
    page('version.json', JSON.stringify({ commit: SHA }));
    page('snapshot.json', JSON.stringify({ version: 2, talliesKey: 'k', takenAt: 10, tallies: JSON.stringify({ next: '8192', size: '9000', campaigns: { a: { fingerprint: 'f', donations: [] } } }) }));
    ours(snapshot(2048, { a: [2048] }, 5));
    expect(decide()).toBe('publish=true');
    expect(run('--coverage').stdout).toBe('');
  });

  it('prints how far the published totals are complete', () => {
    expect(run('--coverage').stdout).toBe('');
    page('snapshot.json', snapshot(2048, { a: [2048], b: [2047] }, 10));
    expect(run('--coverage').stdout).toBe('2047');
    page('snapshot.json', snapshot(9000, {}, 10));
    expect(run('--coverage').stdout).toBe('9000');
  });
});
