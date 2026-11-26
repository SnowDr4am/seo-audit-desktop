import type { AuditResult, PagePlan } from '@scanner/report-schema';
import type { Translate } from './i18n/index.js';
import type { ClientActionLayerView, ClientActionView } from './clientActionViewModel.js';

/**
 * R7. Конкретика по странице внутри того же брифа, а не рядом с ним: что поставить в Title и
 * H1, какие блоки дописать, на какие вопросы ответить, откуда поставить ссылки и что развести
 * с соседней страницей. Каждый пункт опирается на то, что уже измерено.
 *
 * Title и H1 здесь только в одном состоянии: готовая строка, когда все условия смены заголовка
 * выполнены, и ничего — когда нет. «Уточните формулировку самостоятельно» задачей исполнителя
 * не является и в бриф не попадает; такое решение принимает SEO-специалист, и оно напечатано
 * в плане работ как решение, а не как правка.
 */
export type DevTaskNaming = {
  action: 'keep' | 'replace';
  /** Готовая строка — только при `replace`. */
  value: string | null;
  current: string | null;
  note: string | null;
  text: string;
};

export type DevTaskPlan = {
  title: DevTaskNaming | null;
  h1: DevTaskNaming | null;
  blocks: { topic: string; evidence: string }[];
  questions: string[];
  links: { path: string; reason: string }[];
  separate: { path: string; reason: string }[];
  /** R4. Demand to answer on this page, because the engine answers it here already. */
  cover: { cluster: string; query: string; reason: string }[];
  /** P1.1. Demand of another intent: material for a FAQ, a section or an article, not a name. */
  supporting: { cluster: string; use: string }[];
};

export type DevTaskView = {
  id: string;
  rank: number;
  title: string;
  /** Пути, а не полные URL: задание читают рядом с кодом, где домен и так известен. */
  where: string[];
  problem: string;
  action: string;
  check: string;
  why: string | null;
  /**
   * R11. Откуда взяты числа задачи, когда это не наш собственный обход: имя поставщика и дата
   * его среза. Для находок, измеренных нами, поле пустое.
   */
  source: string | null;
  /** Заполнен только для страниц, по которым Content Audit собрал план (R7). */
  plan: DevTaskPlan | null;
};

export type DevBriefView = {
  title: string;
  description: string;
  tasks: DevTaskView[];
  /** Content work on named pages, printed under its own heading and owned by an editor. */
  planTasks: DevTaskView[];
  planSectionTitle: string;
  planSectionNote: string;
  /**
   * True when every developer-owned action the audit admitted is printed here. The promise that
   * the block can be forwarded on its own is made only then, and withdrawn otherwise.
   */
  selfContained: boolean;
  /** Tasks that exist in the plan and could not be written as an instruction. */
  omittedTaskIds: string[];
  emptyLabel: string;
  labels: {
    where: string;
    problem: string;
    action: string;
    check: string;
    why: string;
    source: string;
  };
  planLabels: DevPlanLabels;
  /**
   * Тот же список в Markdown: задание можно отдать исполнителю или языковой модели целиком,
   * не пересылая остальной отчёт.
   */
  markdown: string;
};

export type DevPlanLabels = {
  title: string;
  h1: string;
  blocks: string;
  questions: string;
  links: string;
  separate: string;
  cover: string;
  supporting: string;
  current: string;
};

const MAX_PLAN_TASKS = 6;

const pathOf = (url: string): string => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
};

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );

/**
 * Задание для разработчика: каждый developer-owned Client Action, который аудит признал
 * исполнимым, и ничего сверх того. Порядок — порядок плана работ, потому что источник один.
 *
 * Задача без «что делать», «где» или «почему» в бриф не попадает и записывается в
 * `omittedTaskIds`: догадка о том, что делать, хуже её отсутствия — но молчать о том, что
 * задача выпала, нельзя, иначе бриф снова начнёт обещать полноту, которой у него нет.
 */
export function buildDevBrief(
  result: AuditResult,
  layer: ClientActionLayerView,
  t: Translate,
): DevBriefView {
  const developer = layer.actions.filter(
    (action) => action.owner === 'developer' && action.status === 'actionable',
  );
  const omittedTaskIds = developer
    .filter((action) => !isWritable(action))
    .map((action) => action.id);
  const tasks: DevTaskView[] = developer.filter(isWritable).map((action, index) => ({
    id: action.id,
    rank: index + 1,
    title: action.title,
    where:
      action.paths.length === 0
        ? [t('dev.where.site')]
        : action.pathsMore > 0
          ? [...action.paths, `… +${action.pathsMore}`]
          : action.paths,
    problem: action.findingTitles.join(' · '),
    action: action.whatText!,
    check: action.checkText ?? '',
    why: [action.whyText, action.provisionalLabel]
      .filter((part): part is string => part !== null && part !== '')
      .join(' · '),
    source: null,
    plan: metadataPlanOf(action, t),
  }));

  const planTasks = contentPlanTasks(result, t);

  const labels = {
    where: t('dev.task.where'),
    problem: t('dev.task.problem'),
    action: t('dev.task.do'),
    check: t('dev.task.check'),
    why: t('dev.task.why'),
    source: t('dev.task.source'),
  };

  const planLabels: DevPlanLabels = {
    title: t('dev.page_plan.label.title'),
    h1: t('dev.page_plan.label.h1'),
    blocks: t('dev.page_plan.label.blocks'),
    questions: t('dev.page_plan.label.questions'),
    links: t('dev.page_plan.label.links'),
    separate: t('dev.page_plan.label.separate'),
    cover: t('dev.page_plan.label.cover'),
    supporting: t('dev.page_plan.label.supporting'),
    current: t('dev.page_plan.label.current'),
  };

  const selfContained = omittedTaskIds.length === 0;
  return {
    title: t('dev.section.title'),
    description: selfContained
      ? t('dev.section.description')
      : t('dev.section.description_partial'),
    tasks,
    planTasks,
    planSectionTitle: t('dev.plan_section.title'),
    planSectionNote: t('dev.plan_section.note'),
    selfContained,
    omittedTaskIds,
    emptyLabel: t('dev.empty'),
    labels,
    planLabels,
    markdown: toMarkdown(result, tasks, planTasks, labels, planLabels, t, selfContained),
  };
}

/** Три поля, без которых это не задание, а напоминание: что делать, где и почему. */
const isWritable = (action: ClientActionView): boolean =>
  action.whatText !== null && action.whatText !== '' && action.whyText !== '';

/** Title/H1 задачи разработчика печатаются только как готовая строка. */
function metadataPlanOf(action: ClientActionView, t: Translate): DevTaskPlan | null {
  if (action.metadata.length === 0) return null;
  const naming = (field: 'title' | 'h1'): DevTaskNaming | null => {
    const entry = action.metadata.find(
      (row) =>
        row.fieldLabel ===
        t(field === 'title' ? 'dev.page_plan.label.title' : 'dev.page_plan.label.h1'),
    );
    if (entry === undefined || entry.proposed === null) return null;
    return {
      action: 'replace',
      value: entry.proposed,
      current: entry.current,
      note: null,
      text: entry.proposed,
    };
  };
  const title = naming('title');
  const h1 = naming('h1');
  if (title === null && h1 === null) return null;
  return {
    title,
    h1,
    blocks: [],
    questions: [],
    links: [],
    separate: [],
    cover: [],
    supporting: [],
  };
}

/**
 * Работа редактора по конкретным страницам: блоки, вопросы, перелинковка, разведение с
 * соседями. Она стоит отдельным блоком под своим заголовком — это не то, что делает
 * разработчик, и складывать их в один список значило бы снова обещать не ту полноту.
 */
function contentPlanTasks(result: AuditResult, t: Translate): DevTaskView[] {
  const out: DevTaskView[] = [];
  for (const page of result.content.data?.pages ?? []) {
    const plan = page.plan;
    if (plan === null) continue;
    const view = contentPlanOf(plan, t);
    if (!isActionablePlan(view)) continue;
    const missing = page.benchmark?.expectations.filter((topic) => !topic.covered).length ?? null;
    out.push({
      id: `page_plan:${plan.url}`,
      rank: out.length + 1,
      title: fill(t('dev.page_plan.title'), { page: pathOf(plan.url) }),
      where: [pathOf(plan.url)],
      // "Не раскрыто подтем: 0" states a problem the plan does not have.
      problem:
        missing === null || missing === 0
          ? t('dev.page_plan.problem_page_only')
          : fill(t('dev.page_plan.problem'), {
              missing,
              pages: page.benchmark!.pages_measured,
              domains: page.benchmark!.domains,
            }),
      action: t('dev.page_plan.do'),
      check: t('dev.page_plan.check'),
      why: null,
      source: null,
      plan: view,
    });
    if (out.length >= MAX_PLAN_TASKS) break;
  }
  return out;
}

/**
 * Задание существует, только если в нём есть что сделать: дописать блок, ответить на вопрос,
 * развести страницы или раскрыть спрос. «Оставить как есть» задачей не является.
 */
export function isActionablePlan(plan: DevTaskPlan): boolean {
  const renames = [plan.title, plan.h1].some(
    (entry) => entry !== null && entry.action !== 'keep' && entry.text !== '',
  );
  return (
    renames ||
    plan.blocks.length > 0 ||
    plan.questions.length > 0 ||
    plan.separate.length > 0 ||
    plan.cover.length > 0 ||
    plan.supporting.length > 0
  );
}

/**
 * План страницы в словах исполнителя. Title и H1 здесь не печатаются: канонический ответ про
 * заголовки один и живёт в плане работ, а карточка страницы, которая одновременно просит
 * «уточнить Title» и сообщает «Title не менять», — тот самый дефект, ради которого
 * единый слой задач и появился.
 */
export function devTaskPlanOf(plan: PagePlan, t: Translate): DevTaskPlan {
  return contentPlanOf(plan, t);
}

function contentPlanOf(plan: PagePlan, t: Translate): DevTaskPlan {
  return {
    title: null,
    h1: null,
    blocks: plan.blocks_to_add.map((block) => ({
      topic: block.topic,
      evidence: fill(t('dev.page_plan.block_evidence'), {
        present: block.present_on,
        total: block.of,
      }),
    })),
    questions: plan.questions_to_answer.map((question) => question.text),
    links: plan.internal_links.map((link) => ({
      path: pathOf(link.url),
      reason: t(`dev.page_plan.link.${link.reason_code}`, ''),
    })),
    separate: plan.separate_from.map((entry) => ({
      path: pathOf(entry.url),
      reason: fill(t('dev.page_plan.separate_reason'), { cluster: entry.cluster_label }),
    })),
    cover: plan.cover_on_this_page.map((entry) => ({
      cluster: entry.cluster_label,
      query: entry.head_query,
      reason: t(`dev.page_plan.cover.${entry.reason_code}`, ''),
    })),
    supporting: (plan.supporting_content ?? []).map((entry) => ({
      cluster: entry.cluster_label,
      use: t(`dev.page_plan.supporting.${entry.use}`, entry.use),
    })),
  };
}

const namingLine = (label: string, naming: DevTaskNaming, current: string): string =>
  `**${label}:** ${naming.text}` +
  (naming.current === null ? '' : `  \n_${current}: ${naming.current}_`);

/** План страницы в том же Markdown: его можно скопировать и отдать исполнителю целиком. */
function planLines(plan: DevTaskPlan, labels: DevPlanLabels): string[] {
  const lines: string[] = [];
  if (plan.title !== null) lines.push(namingLine(labels.title, plan.title, labels.current), '');
  if (plan.h1 !== null) lines.push(namingLine(labels.h1, plan.h1, labels.current), '');
  if (plan.blocks.length > 0) {
    lines.push(`**${labels.blocks}:**`, '');
    for (const block of plan.blocks) lines.push(`- ${block.topic} — ${block.evidence}`);
    lines.push('');
  }
  if (plan.questions.length > 0) {
    lines.push(`**${labels.questions}:**`, '');
    for (const question of plan.questions) lines.push(`- ${question}`);
    lines.push('');
  }
  if (plan.supporting.length > 0) {
    lines.push(`**${labels.supporting}:**`, '');
    for (const entry of plan.supporting) lines.push(`- «${entry.cluster}» — ${entry.use}`);
    lines.push('');
  }
  if (plan.links.length > 0) {
    lines.push(`**${labels.links}:**`, '');
    for (const link of plan.links) {
      lines.push(`- ${link.path}${link.reason === '' ? '' : ` — ${link.reason}`}`);
    }
    lines.push('');
  }
  if (plan.separate.length > 0) {
    lines.push(`**${labels.separate}:**`, '');
    for (const entry of plan.separate) lines.push(`- ${entry.path} — ${entry.reason}`);
    lines.push('');
  }
  if (plan.cover.length > 0) {
    lines.push(`**${labels.cover}:**`, '');
    for (const entry of plan.cover) {
      lines.push(`- «${entry.cluster}» (${entry.query}) — ${entry.reason}`);
    }
    lines.push('');
  }
  return lines;
}

function toMarkdown(
  result: AuditResult,
  tasks: DevTaskView[],
  planTasks: DevTaskView[],
  labels: DevBriefView['labels'],
  planLabels: DevPlanLabels,
  t: Translate,
  selfContained: boolean,
): string {
  const host = result.target.host;
  const date = (result.metadata.finished_at ?? result.metadata.created_at).slice(0, 10);

  const lines = [
    `# ${fill(t('dev.markdown.title'), { host })}`,
    '',
    fill(t(selfContained ? 'dev.markdown.intro' : 'dev.markdown.intro_partial'), { host, date }),
    '',
  ];

  if (tasks.length === 0 && planTasks.length === 0) {
    lines.push(t('dev.empty'));
    return lines.join('\n');
  }

  const section = (task: DevTaskView, rank: number): void => {
    lines.push(
      `## ${rank}. ${task.title}`,
      '',
      `**${labels.where}:** ${task.where.join(', ')}`,
      '',
    );
    if (task.problem !== '') lines.push(`**${labels.problem}:** ${task.problem}`, '');
    lines.push(`**${labels.action}:** ${task.action}`, '');
    if (task.plan !== null) lines.push(...planLines(task.plan, planLabels));
    if (task.check !== '') lines.push(`**${labels.check}:** ${task.check}`, '');
    if (task.why !== null) lines.push(`**${labels.why}:** ${task.why}`, '');
    if (task.source !== null) lines.push(`**${labels.source}:** ${task.source}`, '');
  };

  tasks.forEach((task, index) => section(task, index + 1));

  if (planTasks.length > 0) {
    lines.push(`# ${t('dev.plan_section.title')}`, '', t('dev.plan_section.note'), '');
    planTasks.forEach((task, index) => section(task, index + 1));
  }

  return lines.join('\n').trimEnd();
}
