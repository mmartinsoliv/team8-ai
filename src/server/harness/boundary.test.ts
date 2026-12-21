import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

type Kind = 'dirs' | 'payload';

/** What ties code to Claude Code: where it keeps its files, and the fields its hooks carry. */
const PATTERNS: Record<Kind, RegExp> = {
  dirs: /\.claude\b|claudeHome|CLAUDE_CONFIG_DIR|claude-home/,
  payload: /hook_event_name|hookSpecificOutput|transcript_path|\bagent_id\b/,
};

/**
 * What stays Claude-only on purpose. A new line here is a reviewed decision:
 * code that reads Claude Code's files or payloads belongs in the adapter, and
 * an entry is for a tool that is Claude Code's by the PRD's own decision.
 */
export const ALLOWED: { prefix: string; kinds: Kind[]; reason: string }[] = [
  { prefix: 'src/server/measure/', kinds: ['dirs', 'payload'], reason: 'time measurement reads Claude Code transcripts; for other harnesses it is out of scope (PRD #2)' },
  { prefix: 'src/server/setup.ts', kinds: ['dirs', 'payload'], reason: "writes Claude Code's settings.json and names its hook events" },
  { prefix: 'src/server/build-info.ts', kinds: ['dirs'], reason: "reads the installed plugin's manifest under Claude Code's home" },
  { prefix: 'src/server/index.ts', kinds: ['dirs'], reason: 'the --claude-home option and its default, which the Claude adapter is built from' },
  { prefix: 'src/hooks/', kinds: ['dirs', 'payload'], reason: "the plugin's own hook scripts run inside Claude Code" },
];

/** The code of a file, with comments blanked and line numbers kept. */
export function codeOf(text: string): string[] {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .split('\n')
    .map((line) => line.replace(/(^|\s)\/\/.*$/, '$1'));
}

export function scan(text: string): { line: number; kind: Kind; text: string }[] {
  const hits: { line: number; kind: Kind; text: string }[] = [];
  codeOf(text).forEach((code, i) => {
    for (const kind of Object.keys(PATTERNS) as Kind[]) {
      if (PATTERNS[kind].test(code)) hits.push({ line: i + 1, kind, text: code.trim().slice(0, 90) });
    }
  });
  return hits;
}

function sources(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return rel === 'src/server/harness' || entry.name === 'test' ? [] : sources(rel);
    return /\.tsx?$/.test(entry.name) && !/\.(test|testkit)\./.test(entry.name) ? [rel] : [];
  });
}

const covered = (rel: string, kind: Kind) => ALLOWED.some((a) => rel.startsWith(a.prefix) && a.kinds.includes(kind));

describe('the adapter boundary', () => {
  const files = sources('src');

  it('keeps Claude Code\'s directories and payload fields inside src/server/harness', () => {
    const outside = files.flatMap((rel) =>
      scan(readFileSync(path.join(ROOT, rel), 'utf8'))
        .filter((hit) => !covered(rel, hit.kind))
        .map((hit) => `${rel}:${hit.line} [${hit.kind}] ${hit.text}`),
    );
    expect(outside).toEqual([]);
  });

  it('lists no exception that no longer applies', () => {
    const stale = ALLOWED.filter(
      (a) => !files.some((rel) => rel.startsWith(a.prefix) && scan(readFileSync(path.join(ROOT, rel), 'utf8')).some((h) => a.kinds.includes(h.kind))),
    ).map((a) => a.prefix);
    expect(stale).toEqual([]);
  });

  it('sees a directory and a payload field in code, and neither in a comment', () => {
    expect(scan("const x = path.join(home, '.claude', 'teams');")).toEqual([expect.objectContaining({ kind: 'dirs', line: 1 })]);
    expect(scan('const e = body.hook_event_name;')).toEqual([expect.objectContaining({ kind: 'payload', line: 1 })]);
    expect(scan('// ~/.claude/teams and agent_id\n/* hook_event_name\n   transcript_path */')).toEqual([]);
    expect(scan("const url = 'http://example.com/a';")).toEqual([]);
  });
});
