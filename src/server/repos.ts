import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Repo } from '../shared/domain';

/** A cached branch older than this is read again. */
export const BRANCH_TTL_MS = 5_000;
/** A folder that was not a repository is not looked at again for this long. */
export const MISS_TTL_MS = 30_000;

export interface ReposOptions { now?: () => number }

export interface Repos {
  /** The repository a folder is in, walking up to the nearest `.git`. Undefined outside git. */
  of(folder: string): Promise<Repo | undefined>;
  /**
   * The cached answer, at once. A miss, or a branch past its age, starts one
   * lookup for that folder and tells `onResolved` listeners if it changed what
   * `peek` will answer.
   */
  peek(folder: string): Repo | undefined;
  onResolved(cb: () => void): () => void;
}

interface Entry { repo?: Repo; gitDir?: string; at: number }

const read = (file: string): Promise<string | undefined> => fs.readFile(file, 'utf8').catch(() => undefined);

interface Found { root: string; gitDir: string; commonDir: string; worktree: boolean }

/** Walks up from `folder` to the first `.git`, a directory (a clone) or a file (a worktree or submodule). */
async function locate(folder: string): Promise<Found | undefined> {
  const start = path.resolve(folder);
  if (!(await fs.stat(start).catch(() => undefined))?.isDirectory()) return undefined;
  let dir = start;
  for (;;) {
    const dotGit = path.join(dir, '.git');
    const stat = await fs.stat(dotGit).catch(() => undefined);
    if (stat?.isDirectory()) return { root: dir, gitDir: dotGit, commonDir: dotGit, worktree: false };
    if (stat?.isFile()) {
      const pointer = /^gitdir:\s*(.+)$/m.exec((await read(dotGit)) ?? '');
      if (pointer) {
        const gitDir = path.resolve(dir, pointer[1].trim());
        const common = (await read(path.join(gitDir, 'commondir')))?.trim();
        return common
          ? { root: dir, gitDir, commonDir: path.resolve(gitDir, common), worktree: true }
          : { root: dir, gitDir, commonDir: gitDir, worktree: false };
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

async function branchOf(gitDir: string): Promise<string | undefined> {
  const head = (await read(path.join(gitDir, 'HEAD')))?.trim();
  const ref = head && /^ref:\s*refs\/heads\/(.+)$/.exec(head);
  return ref ? ref[1] : undefined;
}

function remoteUrl(config: string): string | undefined {
  const urls = new Map<string, string>();
  let current: string | undefined;
  for (const line of config.split('\n')) {
    const section = /^\s*\[remote "([^"]+)"\]\s*$/.exec(line);
    if (section) { current = section[1]; continue; }
    if (/^\s*\[/.test(line)) { current = undefined; continue; }
    const url = /^\s*url\s*=\s*(.+?)\s*$/.exec(line);
    if (current && url && !urls.has(current)) urls.set(current, url[1]);
  }
  return urls.get('origin') ?? [...urls.values()][0];
}

/**
 * The repository name a remote URL ends in. The user and password are removed
 * FIRST, so nothing past this function can hold a credential, and a URL with no
 * path (host only) names nothing.
 */
export function nameOfRemote(url: string): string | undefined {
  const bare = url
    .replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, '$1')
    .replace(/^[^@/:]+@/, '')
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const parts = bare.split(/[/:]/).filter(Boolean);
  if (parts.length < 2) return undefined;
  return parts[parts.length - 1].replace(/\.git$/, '') || undefined;
}

async function lookup(folder: string): Promise<{ repo: Repo; gitDir: string } | undefined> {
  const found = await locate(folder);
  if (!found) return undefined;
  const key = await fs.realpath(found.commonDir).catch(() => found.commonDir);
  const remote = remoteUrl((await read(path.join(found.commonDir, 'config'))) ?? '');
  const folderName =
    path.basename(found.commonDir) === '.git'
      ? path.basename(path.dirname(found.commonDir))
      : path.basename(found.commonDir).replace(/\.git$/, '');
  const branch = await branchOf(found.gitDir);
  const repo: Repo = {
    key,
    name: (remote && nameOfRemote(remote)) || folderName,
    root: found.root,
    ...(branch ? { branch } : {}),
    worktree: found.worktree,
  };
  return { repo, gitDir: found.gitDir };
}

const same = (a: Repo | undefined, b: Repo | undefined) => JSON.stringify(a) === JSON.stringify(b);

export function createRepos(options: ReposOptions = {}): Repos {
  const now = options.now ?? Date.now;
  const cache = new Map<string, Entry>();
  const lookups = new Map<string, Promise<Repo | undefined>>();
  const kicked = new Set<string>();
  const listeners = new Set<() => void>();

  const fresh = (entry: Entry) => now() - entry.at <= (entry.repo ? BRANCH_TTL_MS : MISS_TTL_MS);

  const resolve = async (folder: string): Promise<Repo | undefined> => {
    const held = cache.get(folder);
    if (held?.repo && held.gitDir) {
      // The root, name and worktree flag do not move; only the branch does.
      const branch = await branchOf(held.gitDir);
      const { branch: _old, ...rest } = held.repo;
      const repo: Repo = { ...rest, ...(branch ? { branch } : {}) };
      cache.set(folder, { repo, gitDir: held.gitDir, at: now() });
      return repo;
    }
    const found = await lookup(folder);
    cache.set(folder, { repo: found?.repo, gitDir: found?.gitDir, at: now() });
    return found?.repo;
  };

  const of = (folder: string): Promise<Repo | undefined> => {
    const held = cache.get(folder);
    if (held && fresh(held)) return Promise.resolve(held.repo);
    const running = lookups.get(folder);
    if (running) return running;
    const next = resolve(folder).finally(() => lookups.delete(folder));
    lookups.set(folder, next);
    return next;
  };

  return {
    of,
    peek(folder) {
      const held = cache.get(folder);
      if (!held || !fresh(held)) {
        if (!kicked.has(folder)) {
          kicked.add(folder);
          const before = held?.repo;
          void of(folder)
            .then((after) => {
              if (!same(before, after)) for (const cb of listeners) cb();
            })
            .catch(() => undefined)
            .finally(() => kicked.delete(folder));
        }
      }
      return held?.repo;
    },
    onResolved(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
