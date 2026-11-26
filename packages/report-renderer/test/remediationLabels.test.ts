import { describe, expect, it } from 'vitest';
import { REMEDIATION_FAMILIES } from '@scanner/report-schema';
import { createTranslator } from '../src/i18n/index.js';

describe('every edit the plan can name has a client label', () => {
  it('translates action_group.remediation.<family> for every remediation family', () => {
    const t = createTranslator('ru');
    const missing = [...new Set(Object.values(REMEDIATION_FAMILIES))].filter((family) => {
      const key = `action_group.remediation.${family}`;
      return t(key, key) === key;
    });
    expect(missing).toEqual([]);
  });
});
