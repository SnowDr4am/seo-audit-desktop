import {
  clientActionsOf,
  isFindingCode,
  isLabOnlyServerTiming,
  remediationFamilyOf,
  seoTierOf,
  type AuditResult,
  type ClientAction,
  type ClientActionStatus,
  type Finding,
} from '@scanner/report-schema';
import type { Translate } from './i18n/index.js';
import { pathOf } from './searchViewModel.js';

const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );

const MAX_PATHS = 5;

/**
 * One task as every client section prints it. There is exactly one of these per normalized
 * `ClientAction`, so the plan of work, the executive summary, the developer brief and the page
 * plan cannot state different things about the same piece of work.
 */
export type ClientActionView = {
  id: string;
  /**
   * The number the plan of work prints, 1-based and without gaps: tasks in «Сейчас», «Далее»,
   * «Позже» order, then the one collapsed hygiene task, then the decisions left to a specialist.
   * Every section that cites a task cites this number, so it must be the printed one.
   */
  order: number;
  horizon: 'now' | 'next' | 'later';
  /** SEO level (`SEO_TIERS`): the first thing the report orders by. */
  tier: number;
  urgent: boolean;
  /** Why an urgent task cannot wait, in one sentence. `null` on a task that can. */
  urgencyText: string | null;
  type: ClientAction['type'];
  /**
   * Where the report prints the task. `hygiene` — level 9, folded into one task at the end of
   * «Позже»; `decision` — a specialist has to choose first, so it is listed apart from the work.
   */
  placement: 'plan' | 'hygiene' | 'decision';
  /**
   * Tasks that are one decision about which page answers which demand. The plan prints them as
   * one task with the page groups under it, and they share its number.
   */
  bundle: 'landing_overlap' | null;
  /** The finding the task is named after: the lowest level, then the most severe. */
  leadCode: string | null;
  /** The edit that closes it, or the task type for work that came from search data. */
  family: string;
  findingCodes: string[];
  status: ClientActionStatus;
  /** Printed only when the task is not something to carry out as written. */
  statusLabel: string | null;
  owner: ClientAction['owner'];
  ownerLabel: string;
  title: string;
  /** Что делать / Где / Почему / Как проверить — the four fields an executor reads. */
  whatText: string | null;
  whereLabel: string;
  whyText: string;
  checkText: string | null;
  paths: string[];
  /** Affected pages beyond `paths`, so a shortened list says how much it left out. */
  pathsMore: number;
  severity: Finding['severity'];
  severityLabel: string;
  kindLabel: string;
  scopeLabel: string;
  findingTitles: string[];
  findingIds: string[];
  /** Named landing decision, when the task is one. */
  landing: {
    preferredPath: string | null;
    secondaryPaths: string[];
    candidatePaths: string[];
    clusterLabel: string;
    /** What has to be checked before a redirect is even considered. */
    redirectChecklist: string[];
  } | null;
  /** The Title/H1 decision of one page, in exactly one state. */
  metadata: {
    fieldLabel: string;
    current: string | null;
    proposed: string | null;
    /** `null` on an actionable change; otherwise why a specialist decides first. */
    reviewNote: string | null;
  }[];
  destructive: boolean;
  /** Stored plan group this task came from, so another section can address the same task. */
  sourceGroupId: string | null;
  /** Set when every finding behind the task is low-confidence or contested. */
  provisionalLabel: string | null;
  /** Work this task waits on, by name. */
  dependsOnLabel: string | null;
  executiveEligible: boolean;
};

export type ClientActionLayerView = {
  actions: ClientActionView[];
  labels: { what: string; where: string; why: string; check: string };
};

const SEVERITY_LABEL = (severity: string, t: Translate): string =>
  t(`severity.${severity}`, severity);

/**
 * The Title the report prints for a finding. A server-response finding measured only under the
 * lab's own emulated round trip is named as the lab reading it is, not as a proven backend
 * defect: the audit never separated the server's time from the 150 ms it added itself.
 */
export function findingTitleOf(finding: Finding, t: Translate): string {
  if (isLabOnlyServerTiming(finding)) {
    const labOnly = t(`finding.${finding.code}.lab_only.title`, '');
    if (labOnly !== '') return labOnly;
  }
  return t(`finding.${finding.code}.title`, finding.code);
}

const pathList = (urls: readonly string[]): string[] => [...new Set(urls.map(pathOf))];

/** Remediation families whose name is wider than the defect any one of their findings states. */
const AMBIGUOUS_FAMILIES: ReadonlySet<string> = new Set([
  'action_group.remediation.image_alt_text',
  'action_group.remediation.open_graph_image',
  'action_group.remediation.internal_link_targets',
  'action_group.remediation.render_content_parity',
  'action_group.remediation.server_side_rendering',
]);

/**
 * Task titles hold data (a path, a cluster) and references (a factor's own label). A parameter
 * named `*_code` is a reference and is looked up; `page` is an address and is shortened to its
 * path, because a task is read next to the code, where the host is already known.
 */
const titleParams = (
  params: Record<string, string | number>,
  t: Translate,
): Record<string, string | number> =>
  Object.fromEntries(
    Object.entries(params).map(([key, value]) => [
      key,
      key.endsWith('_code')
        ? t(String(value), String(value))
        : key === 'page'
          ? pathOf(String(value))
          : value,
    ]),
  );

/**
 * The executor text of a group task: the first finding whose code carries one, in the order the
 * group holds them. Where the crawl found every image already sized, the variant that does not
 * ask for dimensions is preferred.
 */
const devTextOf = (
  findings: Finding[],
  suffix: 'do' | 'check',
  t: Translate,
  imagesSized: boolean,
): string | null => {
  for (const finding of findings) {
    if (suffix === 'do' && isLabOnlyServerTiming(finding)) {
      const diagnostic = t(`dev.${finding.code}.lab_only.do`, '');
      if (diagnostic !== '') return diagnostic;
    }
    const variant = imagesSized ? t(`dev.${finding.code}.images_sized.${suffix}`, '') : '';
    const text = variant !== '' ? variant : t(`dev.${finding.code}.${suffix}`, '');
    if (text !== '') return text;
  }
  if (suffix === 'do') {
    for (const finding of findings) {
      if (finding.recommendation === null) continue;
      const text = t(finding.recommendation.code, '');
      if (text !== '') return text;
    }
  }
  return null;
};

const SEVERITY_RANK: Record<Finding['severity'], number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

const tierOfCode = (code: string): number => (isFindingCode(code) ? seoTierOf(code) : 5);

const HYGIENE_TIER = 9;

/**
 * A task that only names a question — which page keeps a demand, whether a Title may change —
 * is a decision for a specialist, not a line of work; the plan lists it apart so that every
 * numbered task in it can be carried out as written.
 */
const placementOf = (action: ClientAction): ClientActionView['placement'] => {
  if (action.status === 'needs_review' || action.type === 'landing_decision') return 'decision';
  if (action.tier === HYGIENE_TIER) return 'hygiene';
  return 'plan';
};

// A consolidation moves a page and carries its own redirect checklist; it stays a task of its own.
const LANDING_BUNDLE_TYPES: ReadonlySet<string> = new Set([
  'landing_clarification',
  'landing_separation',
]);
const LANDING_BUNDLE_FAMILIES: ReadonlySet<string> = new Set([
  'landing_targeting_clarification',
  'landing_intent_merge',
  'landing_intent_separation',
]);

const HORIZON_RANK: Record<ClientActionView['horizon'], number> = { now: 0, next: 1, later: 2 };

/** Numbers in the order the plan is read; see `ClientActionView.order`. */
function renumbered(views: ClientActionView[]): ClientActionView[] {
  const plan = views
    .map((view, index) => ({ view, index }))
    .filter(({ view }) => view.placement === 'plan')
    .sort(
      (a, b) => HORIZON_RANK[a.view.horizon] - HORIZON_RANK[b.view.horizon] || a.index - b.index,
    )
    .map(({ view }) => view);
  const order = new Map<string, number>();
  const bundles = new Map<string, number>();
  let next = 1;
  for (const view of plan) {
    const bundleKey = view.bundle === null ? null : `${view.bundle}:${view.horizon}`;
    const known = bundleKey === null ? undefined : bundles.get(bundleKey);
    if (known !== undefined) {
      order.set(view.id, known);
      continue;
    }
    order.set(view.id, next);
    if (bundleKey !== null) bundles.set(bundleKey, next);
    next += 1;
  }
  const hygiene = views.filter((view) => view.placement === 'hygiene');
  if (hygiene.length > 0) {
    for (const view of hygiene) order.set(view.id, next);
    next += 1;
  }
  for (const view of views.filter((entry) => entry.placement === 'decision')) {
    order.set(view.id, next);
    next += 1;
  }
  return views
    .map((view) => ({ ...view, order: order.get(view.id) ?? 0 }))
    .sort((a, b) => a.order - b.order);
}

/** Russian count agreement: 1 находка, 2 находки, 5 находок. */
export const pluralRu = (count: number, one: string, few: string, many: string): string => {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} ${one}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} ${few}`;
  return `${count} ${many}`;
};

export const templateWhereLabel = (template: string, pages: number, t: Translate): string =>
  fill(t('action_plan.where.template'), {
    template: /(^|\s)шаблон(?:\s|$)/iu.test(template) ? template : `шаблон ${template}`,
    pages,
  });

export const metadataReviewReasons = (blockerCodes: string[], t: Translate): string => {
  const unique = [
    ...new Set(
      blockerCodes
        .filter((code) => code !== 'no_proposed_wording')
        .map((code) => t(`client_action.blocker.${code}`, t(`dev.page_plan.risk.${code}`, code))),
    ),
  ];
  if (unique.length === 0) return t('client_action.blocker.no_proposed_wording');
  const shown = unique.slice(0, 2).join('; ');
  if (unique.length <= 2) return shown;
  const remaining = unique.length - 2;
  return `${shown}${fill(t('client_action.metadata.review_note_more'), {
    reasons: pluralRu(remaining, 'причина', 'причины', 'причин'),
  })}`;
};

/**
 * Every client section's single source of task text. Codes become words here and nowhere else,
 * so a status can be translated once and be the same word in five places.
 */
export function buildClientActionLayerView(
  result: AuditResult,
  t: Translate,
  /**
   * One name per template for the whole document. Without it the plan of work printed the
   * analyzer's label and the findings table printed the client one, and a reader met the same
   * template under two names (review § 4.5).
   */
  templateLabels: ReadonlyMap<string, string> = new Map(),
): ClientActionLayerView {
  const layer = clientActionsOf(result);
  const findingsById = new Map(result.findings.map((finding) => [finding.id, finding] as const));
  const images = result.technical.data?.images ?? null;
  const imagesSized =
    images !== null && images.pages_checked > 0 && images.without_dimensions === 0;
  const groupLabel = new Map(
    result.action_plan.groups.map(
      (group) =>
        [
          group.id,
          group.template_label === null
            ? t(group.title_code, group.remediation_code)
            : fill(t('action_group.on_template'), {
                title: t(group.title_code, group.remediation_code),
                template: group.template_label,
              }),
        ] as const,
    ),
  );

  const actions = renumbered(
    layer.actions.filter((action) => action.status !== 'withheld').map((action) => view(action, 0)),
  );

  function templateLabelOf(action: ClientAction): string | null {
    const group = result.action_plan.groups.find((entry) => entry.id === action.source_group_id);
    const templateId = group?.template_id ?? null;
    if (templateId !== null) return templateLabels.get(templateId) ?? action.template_label;
    return action.template_label;
  }

  function view(action: ClientAction, position: number): ClientActionView {
    const templateLabel = templateLabelOf(action);
    const findings = action.source_finding_ids
      .map((id) => findingsById.get(id))
      .filter((finding): finding is Finding => finding !== undefined);
    // A task built from findings is named and worded by them; a task built from the semantic
    // layer carries its own codes. `findings.length` is the discriminator, not the stored plan:
    // an audit whose plan never grouped a finding still has to print it as a task.
    const fromFindings = findings.length > 0;
    const paths = pathList(action.urls);
    const shown = paths.slice(0, MAX_PATHS);
    // `urls` is a sample; the count past the shown paths is the pages affected, not the sample.
    const moreCount = Math.max(paths.length, action.affected_pages) - shown.length;

    /**
     * Имя задачи — это дефект, который она чинит. Семейство правок иногда шире одного дефекта:
     * «image_alt_text» покрывает и отсутствующий alt, и повторяющийся, и задача, названная
     * «Атрибуты alt отсутствуют» над находкой «Повторяющийся alt», описывает не ту проблему.
     * Где у задачи одна находка, её собственное название точнее названия семейства.
     */
    const singleCode = new Set(findings.map((finding) => finding.code));
    const baseTitle =
      singleCode.size === 1 && AMBIGUOUS_FAMILIES.has(action.title_code)
        ? findingTitleOf(findings[0]!, t)
        : fill(t(action.title_code, action.title_code), titleParams(action.title_params, t));
    const title =
      templateLabel === null
        ? baseTitle
        : fill(t('action_group.on_template'), { title: baseTitle, template: templateLabel });

    const findingsLabel = pluralRu(
      findings.length,
      t('action_plan.finding.one'),
      t('action_plan.finding.few'),
      t('action_plan.finding.many'),
    );

    const landing =
      action.landing === null
        ? null
        : {
            preferredPath:
              action.landing.preferred_url === null ? null : pathOf(action.landing.preferred_url),
            secondaryPaths: action.landing.secondary_urls.map(pathOf),
            candidatePaths: action.landing.candidate_urls.map(pathOf),
            clusterLabel: action.landing.cluster_labels.join(', '),
            redirectChecklist:
              action.landing.preferred_url === null
                ? []
                : (t('client_action.landing.redirect.checklist') as string).split('\n'),
          };

    const metadata = action.metadata.map((entry) => ({
      fieldLabel:
        entry.field === 'title' ? t('dev.page_plan.label.title') : t('dev.page_plan.label.h1'),
      current: entry.current,
      proposed: entry.proposed,
      reviewNote:
        entry.proposed !== null
          ? null
          : fill(t('client_action.metadata.review_note'), {
              clusters: entry.clusters.map((label) => `«${label}»`).join(', ') || '—',
              // «No ready wording» is what the whole list means; several codes also read as
              // the same sentence once translated, and a repeated reason is noise. Beyond that,
              // six near-synonymous clauses read as a wall of text — the two leading reasons say
              // enough for a specialist, and the rest collapse into an explicit count.
              reasons: metadataReviewReasons(entry.blocker_codes, t),
            }),
    }));

    const whatText = fromFindings
      ? devTextOf(findings, 'do', t, imagesSized)
      : fill(t(action.action_code, ''), action.action_params) || null;
    const checkText = fromFindings
      ? devTextOf(findings, 'check', t, imagesSized)
      : action.verification_code === null
        ? null
        : t(action.verification_code, '') || null;

    const whereLabel =
      action.scope_kind === 'site_wide'
        ? t('action_plan.where.site_wide')
        : action.scope_kind === 'template' && templateLabel !== null
          ? templateWhereLabel(templateLabel, action.affected_pages, t)
          : shown.length === 0
            ? t('action_plan.where.site_wide')
            : fill(t('action_plan.where.pages'), {
                paths: moreCount > 0 ? `${shown.join(', ')} … +${moreCount}` : shown.join(', '),
              });

    const affectedPages = action.affected_pages;
    const lead =
      [...findings].sort(
        (a, b) =>
          tierOfCode(a.code) - tierOfCode(b.code) ||
          SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
      )[0] ?? null;
    const urgencyText =
      action.urgency_reason === null ? '' : t(`client_action.urgency.${action.urgency_reason}`, '');
    const basisText = fromFindings
      ? fill(t('action_plan.why'), {
          severity: SEVERITY_LABEL(action.severity, t),
          findings: findingsLabel,
          pages: affectedPages,
        })
      : fill(t('client_action.why.evidence'), {
          evidence: [
            ...new Set(
              action.evidence.map((entry) => {
                const label = t(`client_action.evidence.${entry.code}`, entry.code);
                const ratio = /^(\d+)\/(\d+)$/.exec(entry.detail ?? '');
                if (ratio !== null && label.includes('{present}')) {
                  return fill(label, { present: ratio[1]!, total: ratio[2]! });
                }
                // A detail is printed only where it is a number the reader can use; the
                // reason codes behind a verdict are the analyzer's vocabulary, not the
                // report's, and the label already says what they mean.
                return entry.detail === null || Number.isNaN(Number(entry.detail))
                  ? label
                  : `${label} — ${entry.detail}`;
              }),
            ),
          ].join('; '),
        });
    const whyText = urgencyText === '' ? basisText : `${urgencyText} ${basisText}`;

    return {
      id: action.id,
      order: position,
      horizon: action.horizon,
      tier: action.tier,
      urgent: action.urgent,
      urgencyText: urgencyText === '' ? null : urgencyText,
      type: action.type,
      placement: placementOf(action),
      bundle:
        LANDING_BUNDLE_TYPES.has(action.type) ||
        (lead !== null &&
          isFindingCode(lead.code) &&
          LANDING_BUNDLE_FAMILIES.has(remediationFamilyOf(lead.code)))
          ? 'landing_overlap'
          : null,
      leadCode: lead?.code ?? null,
      family:
        lead !== null && isFindingCode(lead.code)
          ? remediationFamilyOf(lead.code)
          : `type:${action.type}`,
      findingCodes: [...new Set(findings.map((finding) => finding.code))],
      status: action.status,
      statusLabel:
        action.status === 'actionable' ? null : t(`client_action.status.${action.status}`),
      owner: action.owner,
      ownerLabel: t(`client_action.owner.${action.owner}`),
      title,
      whatText,
      whereLabel,
      whyText,
      checkText,
      paths: shown,
      pathsMore: Math.max(0, moreCount),
      severity: action.severity,
      severityLabel: SEVERITY_LABEL(action.severity, t),
      kindLabel: t(`client_action.type.${action.type}`, t('action_group.kind.page')),
      scopeLabel: fromFindings
        ? fill(t('action_plan.scope.other_plural'), {
            findings: findingsLabel,
            pages: affectedPages,
          })
        : t(`client_action.type.${action.type}`, ''),
      findingTitles: [...new Set(findings.map((finding) => findingTitleOf(finding, t)))],
      findingIds: action.source_finding_ids,
      landing,
      metadata,
      destructive: action.destructive,
      sourceGroupId: action.source_group_id,
      provisionalLabel: action.admission === 'provisional' ? t('action_plan.provisional') : null,
      dependsOnLabel:
        action.depends_on_group_ids.length === 0
          ? null
          : fill(t('action_plan.depends_on'), {
              groups: action.depends_on_group_ids.map((id) => groupLabel.get(id) ?? id).join(', '),
            }),
      executiveEligible:
        action.status === 'actionable' &&
        action.relevance === 'ranking' &&
        action.severity !== 'info' &&
        action.severity !== 'low',
    };
  }

  return {
    actions,
    labels: {
      what: t('action_plan.label.what'),
      where: t('action_plan.label.where'),
      why: t('action_plan.label.why'),
      check: t('action_plan.label.check'),
    },
  };
}
