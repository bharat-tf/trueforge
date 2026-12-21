import type { AgentSkill, ConnectorState } from '../server/types.js';

export type ComposerTriggerKind = 'skill' | 'mcp';

export type ComposerTriggerMatch = {
  kind: ComposerTriggerKind;
  trigger: '/' | '@';
  /** Index of the leading `/` or `@` in the composer text. */
  start: number;
  /** Cursor index at the end of the active token. */
  end: number;
  /** Text after the trigger up to the cursor (never contains whitespace). */
  query: string;
};

export type SlashQueryMatch = {
  /** Index of the leading `/` in the composer text. */
  start: number;
  /** Cursor index at the end of the active token. */
  end: number;
  /** Text after `/` up to the cursor (never contains whitespace). */
  query: string;
};

/**
 * Detects an active `/query` (skill) or `@query` (MCP) trigger at `cursor`.
 * Requires the trigger character to be at the start of the text or immediately after whitespace.
 */
export function detectComposerTrigger({ text, cursor }: { text: string; cursor: number }): ComposerTriggerMatch | null {
  const clamped = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, clamped);
  // Walk back to the start of the current non-whitespace word.
  let wordStart = before.length;
  while (wordStart > 0 && !/\s/.test(before[wordStart - 1] ?? '')) {
    wordStart -= 1;
  }
  const firstChar = before[wordStart];
  if (firstChar !== '/' && firstChar !== '@') return null;
  return {
    kind: firstChar === '/' ? 'skill' : 'mcp',
    trigger: firstChar,
    start: wordStart,
    end: clamped,
    query: before.slice(wordStart + 1),
  };
}

/**
 * Detects an active `/query` skill trigger at `cursor`.
 * Requires `/` to be at the start of the text or immediately after whitespace.
 */
export function detectSlashQuery({ text, cursor }: { text: string; cursor: number }): SlashQueryMatch | null {
  const match = detectComposerTrigger({ text, cursor });
  if (match == null || match.kind !== 'skill') return null;
  return { start: match.start, end: match.end, query: match.query };
}

/** Replaces the matched trigger token with `/<name> ` or `@<name> ` and returns the new cursor position. */
export function applyComposerMention({
  text,
  match,
  name,
}: {
  text: string;
  match: Pick<ComposerTriggerMatch, 'trigger' | 'start' | 'end'>;
  name: string;
}): { text: string; cursor: number } {
  const inserted = `${match.trigger}${name} `;
  const nextText = `${text.slice(0, match.start)}${inserted}${text.slice(match.end)}`;
  return { text: nextText, cursor: match.start + inserted.length };
}

/** Replaces the matched `/query` token with `/<skillName> ` and returns the new cursor position. */
export function applySlashSkill({
  text,
  match,
  skillName,
}: {
  text: string;
  match: SlashQueryMatch;
  skillName: string;
}): { text: string; cursor: number } {
  return applyComposerMention({ text, match: { ...match, trigger: '/' }, name: skillName });
}

/**
 * Case-insensitive subsequence character match of `query` against `name`.
 * Returns the matched character indices in `name`, or `null` if no match.
 */
export function matchNameCharacters({ name, query }: { name: string; query: string }): number[] | null {
  const q = query.trim().toLowerCase();
  if (q.length === 0) return [];
  const lower = name.toLowerCase();

  // Prefer contiguous substring match so indices stay grouped when possible.
  const subIndex = lower.indexOf(q);
  if (subIndex !== -1) {
    return Array.from({ length: q.length }, (_, offset) => subIndex + offset);
  }

  const indices: number[] = [];
  let cursor = 0;
  for (let i = 0; i < q.length; i += 1) {
    const found = lower.indexOf(q[i] ?? '', cursor);
    if (found === -1) return null;
    indices.push(found);
    cursor = found + 1;
  }
  return indices;
}

/** Filters named items by character-subsequence matching on `name`, ranking prefix > substring > fuzzy. */
export function filterNamedItems<T extends { name: string; description?: string }>({
  items,
  query,
}: {
  items: readonly T[];
  query: string;
}): T[] {
  const q = query.trim().toLowerCase();
  if (q.length === 0) return [...items];

  const prefix: T[] = [];
  const substring: T[] = [];
  const fuzzy: Array<{ item: T; first: number; span: number }> = [];

  for (const item of items) {
    const indices = matchNameCharacters({ name: item.name, query: q });
    if (indices == null) continue;
    const lower = item.name.toLowerCase();
    if (lower.startsWith(q)) {
      prefix.push(item);
    } else if (lower.includes(q)) {
      substring.push(item);
    } else {
      const first = indices[0] ?? 0;
      const last = indices[indices.length - 1] ?? first;
      fuzzy.push({ item, first, span: last - first });
    }
  }

  fuzzy.sort((a, b) => a.first - b.first || a.span - b.span);
  return [...prefix, ...substring, ...fuzzy.map(entry => entry.item)];
}

/** Filters skills by query, ranking name prefix matches ahead of substring and description matches. */
export function filterSlashSkills({ skills, query }: { skills: readonly AgentSkill[]; query: string }): AgentSkill[] {
  return filterNamedItems({ items: skills, query });
}

export type ComposerTokenMatch = {
  kind: ComposerTriggerKind;
  start: number;
  end: number;
  name: string;
  description?: string;
};

/**
 * Finds all complete `/<skillName>` and `@<mcpName>` tokens in `text` bounded by start/end or whitespace.
 */
export function findComposerTokens({
  text,
  skills,
  connectors,
}: {
  text: string;
  skills: readonly AgentSkill[];
  connectors: readonly ConnectorState[];
}): ComposerTokenMatch[] {
  if ((skills.length === 0 && connectors.length === 0) || (!text.includes('/') && !text.includes('@'))) {
    return [];
  }
  const skillByName = new Map<string, AgentSkill>();
  for (const skill of skills) skillByName.set(skill.name, skill);
  const mcpByName = new Map<string, ConnectorState>();
  for (const connector of connectors) mcpByName.set(connector.name, connector);

  const matches: ComposerTokenMatch[] = [];
  let index = 0;
  while (index < text.length) {
    while (index < text.length && /\s/.test(text[index] ?? '')) index += 1;
    const start = index;
    while (index < text.length && !/\s/.test(text[index] ?? '')) index += 1;
    const end = index;
    if (end <= start + 1) continue;
    const prefix = text[start];
    const name = text.slice(start + 1, end);
    if (prefix === '/') {
      const skill = skillByName.get(name);
      if (skill != null) {
        matches.push({
          kind: 'skill',
          start,
          end,
          name: skill.name,
          ...(skill.description == null ? {} : { description: skill.description }),
        });
      }
    } else if (prefix === '@') {
      const connector = mcpByName.get(name);
      if (connector != null) {
        matches.push({
          kind: 'mcp',
          start,
          end,
          name: connector.name,
          ...(connector.description == null ? {} : { description: connector.description }),
        });
      }
    }
  }
  return matches;
}

/**
 * Deletes an entire `/<skillName>` or `@<mcpName>` token in one keystroke when Backspace or Delete hits it.
 */
export function deleteComposerTokenAtCursor({
  text,
  cursor,
  key,
  skills,
  connectors,
}: {
  text: string;
  cursor: number;
  key: 'Backspace' | 'Delete';
  skills: readonly AgentSkill[];
  connectors: readonly ConnectorState[];
}): { text: string; cursor: number } | null {
  const tokens = findComposerTokens({ text, skills, connectors });
  const hit = tokens.find(token =>
    key === 'Backspace' ? cursor > token.start && cursor <= token.end : cursor >= token.start && cursor < token.end,
  );
  if (hit == null) return null;

  const hasTrailingSpace = text[hit.end] === ' ';
  const precededByStartOrSpace = hit.start === 0 || text[hit.start - 1] === ' ';
  const removeEnd = hasTrailingSpace && precededByStartOrSpace ? hit.end + 1 : hit.end;

  return {
    text: `${text.slice(0, hit.start)}${text.slice(removeEnd)}`,
    cursor: hit.start,
  };
}

export type SkillTokenMatch = {
  start: number;
  end: number;
  skill: AgentSkill;
};

/**
 * Finds all complete `/<skillName>` tokens in `text` bounded by start/end or whitespace.
 */
export function findSkillTokens({ text, skills }: { text: string; skills: readonly AgentSkill[] }): SkillTokenMatch[] {
  if (skills.length === 0 || !text.includes('/')) return [];
  const byName = new Map<string, AgentSkill>();
  for (const skill of skills) {
    byName.set(skill.name, skill);
  }

  const matches: SkillTokenMatch[] = [];
  let index = 0;
  while (index < text.length) {
    const slash = text.indexOf('/', index);
    if (slash === -1) break;
    const validStart = slash === 0 || /\s/.test(text[slash - 1] ?? '');
    let end = slash + 1;
    while (end < text.length && !/\s/.test(text[end] ?? '')) {
      end += 1;
    }
    if (validStart && end > slash + 1) {
      const name = text.slice(slash + 1, end);
      const skill = byName.get(name);
      if (skill != null) {
        matches.push({ start: slash, end, skill });
      }
    }
    index = end;
  }
  return matches;
}

/**
 * Deletes an entire `/<skillName>` token in one keystroke when Backspace or Delete hits it.
 */
export function deleteSkillTokenAtCursor({
  text,
  cursor,
  key,
  skills,
}: {
  text: string;
  cursor: number;
  key: 'Backspace' | 'Delete';
  skills: readonly AgentSkill[];
}): { text: string; cursor: number } | null {
  const tokens = findSkillTokens({ text, skills });
  const hit = tokens.find(token =>
    key === 'Backspace' ? cursor > token.start && cursor <= token.end : cursor >= token.start && cursor < token.end,
  );
  if (hit == null) return null;

  // Consume one trailing space when it would otherwise leave a leading or double space.
  const hasTrailingSpace = text[hit.end] === ' ';
  const precededByStartOrSpace = hit.start === 0 || text[hit.start - 1] === ' ';
  const removeEnd = hasTrailingSpace && precededByStartOrSpace ? hit.end + 1 : hit.end;

  return {
    text: `${text.slice(0, hit.start)}${text.slice(removeEnd)}`,
    cursor: hit.start,
  };
}
