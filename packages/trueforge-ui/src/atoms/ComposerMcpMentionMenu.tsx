'use client';

import { useEffect, useRef } from 'react';

import { Icon } from '../icons/Icon.js';
import type { ConnectorState } from '../server/types.js';
import { matchNameCharacters } from '../utils/skillSlashCommand.js';
import { cn } from './lib/cn.js';

function HighlightedMatch({ name, query }: { name: string; query: string }) {
  const matched = matchNameCharacters({ name, query });
  if (matched == null || matched.length === 0) return <>{name}</>;
  const matchedSet = new Set(matched);
  return (
    <>
      {[...name].map((char, index) =>
        matchedSet.has(index) ? (
          <span key={index} className="font-semibold text-blue-600">
            {char}
          </span>
        ) : (
          <span key={index}>{char}</span>
        ),
      )}
    </>
  );
}

export type ComposerMcpMentionMenuProps = {
  connectors: readonly ConnectorState[];
  /** Total MCP servers available before filtering, used to distinguish empty catalog vs. no filter match. */
  totalCount: number;
  query: string;
  loading: boolean;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onSelect: (connector: ConnectorState) => void;
};

function connectorStatus(connector: ConnectorState): { label: string; className: string } {
  if (connector.requiresAuth === true && connector.authenticated !== true) {
    return { label: 'Needs Authentication', className: 'text-warning-bg' };
  }
  return { label: 'Ready', className: 'text-text-secondary' };
}

export function ComposerMcpMentionMenu({
  connectors,
  totalCount,
  query,
  loading,
  activeIndex,
  onActiveIndexChange,
  onSelect,
}: ComposerMcpMentionMenuProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const activeConnector = connectors[activeIndex];
  const activeDescription = activeConnector?.description?.trim();

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    if (activeEl != null && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, connectors.length]);

  return (
    <div
      data-slot="aui_composer-mcp-mention-menu"
      className="absolute bottom-full left-0 z-50 mb-2 flex items-end gap-2"
    >
      <div
        ref={listRef}
        role="listbox"
        aria-label="MCP servers"
        className="w-80 max-h-72 overflow-y-auto rounded-xl border border-border bg-card-bg p-1.5 shadow-lg"
      >
        {loading && totalCount === 0 ? (
          <div className="flex items-center gap-2 px-2.5 py-3 text-sm text-text-secondary">
            <Icon name="loader" className="size-4 shrink-0 animate-spin" />
            <span>Loading MCP servers…</span>
          </div>
        ) : connectors.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-3 py-5 text-center" role="status">
            <Icon name="mcp-server" className="size-5 text-text-secondary/70" />
            <p className="text-sm font-medium text-text-primary">
              {totalCount === 0 ? 'No MCP servers available' : 'No matching MCP servers'}
            </p>
            <p className="text-xs text-text-secondary">
              {totalCount === 0
                ? 'Add MCP servers in Settings to mention them with @.'
                : `No MCP servers match "@${query}".`}
            </p>
          </div>
        ) : (
          connectors.map((connector, index) => {
            const active = index === activeIndex;
            const status = connectorStatus(connector);
            return (
              <button
                key={connector.id}
                type="button"
                role="option"
                aria-selected={active}
                data-active={active ? 'true' : undefined}
                onMouseDown={event => event.preventDefault()}
                onMouseEnter={() => onActiveIndexChange(index)}
                onClick={() => onSelect(connector)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors',
                  active ? 'bg-slate-100 text-text-primary' : 'text-text-primary hover:bg-slate-100',
                )}
              >
                <Icon name="mcp-server" className="size-4 shrink-0 text-text-secondary" />
                <span className="min-w-0 flex-1 truncate font-medium">
                  <HighlightedMatch name={connector.name} query={query} />
                </span>
                <span className={cn('shrink-0 text-xs', status.className)}>{status.label}</span>
              </button>
            );
          })
        )}
      </div>

      {activeConnector != null && activeDescription != null && activeDescription.length > 0 ? (
        <div
          role="tooltip"
          className="hidden w-64 rounded-xl bg-neutral-900 px-3 py-2.5 text-xs leading-relaxed text-white shadow-lg dark:border dark:border-border dark:bg-card-bg dark:text-text-primary sm:block"
        >
          <p className="line-clamp-8 whitespace-pre-wrap break-words">{activeDescription}</p>
        </div>
      ) : null}
    </div>
  );
}
