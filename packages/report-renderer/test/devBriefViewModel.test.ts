import { describe, expect, it } from 'vitest';
import { cp1AuditResult } from '../../report-schema/test/cp1Fixture.js';
import { minimalAuditResult } from '../../report-schema/test/fixtures.js';
import { buildReportViewModel } from '../src/viewModel.js';
import { ru } from '../src/i18n/ru.js';

describe('developer brief', () => {
  it('turns findings into tasks that say what to do and how to check it', () => {
    const brief = buildReportViewModel(cp1AuditResult()).devBrief;

    expect(brief.tasks.length).toBeGreaterThan(0);
    for (const task of brief.tasks) {
      expect(task.title).not.toBe('');
      expect(task.action).not.toBe('');
      expect(task.check).not.toBe('');
      expect(task.where.length).toBeGreaterThan(0);
    }
  });

  it('ranks the tasks in the order they are meant to be done', () => {
    const brief = buildReportViewModel(cp1AuditResult()).devBrief;

    expect(brief.tasks.map((task) => task.rank)).toEqual(
      brief.tasks.map((_task, index) => index + 1),
    );
  });

  /** Каждая задача попадает в задание один раз: находка и точка роста могут указывать на неё обе. */
  it('never repeats a task', () => {
    const brief = buildReportViewModel(cp1AuditResult()).devBrief;
    const ids = brief.tasks.map((task) => task.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('carries every task into the markdown copy, with no untranslated key left in it', () => {
    const brief = buildReportViewModel(cp1AuditResult()).devBrief;

    for (const task of brief.tasks) {
      expect(brief.markdown).toContain(task.title);
      expect(brief.markdown).toContain(task.action);
    }
    expect(brief.markdown).not.toMatch(/\bdev\.[A-Za-z._]+/);
    expect(brief.markdown).not.toMatch(/\{\w+\}/);
  });

  it('says so plainly when there is nothing for a developer to do', () => {
    const brief = buildReportViewModel(minimalAuditResult()).devBrief;

    expect(brief.tasks).toEqual([]);
    expect(brief.markdown).toContain(brief.emptyLabel);
  });

  /**
   * Находка без пары `.do`/`.check` в задание не попадает вовсе, поэтому неполная пара —
   * это молча пропущенная задача, а не видимая ошибка. Тест ловит её на сборке.
   */
  it('has a check for every action in the dictionary', () => {
    const actions = Object.keys(ru).filter((key) => key.startsWith('dev.') && key.endsWith('.do'));

    expect(actions.length).toBeGreaterThan(50);
    for (const action of actions) {
      expect(ru).toHaveProperty(action.replace(/\.do$/, '.check'));
    }
  });
});
