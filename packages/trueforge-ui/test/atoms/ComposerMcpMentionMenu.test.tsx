// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ComposerMcpMentionMenu } from '@/atoms/ComposerMcpMentionMenu.js';

const sampleConnectors = [
  { id: 'origin', name: 'Origin', description: 'Inspect repos and PRs.', requiresAuth: false, authenticated: true },
  { id: 'figma', name: 'figma', description: 'Read Figma frames.', requiresAuth: true, authenticated: false },
];

describe('ComposerMcpMentionMenu', () => {
  it('renders MCP servers with status, description tooltip, and selects on click', () => {
    const onSelect = vi.fn();
    render(
      <ComposerMcpMentionMenu
        connectors={sampleConnectors}
        totalCount={sampleConnectors.length}
        query=""
        loading={false}
        activeIndex={1}
        onActiveIndexChange={vi.fn()}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByRole('listbox', { name: 'MCP servers' })).toBeTruthy();
    expect(screen.getByText('Ready')).toBeTruthy();
    expect(screen.getByText('Needs Authentication')).toBeTruthy();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Read Figma frames.');

    fireEvent.click(screen.getByRole('option', { name: /figma/ }));
    expect(onSelect).toHaveBeenCalledWith(sampleConnectors[1]);
  });

  it('shows empty states when no MCP servers exist or match', () => {
    const { rerender } = render(
      <ComposerMcpMentionMenu
        connectors={[]}
        totalCount={0}
        query=""
        loading={false}
        activeIndex={0}
        onActiveIndexChange={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText('No MCP servers available')).toBeTruthy();

    rerender(
      <ComposerMcpMentionMenu
        connectors={[]}
        totalCount={2}
        query="zzz"
        loading={false}
        activeIndex={0}
        onActiveIndexChange={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText('No matching MCP servers')).toBeTruthy();
    expect(screen.getByText('No MCP servers match "@zzz".')).toBeTruthy();
  });
});
