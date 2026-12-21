import { describe, expect, it } from 'vitest';

import {
  applySlashSkill,
  deleteSkillTokenAtCursor,
  detectSlashQuery,
  filterSlashSkills,
  findSkillTokens,
} from '@/utils/skillSlashCommand.js';

describe('skillSlashCommand', () => {
  describe('detectSlashQuery', () => {
    it('detects a bare slash at the start of the input', () => {
      expect(detectSlashQuery({ text: '/', cursor: 1 })).toEqual({ start: 0, end: 1, query: '' });
    });

    it('detects a slash query after whitespace', () => {
      expect(detectSlashQuery({ text: 'use /ppt', cursor: 8 })).toEqual({ start: 4, end: 8, query: 'ppt' });
    });

    it('ignores slashes inside URLs or words', () => {
      expect(detectSlashQuery({ text: 'https://example.com', cursor: 19 })).toBeNull();
      expect(detectSlashQuery({ text: 'foo/bar', cursor: 7 })).toBeNull();
    });

    it('closes once whitespace follows the slash token', () => {
      expect(detectSlashQuery({ text: '/pdf summarize', cursor: 14 })).toBeNull();
    });
  });

  describe('applySlashSkill', () => {
    it('replaces the slash token with /<name> and a trailing space', () => {
      const match = { start: 4, end: 8, query: 'ppt' };
      expect(applySlashSkill({ text: 'use /ppt now', match, skillName: 'pptx' })).toEqual({
        text: 'use /pptx  now',
        cursor: 10,
      });
    });
  });

  describe('filterSlashSkills', () => {
    const skills = [
      { id: 'pdf', name: 'pdf', description: 'Read PDF files' },
      { id: 'pptx', name: 'pptx', description: 'Create slide decks' },
      { id: 'frontend-design', name: 'frontend-design', description: 'Build PDF-like layouts' },
    ];

    it('returns all skills when query is empty', () => {
      expect(filterSlashSkills({ skills, query: '' })).toEqual(skills);
    });

    it('matches only name characters (prefix, substring, and fuzzy subsequence)', () => {
      expect(filterSlashSkills({ skills, query: 'pdf' }).map(s => s.name)).toEqual(['pdf']);
      expect(filterSlashSkills({ skills, query: 'fd' }).map(s => s.name)).toEqual(['frontend-design']);
    });
  });

  describe('findSkillTokens & deleteSkillTokenAtCursor', () => {
    const skills = [
      { id: 'frontend-design', name: 'frontend-design', description: 'UI design guidance' },
      { id: 'pdf', name: 'pdf', description: 'PDF helper' },
    ];

    it('finds complete skill tokens inside a paragraph', () => {
      const tokens = findSkillTokens({ text: 'Please use /frontend-design and /pdf here', skills });
      expect(tokens.map(t => ({ start: t.start, end: t.end, name: t.skill.name }))).toEqual([
        { start: 11, end: 27, name: 'frontend-design' },
        { start: 32, end: 36, name: 'pdf' },
      ]);
    });

    it('does not highlight when there is no space before the next character', () => {
      expect(findSkillTokens({ text: '/frontend-designhello', skills })).toEqual([]);
    });

    it('deletes the entire skill token on Backspace at its end', () => {
      expect(
        deleteSkillTokenAtCursor({
          text: 'Use /frontend-design now',
          cursor: 20,
          key: 'Backspace',
          skills,
        }),
      ).toEqual({ text: 'Use now', cursor: 4 });
    });

    it('deletes the entire skill token on Delete at its start', () => {
      expect(
        deleteSkillTokenAtCursor({
          text: '/frontend-design hello',
          cursor: 0,
          key: 'Delete',
          skills,
        }),
      ).toEqual({ text: 'hello', cursor: 0 });
    });
  });
});
