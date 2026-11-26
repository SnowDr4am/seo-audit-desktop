import { describe, expect, it } from 'vitest';
import { stageId } from '@scanner/report-schema';
import { stageLabel, stageName } from '../src/lib/messages.js';

describe('stage names', () => {
  it('has a Russian name for every id the pipeline can report', () => {
    const raw = stageId.options.filter((id) => stageName(id) === id);
    expect(raw).toEqual([]);
  });

  it('never falls back to the enum member itself', () => {
    expect(stageName('SOMETHING_REMOVED_LATER')).toBe('Этап аудита');
    expect(stageLabel('stage.something.removed_later')).toBe('Идёт работа');
  });
});
