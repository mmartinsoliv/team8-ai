import { claudeHooks } from '../harness/claude/hooks';
import type { HookTranslator } from '../harness/hooks';

/** What a console with only the Claude Code adapter answers: no value means Claude Code. */
export const claudeOnly = (harness: string | undefined): HookTranslator | undefined =>
  harness === undefined || harness === 'claude' ? claudeHooks : undefined;
