import { describe, expect, it } from 'vitest';
import { buildReportViewModel } from '../src/viewModel.js';
import { renderReportHtml } from '../src/html.js';
import { contentAuditResult } from './contentFixture.js';

describe('page plan in the brief and on the content view (R7 hardening)', () => {
  it('leaves Title and H1 out of the page plan and states the decision once, in the plan', () => {
    const vm = buildReportViewModel(contentAuditResult());
    const task = vm.devBrief.planTasks.find((entry) => entry.id.startsWith('page_plan:'));

    // Один канонический ответ по заголовкам. Карточка страницы больше не может одновременно
    // просить «уточнить H1» и сообщать «Title и H1 не менять».
    expect(task?.plan?.title).toBeNull();
    expect(task?.plan?.h1).toBeNull();

    const metadata = vm.clientActions.actions.find((action) => action.metadata.length > 0)!;
    expect(metadata.status).toBe('needs_review');
    expect(metadata.owner).toBe('seo');
    expect(metadata.metadata.every((entry) => entry.proposed === null)).toBe(true);
    expect(metadata.metadata.map((entry) => entry.reviewNote).join(' ')).toContain(
      '«аренда велосипеда»',
    );
  });

  it('carries the page plan into the Markdown copy, with no key left untranslated', () => {
    const { markdown } = buildReportViewModel(contentAuditResult()).devBrief;

    expect(markdown).toContain('Доставка и оплата');
    expect(markdown).not.toMatch(/dev\.page_plan\./);
    expect(markdown).not.toMatch(/\{\w+\}/);
  });

  it('gives the content view the plan, the basis of the comparison and the gap counts', () => {
    const page = buildReportViewModel(contentAuditResult()).content.pages[0]!;

    expect(page.basisLabel).toContain('тому же кластеру');
    expect(page.missingTopics).toEqual([{ topic: 'Доставка и оплата', presentOn: 3, of: 4 }]);
    expect(page.plan?.blocks[0]?.evidence).toContain('3 из 4');
  });

  it('translates the content finding’s fact, contested reading and recommendation', () => {
    const vm = buildReportViewModel(contentAuditResult());
    const finding = vm.findingGroups
      .flatMap((group) => group.items)
      .find((entry) => entry.code === 'CONTENT.TOPICS.QUERY_TERMS_MISSING')!;

    expect(finding.section).toBe('content');
    expect(finding.facts[0]?.label).toContain('с учётом словоформ');
    expect(finding.inference).toContain('Синонимы');
    expect(finding.contested).toBe(true);
    expect(finding.recommendation).toContain('дословная фраза не нужна');
  });

  it('prints the plan inside the PDF brief task', () => {
    const html = renderReportHtml(buildReportViewModel(contentAuditResult()));

    expect(html).toContain('Доставка и оплата — есть у 3 из 4');
    // Ни «оставить как есть», ни «уточнить формулировку самостоятельно» задачей исполнителя
    // не являются и в напечатанной карточке не стоят.
    expect(html).not.toContain('оставить как есть');
    expect(html).not.toContain('уточнить под «аренда велосипеда»');
  });
});
