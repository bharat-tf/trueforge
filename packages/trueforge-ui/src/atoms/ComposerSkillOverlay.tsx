'use client';

import type { ReactNode, RefObject } from 'react';

import type { ComposerTokenMatch, ComposerTriggerKind } from '../utils/skillSlashCommand.js';

export type HoveredMentionPill = {
  kind: ComposerTriggerKind;
  name: string;
  description?: string;
  /** Start index of the hovered token in the composer text. */
  start: number;
  /** Offset relative to the overlay container. */
  left: number;
  top: number;
};

export function ComposerSkillBackdrop({
  text,
  tokens,
  hoveredStart,
  backdropRef,
}: {
  text: string;
  tokens: readonly ComposerTokenMatch[];
  hoveredStart: number | null;
  backdropRef: RefObject<HTMLDivElement | null>;
}) {
  const segments: ReactNode[] = [];
  let cursor = 0;
  for (const token of tokens) {
    if (token.start > cursor) {
      segments.push(<span key={`t-${String(cursor)}`}>{text.slice(cursor, token.start)}</span>);
    }
    const isHovered = hoveredStart === token.start;
    segments.push(
      <span
        key={`s-${String(token.start)}`}
        data-mention-pill={token.name}
        data-mention-kind={token.kind}
        data-mention-start={String(token.start)}
        className={
          isHovered
            ? '-mx-[0.375rem] rounded bg-primary-button-bg/15 px-[0.375rem] py-0.5 text-primary-button-bg'
            : 'text-primary-button-bg'
        }
      >
        {text.slice(token.start, token.end)}
      </span>,
    );
    cursor = token.end;
  }
  if (cursor < text.length) {
    segments.push(<span key={`t-${String(cursor)}`}>{text.slice(cursor)}</span>);
  }
  // Trailing newline needs a zero-width space so the backdrop matches textarea scroll height.
  if (text.endsWith('\n')) {
    segments.push(<span key="trailing-nl">{'\u200b'}</span>);
  }

  return (
    <div
      ref={backdropRef}
      aria-hidden
      data-slot="aui_composer-skill-backdrop"
      className="pointer-events-none absolute inset-0 max-h-[10lh] min-h-10 overflow-hidden whitespace-pre-wrap break-words rounded-lg px-2 py-1 text-base leading-normal text-text-primary"
    >
      {segments}
    </div>
  );
}

export function ComposerSkillHoverCard({ hovered }: { hovered: HoveredMentionPill }) {
  const description = hovered.description?.trim();
  const label = hovered.kind === 'mcp' ? 'MCP' : 'Skill';
  return (
    <div
      role="tooltip"
      data-slot="aui_composer-skill-hover-card"
      style={{ left: `${String(hovered.left)}px`, top: `${String(hovered.top)}px` }}
      className="pointer-events-none absolute z-50 w-64 -translate-y-full -mt-2 rounded-xl border border-border bg-card-bg p-2 shadow-lg dark:bg-neutral-800"
    >
      {description != null && description.length > 0 ? (
        <div className="rounded-lg bg-secondary-bg px-2.5 py-2 text-xs leading-relaxed text-text-primary dark:bg-neutral-900">
          <p className="line-clamp-5 whitespace-pre-wrap break-words">{description}</p>
        </div>
      ) : null}
      <div className="px-1 pt-1.5 text-xs text-text-secondary">{label}</div>
    </div>
  );
}
