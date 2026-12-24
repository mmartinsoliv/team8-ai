import { isPriced, pricingFor, type PricingTier } from './catalog';
import type { TranscriptRecord } from './transcript';

export interface Usage {
  input_tokens: number; output_tokens: number;
  cache_read_input_tokens?: number; cache_creation_input_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
  server_tool_use?: { web_search_requests?: number };
}
export interface UsageRecord { messageId: string; model: string; usage: Usage }

export function usageRecordsOf(records: TranscriptRecord[]): UsageRecord[] {
  const out: UsageRecord[] = [];
  for (const r of records) {
    if (r.type !== 'assistant') continue;
    const usage = r.message?.usage;
    if (!usage) continue;
    out.push({
      messageId: r.message?.id ?? r.uuid ?? '',
      model: r.message?.model ?? '',
      usage,
    });
  }
  return out;
}

/**
 * Tokens the team actually put through the model. `cache_read_input_tokens` is
 * the whole prefix re-read on every turn, so summing it counts the same tokens
 * once per message — on a real session that reached 1.8 billion, which is not a
 * number anyone can act on. Context occupancy is a separate measure and lives
 * on each Agent as `contextTokens`.
 */
export function tokensOf(records: UsageRecord[]): number {
  let sum = 0;
  for (const r of records) {
    sum +=
      (r.usage.input_tokens ?? 0) +
      (r.usage.output_tokens ?? 0) +
      (r.usage.cache_creation_input_tokens ?? 0);
  }
  return sum;
}

export function dedupeUsage(records: UsageRecord[]): UsageRecord[] {
  const best = new Map<string, UsageRecord>();
  for (const record of records) {
    const previous = best.get(record.messageId);
    if (!previous || record.usage.output_tokens > previous.usage.output_tokens) {
      best.set(record.messageId, record);
    }
  }
  return [...best.values()];
}

export function costOf(usage: Usage, tier: PricingTier): number {
  const created = usage.cache_creation_input_tokens ?? 0;
  // ephemeral_5m is absent on lines that still report a cache_creation total, so
  // the 5m share is the remainder after the 1h bucket — never ephemeral_5m itself.
  const oneHour = Math.min(usage.cache_creation?.ephemeral_1h_input_tokens ?? 0, created);
  const cacheCreation = (oneHour * tier.cacheWrite1h + (created - oneHour) * tier.cacheWrite5m) / 1e6;
  return (
    (usage.input_tokens * tier.input) / 1e6 +
    (usage.output_tokens * tier.output) / 1e6 +
    ((usage.cache_read_input_tokens ?? 0) * tier.cacheRead) / 1e6 +
    cacheCreation +
    (usage.server_tool_use?.web_search_requests ?? 0) * tier.webSearch
  );
}

export function totalCost(records: UsageRecord[]): number {
  let sum = 0;
  for (const record of dedupeUsage(records)) {
    if (!isPriced(record.model)) continue;
    sum += costOf(record.usage, pricingFor(record.model, promptTokensOf(record.usage)));
  }
  return sum;
}

/** True when some record's model has no price, so a total over these records leaves it out. */
export function hasUnpriced(records: UsageRecord[]): boolean {
  return records.some((r) => !isPriced(r.model));
}

/**
 * True when a total over these records leaves real work out: some unpriced
 * record carries tokens, and so does some priced one. A record without tokens
 * (Claude Code's `<synthetic>` ones) counts on neither side.
 */
export function isPartialTotal(records: UsageRecord[]): boolean {
  const carries = (r: UsageRecord) => tokensOf([r]) > 0;
  return records.some((r) => !isPriced(r.model) && carries(r)) && records.some((r) => isPriced(r.model) && carries(r));
}

function promptTokensOf(usage: Usage): number {
  return usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
}

export function contextOccupancy(records: TranscriptRecord[]): number {
  let lastBoundary = -1;
  for (let i = 0; i < records.length; i++) {
    if (records[i].type === 'system' && records[i].subtype === 'compact_boundary') lastBoundary = i;
  }
  const after = lastBoundary === -1 ? records : records.slice(lastBoundary + 1);
  const assistants = after.filter(
    (r) => r.type === 'assistant' && r.isApiErrorMessage !== true && r.message?.usage,
  );
  // "non-sidechain" is right for the lead transcript, but a teammate file is
  // entirely sidechain — prefer non-sidechain, fall back rather than report zero.
  const own = assistants.filter((r) => r.isSidechain !== true);
  const pool = own.length > 0 ? own : assistants;
  const last = pool[pool.length - 1];
  if (!last) {
    return lastBoundary === -1 ? 0 : records[lastBoundary].compactMetadata?.postTokens ?? 0;
  }
  const usage = last.message!.usage!;
  return (
    usage.input_tokens +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0)
  );
}
