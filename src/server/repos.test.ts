import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRepos, nameOfRemote } from './repos';

let dir: string;
let clock: number;
const now = () => clock;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repos-'));
  clock = 1_000_000;
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

const write = async (file: string, text: string) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
};

/** A plain clone: `<name>/.git` with a HEAD and, when given, an origin remote. */
async function clone(name: string, opts: { remote?: string; head?: string } = {}): Promise<string> {
  const root = path.join(dir, name);
  await write(path.join(root, '.git', 'HEAD'), opts.head ?? 'ref: refs/heads/main\n');
  await write(
    path.join(root, '.git', 'config'),
    opts.remote ? `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${opts.remote}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n` : '[core]\n\tbare = false\n',
  );
  return root;
}

/** A linked worktree of `main`, laid out the way `git worktree add` leaves it. */
async function worktree(main: string, name: string, branch: string): Promise<string> {
  const root = path.join(dir, name);
  const gitDir = path.join(main, '.git', 'worktrees', name);
  await write(path.join(gitDir, 'HEAD'), `ref: refs/heads/${branch}\n`);
  await write(path.join(gitDir, 'commondir'), '../..\n');
  await write(path.join(root, '.git'), `gitdir: ${gitDir}\n`);
  return root;
}

describe('repos', () => {
  it('resolves a plain clone by its remote, and any folder below it to the same repository', async () => {
    const root = await clone('checkout', { remote: 'https://github.com/acme/widgets.git' });
    await fs.mkdir(path.join(root, 'src', 'deep'), { recursive: true });
    const repos = createRepos({ now });
    const top = await repos.of(root);
    expect(top).toMatchObject({ name: 'widgets', branch: 'main', worktree: false });
    expect(top?.root).toBe(root);
    expect(await repos.of(path.join(root, 'src', 'deep'))).toEqual(top);
  });

  it('puts a linked worktree under its main repository, marked as a worktree', async () => {
    const main = await clone('main', { remote: 'git@github.com:acme/widgets.git' });
    const linked = await worktree(main, 'feature-tree', 'feature/x');
    const repos = createRepos({ now });
    const a = await repos.of(main);
    const b = await repos.of(linked);
    expect(b).toMatchObject({ name: 'widgets', branch: 'feature/x', worktree: true });
    expect(b?.root).toBe(linked);
    expect(b?.key).toBe(a?.key);
    expect(a?.worktree).toBe(false);
  });

  it('names a clone with no remote after its folder', async () => {
    const root = await clone('local-only');
    expect((await createRepos({ now }).of(root))?.name).toBe('local-only');
  });

  it('prefers origin, else the first remote', async () => {
    const root = await clone('two');
    await write(path.join(root, '.git', 'config'), '[remote "up"]\n\turl = https://h/x/upstream.git\n[remote "origin"]\n\turl = https://h/x/mine.git\n');
    expect((await createRepos({ now }).of(root))?.name).toBe('mine');
    await write(path.join(root, '.git', 'config'), '[remote "up"]\n\turl = https://h/x/upstream.git\n');
    expect((await createRepos({ now }).of(root))?.name).toBe('upstream');
  });

  it('answers nothing outside git and for a folder that is gone', async () => {
    await fs.mkdir(path.join(dir, 'plain'));
    const repos = createRepos({ now });
    expect(await repos.of(path.join(dir, 'plain'))).toBeUndefined();
    expect(await repos.of(path.join(dir, 'gone'))).toBeUndefined();
  });

  it('never lets a credential in a remote URL out', async () => {
    const secret = 'ghp_s3cretT0ken';
    for (const url of [
      `https://user:${secret}@github.com/acme/widgets.git`,
      `https://${secret}@github.com/acme/widgets.git`,
      `ssh://git:${secret}@github.com/acme/widgets.git`,
    ]) {
      const root = await clone(`c-${secret.length}-${url.length}`, { remote: url });
      const repo = await createRepos({ now }).of(root);
      expect(repo?.name).toBe('widgets');
      expect(JSON.stringify(repo)).not.toContain(secret);
    }
    const bare = await clone('host-only', { remote: `https://user:${secret}@github.com` });
    const repo = await createRepos({ now }).of(bare);
    expect(repo?.name).toBe('host-only');
    expect(JSON.stringify(repo)).not.toContain(secret);
  });

  it('has no branch on a detached HEAD', async () => {
    const root = await clone('detached', { head: '4b825dc642cb6eb9a060e54bf8d69288fbee4904\n' });
    expect((await createRepos({ now }).of(root))?.branch).toBeUndefined();
  });

  it('keeps two repositories apart', async () => {
    const a = await clone('a', { remote: 'https://h/o/a.git' });
    const b = await clone('b', { remote: 'https://h/o/b.git' });
    const repos = createRepos({ now });
    expect((await repos.of(a))?.key).not.toBe((await repos.of(b))?.key);
  });

  it('answers a repeat from the cache without touching the disk again', async () => {
    const root = await clone('cached', { remote: 'https://h/o/cached.git' });
    const repos = createRepos({ now });
    const first = await repos.of(root);
    await fs.rm(path.join(root, '.git'), { recursive: true });
    expect(await repos.of(root)).toEqual(first);
  });

  it('re-reads the branch once the cached one is older than five seconds, and only then', async () => {
    const root = await clone('moving');
    const repos = createRepos({ now });
    expect((await repos.of(root))?.branch).toBe('main');
    await write(path.join(root, '.git', 'HEAD'), 'ref: refs/heads/next\n');
    clock += 4_999;
    expect((await repos.of(root))?.branch).toBe('main');
    clock += 2;
    expect((await repos.of(root))?.branch).toBe('next');
  });

  it('looks again at a folder that was not a repository only after thirty seconds', async () => {
    const folder = path.join(dir, 'later');
    await fs.mkdir(folder);
    const repos = createRepos({ now });
    expect(await repos.of(folder)).toBeUndefined();
    await write(path.join(folder, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    clock += 29_999;
    expect(await repos.of(folder)).toBeUndefined();
    clock += 2;
    expect((await repos.of(folder))?.name).toBe('later');
  });

  it('peek answers at once from the cache; a miss starts one lookup and tells listeners when it lands', async () => {
    const root = await clone('peeked', { remote: 'https://h/o/peeked.git' });
    const repos = createRepos({ now });
    const landed = vi.fn();
    repos.onResolved(landed);
    expect(repos.peek(root)).toBeUndefined();
    expect(repos.peek(root)).toBeUndefined();
    await vi.waitFor(() => expect(landed).toHaveBeenCalledTimes(1));
    expect(repos.peek(root)?.name).toBe('peeked');
    expect(landed).toHaveBeenCalledTimes(1);
  });

  it('does not tell listeners about a folder that turned out not to be a repository', async () => {
    const folder = path.join(dir, 'nothing');
    await fs.mkdir(folder);
    const repos = createRepos({ now });
    const landed = vi.fn();
    repos.onResolved(landed);
    repos.peek(folder);
    await repos.of(folder);
    await new Promise((r) => setTimeout(r, 20));
    expect(landed).not.toHaveBeenCalled();
  });

  it('stops telling a listener that unsubscribed', async () => {
    const root = await clone('quiet');
    const repos = createRepos({ now });
    const landed = vi.fn();
    repos.onResolved(landed)();
    repos.peek(root);
    await new Promise((r) => setTimeout(r, 20));
    expect(landed).not.toHaveBeenCalled();
  });
});

describe('nameOfRemote', () => {
  it.each([
    ['https://user:tok@github.com/acme/widgets.git', 'widgets'],
    ['git@github.com:acme/widgets.git', 'widgets'],
    ['https://user:tok@github.com', undefined],
    ['https://tok@host', undefined],
  ])('names %s without its credential', (url, name) => {
    const result = nameOfRemote(url);
    expect(result).toBe(name);
    expect(JSON.stringify(result) ?? '').not.toContain('tok');
  });

  it('names a local path remote after its last segment', () => {
    expect(nameOfRemote('/srv/git/r.git')).toBe('r');
  });
});
