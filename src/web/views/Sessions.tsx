import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { BuildInfo, PastSession, Repo, SessionRow } from '../../shared/domain';
import { BuildChip } from '../chrome/Bar';
import { ConfigMenu } from '../chrome/ConfigMenu';
import { Logo } from '../chrome/Logo';
import { plannedNote, SessionBadge } from '../chrome/SessionBadge';
import { folderBase } from '../chrome/TeamSelect';
import { shortPath } from '../format';
import type { SettingsStore } from '../state/useSettings';
import { useSwitch, type SwitchOutcome } from '../state/useSwitch';
import { ago, foldersAcross, liveOrder, matches, matchesRepo, reposAcross, resumeCommand } from './sessions-list';

const PAGE = 50;
const COPIED_MS = 2000;

const CELL: CSSProperties = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const ROW: CSSProperties = {
  // The resume command, once shown, is laid over the row rather than in its last cell.
  position: 'relative',
  scrollMargin: '34px 0',
  display: 'grid',
  gridTemplateColumns: '12px minmax(0, 2.4fr) 124px minmax(0, 1fr) minmax(0, 1.2fr) 88px 96px',
  alignItems: 'baseline',
  columnGap: 12,
  padding: '7px 10px',
  borderRadius: 'var(--radius-sm)',
  cursor: 'pointer',
  fontSize: 11.5,
};
const QUIET: CSSProperties = { color: 'var(--color-neutral-600)', fontSize: 11 };
const CONTROL: CSSProperties = {
  font: 'inherit',
  height: 26,
  padding: '0 9px',
  fontSize: 11.5,
  color: 'var(--color-text)',
  background: 'var(--color-bg)',
  border: '1px solid var(--color-neutral-800)',
  borderRadius: 'var(--radius-sm)',
};
const LINK: CSSProperties = { color: 'var(--color-accent-400)', fontSize: 11, cursor: 'pointer' };

type Past = { kind: 'pending' } | { kind: 'failed' } | { kind: 'ready'; rows: PastSession[] };
type Mark = { id: string; text: 'switching…' | 'gone' | 'switch failed' };
const REFUSED: Record<Exclude<SwitchOutcome, 'ok'>, Mark['text']> = { gone: 'gone', failed: 'switch failed' };

const optionId = (id: string): string => `session-option-${id}`;

export interface SessionsProps {
  /** `state.sessions ?? []`: every live session, from the frame. */
  live: SessionRow[];
  /** The session this tab shows, live or ended. */
  here: string | null;
  now: number;
  appearance: SettingsStore;
  build?: BuildInfo;
  onLeave(): void;
}

/** Every session on the machine: the live ones off the frame, the ended ones fetched. */
export function Sessions({ live, here, now, appearance, build, onLeave }: SessionsProps) {
  const { switchTo } = useSwitch();
  const [past, setPast] = useState<Past>({ kind: 'pending' });
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('');
  const [repoKey, setRepoKey] = useState('');
  const [limit, setLimit] = useState(PAGE);
  // By id, not by position: the live rows reorder under it as sessions go busy.
  const [cursor, setCursor] = useState<string | null>(null);
  const [mark, setMark] = useState<Mark | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // Only the answer to the latest question counts: two sessions ending close
  // together must not let the older listing land last.
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    let next: Past;
    try {
      const res = await fetch('/api/sessions');
      next = res.ok
        ? { kind: 'ready', rows: ((await res.json()) as { sessions: PastSession[] }).sessions }
        : { kind: 'failed' };
    } catch {
      next = { kind: 'failed' };
    }
    if (mine === asked.current) setPast(next);
  }, []);

  // Keyed on WHO is live, not on the rows: a session going busy changes no listing.
  const liveIds = live.map((r) => r.id).sort().join(' ');
  useEffect(() => {
    void load();
  }, [load, liveIds]);
  useEffect(() => () => { asked.current += 1; }, []);

  const ended = useMemo(() => {
    const running = new Set(liveIds.split(' '));
    return past.kind === 'ready' ? past.rows.filter((r) => !running.has(r.id)) : [];
  }, [past, liveIds]);
  const folders = useMemo(() => foldersAcross(live, ended), [live, ended]);
  const repos = useMemo(() => reposAcross(live, ended), [live, ended]);
  // A folder or repository whose last session went away takes its filter with it.
  const scope = folders.includes(folder) ? folder : '';
  const repoScope = repos.some((r) => r.key === repoKey) ? repoKey : '';
  const wanted = (r: SessionRow | PastSession) =>
    (scope === '' || r.folder === scope) && matchesRepo(r, repoScope) && matches(r, query);
  // Two repositories can share a name; the path tells them apart.
  const repoName = (r: Repo) => (repos.filter((o) => o.name === r.name).length > 1 ? `${r.name} · ${shortPath(r.root)}` : r.name);
  const liveRows = live.filter(wanted).sort(liveOrder);
  const endedRows = ended.filter(wanted);
  const drawn = endedRows.slice(0, limit);
  const ids = [...liveRows, ...drawn].map((r) => r.id);
  const at = cursor === null ? 0 : Math.max(0, ids.indexOf(cursor));
  // A team re-keyed since it was opened is on screen under another id than the
  // one asked for; its live row is the one the server flags.
  const shown = here === null ? null : ((live.find((r) => r.id === here) ?? live.find((r) => r.current))?.id ?? here);
  // A pick that lands normally closes the page; one that lands with the list
  // still open (Back, meanwhile) is simply the session on screen.
  const landed = mark?.text === 'switching…' && mark.id === shown;
  const cursorRow = ids[at] === undefined ? undefined : optionId(ids[at]);

  // Only the unanswered POST holds off another pick: the mark stays until a
  // frame shows the session, and a frame that never came would lock the list.
  const posting = useRef(false);
  const open = useCallback(
    (id: string) => {
      if (posting.current) return;
      posting.current = true;
      setCursor(id);
      setMark({ id, text: 'switching…' });
      // On `ok` the page goes away once the frame shows the session.
      void switchTo(id).then((outcome) => {
        posting.current = false;
        if (outcome !== 'ok') setMark({ id, text: REFUSED[outcome] });
      });
    },
    [switchTo],
  );

  // The logo that led here is gone with its focus, and a screen reader follows
  // the cursor only from the element that names it.
  useEffect(() => list.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey) return;
      if (e.metaKey && e.key !== 'Enter') return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      // The folder select, a shown command and the config menu answer their own
      // keys; a button only the two that press it, since a click leaves it focused.
      if (configOpen || target?.closest('select, [data-own-keys]')) return;
      if ((e.key === 'Enter' || e.key === ' ') && target?.closest('button')) return;
      if (e.key === 'ArrowDown') setCursor(ids[Math.min(ids.length - 1, at + 1)] ?? null);
      else if (e.key === 'ArrowUp') setCursor(ids[Math.max(0, at - 1)] ?? null);
      else if (e.key === 'Enter') {
        const id = ids[at];
        if (id === undefined) return;
        if (e.metaKey) window.open(`/s/${encodeURIComponent(id)}`, '_blank');
        else open(id);
      } else if (e.key === 'Escape') {
        if (query) narrow(() => setQuery(''));
        else onLeave();
      } else if (e.key === '/' && target !== search.current) search.current?.focus();
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);

  function narrow(change: () => void) {
    change();
    setLimit(PAGE);
    setCursor(null);
  }

  function row(r: SessionRow | PastSession, dot: string, dotColor: string, state: ReactNode, action: ReactNode) {
    const isHere = r.id === shown;
    const note = mark?.id === r.id && !landed ? mark.text : null;
    const onScreen = isHere && <span style={{ color: 'var(--color-accent-400)' }}>on screen</span>;
    const selected = ids[at] === r.id;
    const planned = plannedNote(r.observedMode, r.plannedMode);
    return (
      <div
        key={r.id}
        id={optionId(r.id)}
        className="thread-row"
        role="option"
        aria-selected={selected}
        onClick={() => open(r.id)}
        style={{
          ...ROW,
          // Left out when unselected, or it would beat the stylesheet's hover.
          ...(selected ? { background: 'var(--color-accent-900)', boxShadow: 'inset 0 0 0 1px var(--color-accent-700)' } : {}),
        }}
      >
        <span aria-hidden="true" style={{ color: dotColor, fontSize: 10 }}>{dot}</span>
        <span style={{ minWidth: 0, display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span data-testid="session-title" title={r.title} style={{ ...CELL, color: 'var(--color-text)' }}>{r.title}</span>
          {planned && <span data-testid="planned-mode" style={{ ...QUIET, fontSize: 10, whiteSpace: 'nowrap', flex: 'none' }}>{planned}</span>}
        </span>
        <span style={CELL}><SessionBadge harness={r.harness} mode={r.observedMode} /></span>
        <span data-testid="session-where" title={shortPath(r.repo?.root ?? r.folder)} style={{ ...CELL, ...QUIET }}>
          {r.repo ? `${r.repo.name}${r.repo.worktree ? ' · worktree' : ''}` : folderBase(r.folder)}
        </span>
        <span title={r.branch} style={{ ...CELL, ...QUIET }}>{r.branch ?? ''}</span>
        {/* An ended row keeps its last column for the resume command. */}
        <span style={{ ...CELL, ...QUIET }}>{(action && onScreen) || state}</span>
        <span style={{ ...CELL, textAlign: 'right', fontSize: 11 }}>
          {note ? (
            <span role="status" style={{ color: note === 'switching…' ? 'var(--color-accent-300)' : 'var(--fail)' }}>{note}</span>
          ) : (
            action ?? onScreen
          )}
        </span>
      </div>
    );
  }

  const filtered = scope !== '' || repoScope !== '';
  const nothing = (query.trim() !== '' || filtered) && liveRows.length === 0 && endedRows.length === 0 && past.kind === 'ready';

  const clearFilters = () => narrow(() => { setFolder(''); setRepoKey(''); });

  return (
    <div data-testid="sessions" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: 14, fontSize: 12.5,
          borderBottom: '1px solid var(--color-neutral-900)',
        }}
      >
        <button type="button" aria-label="back to the session" title="back to the session" onClick={onLeave} style={{ cursor: 'pointer' }}>
          <Logo size={20} />
        </button>
        <h1 style={{ margin: 0, fontSize: 12.5, fontWeight: 500, color: 'var(--color-text)' }}>sessions</h1>
        <span style={{ flex: 1 }} />
        <input
          ref={search}
          type="search"
          aria-label="search sessions"
          aria-controls="sessions-list"
          aria-activedescendant={cursorRow}
          placeholder="search title, folder, branch"
          value={query}
          onChange={(e) => narrow(() => setQuery(e.target.value))}
          style={{ ...CONTROL, flex: '0 1 280px', minWidth: 120 }}
        />
        <select
          aria-label="folder"
          value={scope}
          onChange={(e) => narrow(() => setFolder(e.target.value))}
          style={{ ...CONTROL, flex: '0 1 auto', minWidth: 90, maxWidth: 220 }}
        >
          <option value="">all folders</option>
          {folders.map((f) => (
            <option key={f} value={f}>{`${folderBase(f)} · ${shortPath(f)}`}</option>
          ))}
        </select>
        <select
          aria-label="repository"
          value={repoScope}
          onChange={(e) => narrow(() => setRepoKey(e.target.value))}
          style={{ ...CONTROL, flex: '0 1 auto', minWidth: 90, maxWidth: 200 }}
        >
          <option value="">all repositories</option>
          {repos.map((r) => (
            <option key={r.key} value={r.key}>{repoName(r)}</option>
          ))}
        </select>
        {build && <BuildChip build={build} />}
        <ConfigMenu appearance={appearance} open={configOpen} onOpenChange={setConfigOpen} />
      </div>

      <div
        ref={list}
        id="sessions-list"
        className="tscroll"
        role="listbox"
        aria-label="sessions"
        aria-activedescendant={cursorRow}
        tabIndex={0}
        // The cursor row is the focus mark, as in the picker.
        style={{ flex: 1, minHeight: 0, padding: '16px 4px 24px', outline: 'none' }}
      >
        {nothing && (
          <p style={{ ...QUIET, padding: '0 10px', display: 'flex', gap: 10 }}>
            <span>{query.trim() !== '' ? `nothing matches "${query.trim()}"` : 'nothing matches these filters'}</span>
            {filtered && <button type="button" onClick={clearFilters} style={LINK}>clear filters</button>}
          </p>
        )}

        <Section id="sessions-live" name="LIVE" count={liveRows.length}>
          {live.length === 0 && <p style={{ ...QUIET, margin: 0, padding: '4px 10px' }}>nothing live on this machine</p>}
          {live.length > 0 && liveRows.length === 0 && (
            <p style={{ ...QUIET, margin: 0, padding: '4px 10px' }}>no live session matches</p>
          )}
          {liveRows.map((r) =>
            row(
              r,
              r.busy ? '●' : '○',
              r.busy ? 'var(--color-accent-400)' : 'var(--color-neutral-600)',
              <span style={r.needsYou ? { color: 'var(--color-accent-400)' } : undefined}>
                {r.needsYou ? 'needs you' : r.busy ? 'working' : 'at prompt'}
              </span>,
              null,
            ),
          )}
        </Section>

        <Section id="sessions-ended" name="ENDED" count={past.kind === 'ready' ? endedRows.length : undefined}>
          {past.kind === 'pending' && <p style={{ ...QUIET, margin: 0, padding: '4px 10px' }}>reading sessions…</p>}
          {past.kind === 'failed' && (
            <p style={{ ...QUIET, margin: 0, padding: '4px 10px', display: 'flex', gap: 10 }}>
              <span>could not read ended sessions</span>
              <button type="button" onClick={() => { setPast({ kind: 'pending' }); void load(); }} style={LINK}>retry</button>
            </p>
          )}
          {past.kind === 'ready' && ended.length === 0 && (
            <p style={{ ...QUIET, margin: 0, padding: '4px 10px' }}>no ended sessions on this machine</p>
          )}
          {drawn.map((r) => row(r, '·', 'var(--color-neutral-700)', ago(now - r.endedAt), <CopyResume command={resumeCommand(r)} />))}
          {endedRows.length > limit && (
            <button type="button" onClick={() => setLimit((n) => n + PAGE)} style={{ ...LINK, padding: '8px 10px' }}>
              {`show ${Math.min(PAGE, endedRows.length - limit)} more`}
            </button>
          )}
        </Section>
      </div>
    </div>
  );
}

/** A `group`, not a bare section: a listbox owns its options only directly or through one. */
function Section({ id, name, count, children }: { id: string; name: string; count?: number; children: ReactNode }) {
  return (
    <section data-testid={id} role="group" aria-labelledby={`${id}-name`} style={{ marginBottom: 22 }}>
      <h2 id={`${id}-name`} style={{ margin: '0 0 6px', padding: '0 10px', fontSize: 9.5, fontWeight: 500, letterSpacing: '.12em', color: 'var(--color-neutral-600)' }}>
        {count === undefined ? name : `${name} · ${count}`}
      </h2>
      {children}
    </section>
  );
}

/** Copies, or, where the browser refuses, shows the command selected so it can be copied by hand. */
function CopyResume({ command }: { command: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'refused'>('idle');
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = setTimeout(() => setState('idle'), COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);

  if (state === 'refused') {
    return (
      <input
        readOnly
        autoFocus
        data-own-keys
        aria-label="resume command"
        value={command}
        onClick={(e) => e.stopPropagation()}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => setState('idle')}
        onKeyDown={(e) => { if (e.key === 'Escape') setState('idle'); }}
        style={{ ...CONTROL, position: 'absolute', right: 6, top: 4, width: 'min(560px, 70%)', height: 22, fontSize: 10.5 }}
      />
    );
  }
  return (
    <button
      type="button"
      title={command}
      onClick={(e) => {
        e.stopPropagation();
        // `clipboard` is missing altogether on an origin the browser does not trust.
        Promise.resolve()
          .then(() => navigator.clipboard.writeText(command))
          .then(() => setState('copied'), () => setState('refused'));
      }}
      style={LINK}
    >
      {state === 'copied' ? 'copied' : 'copy resume'}
    </button>
  );
}
