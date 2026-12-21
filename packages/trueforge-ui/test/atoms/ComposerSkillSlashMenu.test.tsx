// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ComposerSkillSlashMenu } from '@/atoms/ComposerSkillSlashMenu.js';

const sampleSkills = [
  { id: 'pdf', name: 'pdf', description: 'Read and generate PDF documents.' },
  { id: 'pptx', name: 'pptx', description: 'Create PowerPoint slide decks.' },
];

describe('ComposerSkillSlashMenu', () => {
  it('renders skills, shows the active skill description tooltip, and selects on click', () => {
    const onSelect = vi.fn();
    const onActiveIndexChange = vi.fn();
    render(
      <ComposerSkillSlashMenu
        skills={sampleSkills}
        totalSkillCount={sampleSkills.length}
        query=""
        loading={false}
        activeIndex={1}
        onActiveIndexChange={onActiveIndexChange}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByRole('listbox', { name: 'Skills' })).toBeTruthy();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Create PowerPoint slide decks.');

    fireEvent.mouseEnter(screen.getByRole('option', { name: 'pdf' }));
    expect(onActiveIndexChange).toHaveBeenCalledWith(0);

    fireEvent.click(screen.getByRole('option', { name: 'pptx' }));
    expect(onSelect).toHaveBeenCalledWith(sampleSkills[1]);
  });

  it('shows the empty state when no skills exist', () => {
    render(
      <ComposerSkillSlashMenu
        skills={[]}
        totalSkillCount={0}
        query=""
        loading={false}
        activeIndex={0}
        onActiveIndexChange={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText('No skills available')).toBeTruthy();
    expect(screen.getByText('Add skills in Settings to use them with /.')).toBeTruthy();
  });

  it('shows the no-match empty state when filtering yields no skills', () => {
    render(
      <ComposerSkillSlashMenu
        skills={[]}
        totalSkillCount={2}
        query="zzz"
        loading={false}
        activeIndex={0}
        onActiveIndexChange={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText('No matching skills')).toBeTruthy();
    expect(screen.getByText('No skills match "/zzz".')).toBeTruthy();
  });
});
