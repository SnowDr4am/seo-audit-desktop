import {
  INDEX_BLOCKING_CODES,
  PREREQUISITE_FAMILIES,
  hasFieldEvidence,
  isFindingCode,
  remediationFamilyOf,
  seoHorizonOf,
  seoTierOf,
  tierOfFindings,
  type ActionGroup,
  type ActionPlan,
  type AnalystPriority,
  type Finding,
  type TemplateCluster,
} from '@scanner/report-schema';

/**
 * `@3` admits a group only with a finding behind it. An analyst priority no finding answers is
 * a model's suggestion about work the audit did not measure; it stays in the analysis and never
 * becomes a task of its own — "0 findings · 0 pages" in the plan was one of those.
 */
const ACTION_PLAN_VERSION = 'action_plan@3';

const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3, info: 4 } as const;
type Severity = keyof typeof SEVERITY_ORDER;

const HORIZON_ORDER = { now: 0, next: 1, later: 2 } as const;

/** R4. The three families the SERP intent layer produces; they never block one another. */
const LANDING_INTENT_FAMILIES: ReadonlySet<string> = new Set([
  'landing_intent_merge',
  'landing_intent_separation',
  'landing_targeting_clarification',
]);

const EFFORT_OF_SIZE = { S: 'low', M: 'medium', L: 'high' } as const;
const EFFORT_ORDER = { low: 0, medium: 1, high: 2 } as const;

type Draft = {
  key: string;
  kind: ActionGroup['kind'];
  templateId: string | null;
  who: ActionGroup['who'];
  remediation: string;
  findings: Finding[];
  priorities: AnalystPriority[];
  urls: Set<string>;
};

/** Every URL one finding actually names, sample and per-template breakdown alike. */
const urlsOf = (finding: Finding): string[] => [
  ...finding.scope.affected.sample_urls,
  ...finding.template_breakdown.flatMap((row) => row.sample_urls),
];

/**
 * R13. The plan of work, grouped deterministically over what the audit already measured.
 *
 * The unit is the *edit*, not the finding: seven findings that all sit on `/preset/*` and are
 * all fixed by one change to that template are one task, and the plan says so. The key is
 * where the edit lands (`finding.scope.template_id`, else the page, else the site), who makes
 * it (`effort.who`) and which edit it is (`REMEDIATION_FAMILIES`): a developer's template
 * change and a copywriter's rewrite are two jobs on one template, and so are an hreflang set
 * and image dimensions made by the same developer.
 *
 * A finding belongs to exactly one group: the strongest key it has (template, then page, then
 * site). Nothing is counted twice, and `ungrouped_findings` is always 0 by construction —
 * it exists so a future rule that deliberately drops a finding has somewhere honest to say so.
 *
 * Ordering is a total, reproducible key. It is not a promise: the plan says what to do first
 * and why that order, and states nothing about what the traffic will do.
 */
export function buildActionPlan(input: {
  findings: Finding[];
  templates: TemplateCluster[];
  priorities: AnalystPriority[];
}): { plan: ActionPlan; priorities: AnalystPriority[] } {
  const labelOf = new Map(
    input.templates.map((template) => [template.template_id, template.label] as const),
  );

  const drafts = new Map<string, Draft>();
  for (const finding of input.findings) {
    const who = finding.effort.who;
    const templateId = templateKeyOf(finding);
    const kind: ActionGroup['kind'] =
      templateId !== null ? 'template' : finding.scope.type === 'url' ? 'page' : 'site';
    const anchor =
      templateId !== null
        ? templateId
        : kind === 'page'
          ? (finding.scope.affected.sample_urls[0] ?? finding.id)
          : finding.section;
    // The edit is part of the key. Without it a template's hreflang set, its `robots.txt`
    // rule and its images without dimensions collapsed into one task called "Правка
    // шаблона" — three files, one checkbox, and no way for the person holding it to say
    // what "done" means.
    const remediation = isFindingCode(finding.code)
      ? remediationFamilyOf(finding.code)
      : 'unspecified';
    const key = `${kind}:${anchor}:${who}:${remediation}`;

    const draft = drafts.get(key) ?? {
      key,
      kind,
      templateId,
      who,
      remediation,
      findings: [],
      priorities: [],
      urls: new Set<string>(),
    };
    draft.findings.push(finding);
    for (const url of finding.scope.affected.sample_urls) draft.urls.add(url);
    for (const row of finding.template_breakdown) {
      for (const url of row.sample_urls) draft.urls.add(url);
    }
    drafts.set(key, draft);
  }

  /**
   * A priority joins the group its own evidence points at. Only `finding` and `url` refs are
   * used: a priority that cites a cluster is talking about demand, not about an edit, and
   * folding it into a template group on that basis would attach it to work it never named.
   */
  for (const priority of [...input.priorities].sort((a, b) => a.rank - b.rank)) {
    const findingRefs = new Set(
      priority.evidence_refs.filter((ref) => ref.kind === 'finding').map((ref) => ref.ref),
    );
    const urlRefs = new Set([
      ...priority.affected_urls,
      ...priority.evidence_refs.filter((ref) => ref.kind === 'url').map((ref) => ref.ref),
    ]);

    let best: { draft: Draft; score: number } | null = null;
    for (const draft of [...drafts.values()].sort((a, b) => (a.key < b.key ? -1 : 1))) {
      const byFinding = draft.findings.filter((finding) => findingRefs.has(finding.id)).length;
      const byUrl = [...draft.urls].filter((url) => urlRefs.has(url)).length;
      const score = byFinding * 10 + byUrl;
      if (score === 0) continue;
      if (best === null || score > best.score) best = { draft, score };
    }
    if (best !== null) best.draft.priorities.push(priority);
  }

  const groups = [...drafts.values()]
    .filter((draft) => draft.findings.length > 0)
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map((draft, index) => toGroup(draft, index, labelOf));

  linkDependencies(groups, drafts);
  pullBlockersForward(groups);
  order(groups);

  const grouped = new Set(groups.flatMap((group) => group.finding_ids));
  const byGroup = new Map<string, string>();
  for (const group of groups) {
    for (const rank of group.priority_ranks) byGroup.set(String(rank), group.id);
  }

  return {
    plan: {
      version: ACTION_PLAN_VERSION,
      groups,
      ungrouped_findings: input.findings.filter((finding) => !grouped.has(finding.id)).length,
    },
    priorities: input.priorities.map((priority) => ({
      ...priority,
      group_id: byGroup.get(String(priority.rank)) ?? null,
    })),
  };
}

/**
 * The template one edit would fix. A finding is a template edit when the schema already says
 * so — a dominant template on the scope, or a breakdown with exactly one systemic template.
 * Anything else is a page or a site setting, and calling it a template edit would promise
 * that one change fixes pages it was never measured on.
 */
function templateKeyOf(finding: Finding): string | null {
  if (finding.scope.template_id !== undefined) return finding.scope.template_id;
  const systemic = finding.template_breakdown.filter((row) => row.kind === 'systemic');
  return systemic.length === 1 ? systemic[0]!.template_id : null;
}

function toGroup(draft: Draft, index: number, labelOf: Map<string, string>): ActionGroup {
  const severities = draft.findings.map((finding) => finding.severity as Severity);
  const severity: Severity =
    severities.length === 0
      ? 'info'
      : severities.sort((a, b) => SEVERITY_ORDER[a] - SEVERITY_ORDER[b])[0]!;

  // The effort of the edit, not the sum of its findings: one template change is one change
  // however many rules it satisfies. The largest single piece of work sets the size.
  const sizes = draft.findings.map((finding) => EFFORT_OF_SIZE[finding.effort.size]);
  const fromPriorities = draft.priorities.map((priority) => priority.effort);
  const effort =
    [...sizes, ...fromPriorities].sort((a, b) => EFFORT_ORDER[b] - EFFORT_ORDER[a])[0] ?? 'medium';

  const confidences = draft.findings.map((finding) => finding.confidence);
  const confidence = confidences.includes('low')
    ? 'low'
    : confidences.includes('medium')
      ? 'medium'
      : 'high';

  const firm = draft.findings.filter(
    (finding) =>
      finding.confidence !== 'low' && !finding.inferences.some((inference) => inference.contested),
  );
  const evidenceCount = new Set(
    draft.findings.flatMap((finding) => [
      ...finding.evidence_ids,
      ...finding.facts.flatMap((fact) => fact.evidence_ids),
    ]),
  ).size;
  const scopeKind: ActionGroup['scope_kind'] =
    draft.kind === 'template' ? 'template' : draft.urls.size > 0 ? 'pages' : 'site_wide';
  const admission: ActionGroup['admission'] = firm.length > 0 ? 'confirmed' : 'provisional';
  // The same rule the printed plan uses, so the stored plan and the report agree on the week.
  const horizon = seoHorizonOf(
    {
      tier: tierOfFindings(draft.findings),
      status: evidenceCount === 0 ? 'needs_review' : 'actionable',
      confidence,
    },
    draft.findings.some((finding) => hasFieldEvidence(finding)),
  );

  return {
    id: `ag_${String(index + 1).padStart(2, '0')}`,
    kind: draft.kind,
    template_id: draft.templateId,
    template_label: draft.templateId === null ? null : (labelOf.get(draft.templateId) ?? null),
    title_code:
      draft.kind === 'analyst'
        ? 'action_group.analyst'
        : `action_group.remediation.${draft.remediation}`,
    remediation_code: draft.remediation,
    who: draft.who,
    finding_ids: draft.findings.map((finding) => finding.id).sort(),
    finding_codes: [...new Set(draft.findings.map((finding) => finding.code))].sort(),
    priority_ranks: draft.priorities.map((priority) => priority.rank).sort((a, b) => a - b),
    root_cause_ids: [
      ...new Set(draft.priorities.flatMap((priority) => priority.root_cause_ids)),
    ].sort(),
    affected_urls: [...draft.urls].sort().slice(0, 20),
    // The URLs a finding carries are a sample; the count is the measurement. The widest
    // single finding sets the reach of the edit — summing them would count one page once per
    // rule it breaks.
    affected_pages: Math.max(
      draft.urls.size,
      ...draft.findings.map((finding) => finding.scope.affected.count),
      0,
    ),
    severity,
    combined_effort: effort,
    horizon,
    confidence,
    order: 0,
    order_reason_codes: [],
    depends_on: [],
    scope_kind: scopeKind,
    evidence_count: evidenceCount,
    admission,
    // A first step must stand on measured evidence, name where it lands and be worth the
    // reader's first hour: an info-level observation or a contested reading is not one.
    executive_eligible:
      admission === 'confirmed' && evidenceCount > 0 && severity !== 'info' && severity !== 'low',
  };
}

/**
 * What has to happen first. A dependency is carried only when something the audit holds
 * supports it; everything else is merely an order.
 *
 * The analyst's `dependencies` are a model's claim, and a priority joins a group by its
 * evidence, so a claim made about two priorities used to become a claim about whatever groups
 * they landed in — "image dimensions before the Title" on one template. It is now kept only
 * when the analyst ties the two to one named root cause, or when the work waited on is an edit
 * that decides whether the page is served and indexed at all (`PREREQUISITE_FAMILIES`) and
 * both touch the same pages.
 *
 * The one structural rule the audit derives itself is narrow on purpose: a page that cannot
 * enter the index at all is not a page worth rewriting, so content work waits for the
 * indexing work **on the very URLs it names** — the codes named one by one
 * (`INDEX_BLOCKING_CODES`), the overlap measured between the findings themselves, never
 * between the groups' merged URL lists. Where nothing supports a dependency, two tasks simply
 * have an order — by horizon, severity and reach — and the plan claims none between them.
 */
function linkDependencies(groups: ActionGroup[], drafts: Map<string, Draft>): void {
  const byId = new Map(groups.map((group) => [group.id, group] as const));
  const groupOfRank = new Map<number, string>();
  for (const group of groups) {
    for (const rank of group.priority_ranks) groupOfRank.set(rank, group.id);
  }

  const draftList = [...drafts.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  const draftOfGroup = new Map<string, Draft>();
  draftList.forEach((draft, index) => draftOfGroup.set(groups[index]!.id, draft));

  const priorityOfRank = new Map(
    draftList.flatMap((draft) => draft.priorities).map((priority) => [priority.rank, priority]),
  );

  /** The pages an edit lands on: its findings' URLs, its priorities' URLs, its template. */
  const scopeOf = (group: ActionGroup): Set<string> => {
    const draft = draftOfGroup.get(group.id)!;
    return new Set([
      ...draft.findings.flatMap((finding) => urlsOf(finding)),
      ...draft.priorities.flatMap((priority) => priority.affected_urls),
      ...(group.kind === 'template' && group.template_id !== null
        ? [`template:${group.template_id}`]
        : []),
    ]);
  };
  const overlaps = (a: ActionGroup, b: ActionGroup): boolean => {
    const right = scopeOf(b);
    return [...scopeOf(a)].some((entry) => right.has(entry));
  };
  const isPrerequisite = (group: ActionGroup): boolean =>
    PREREQUISITE_FAMILIES.has(draftOfGroup.get(group.id)!.remediation);

  for (const group of groups) {
    for (const priority of draftOfGroup.get(group.id)!.priorities) {
      for (const dependency of priority.dependencies) {
        const rank = Number(dependency);
        if (Number.isFinite(rank)) {
          const target = groupOfRank.get(rank);
          const blocker = priorityOfRank.get(rank);
          if (target === undefined || target === group.id || blocker === undefined) continue;
          const sharedCause = priority.root_cause_ids.some((id) =>
            blocker.root_cause_ids.includes(id),
          );
          const targetGroup = byId.get(target)!;
          if (!sharedCause && !(isPrerequisite(targetGroup) && overlaps(group, targetGroup))) {
            continue;
          }
          if (!group.depends_on.includes(target)) group.depends_on.push(target);
          continue;
        }
        // A root-cause id: the work waited on is wherever the analyst addresses that cause.
        for (const target of groups) {
          if (target.id === group.id || !target.root_cause_ids.includes(dependency)) continue;
          if (!group.depends_on.includes(target.id)) group.depends_on.push(target.id);
        }
      }
    }
  }

  /** The URLs a group's *index-blocking* findings actually name — not the group's whole reach. */
  const blockedUrlsOf = (group: ActionGroup): Set<string> => {
    const draft = draftOfGroup.get(group.id);
    if (draft === undefined) return new Set();
    return new Set(
      draft.findings
        .filter((finding) => INDEX_BLOCKING_CODES.has(finding.code))
        .flatMap((finding) => urlsOf(finding)),
    );
  };

  const blockers = groups
    .map((group) => ({ group, urls: blockedUrlsOf(group) }))
    .filter((entry) => entry.urls.size > 0);

  for (const group of groups) {
    if (group.who !== 'content') continue;
    const draft = draftOfGroup.get(group.id);
    if (draft === undefined) continue;
    const contentUrls = new Set(draft.findings.flatMap((finding) => urlsOf(finding)));
    if (contentUrls.size === 0) continue;

    for (const blocker of blockers) {
      if (blocker.group.id === group.id) continue;
      const shared = [...contentUrls].some((url) => blocker.urls.has(url));
      if (!shared) continue;
      if (!group.depends_on.includes(blocker.group.id)) group.depends_on.push(blocker.group.id);
      if (!group.order_reason_codes.includes('blocked_until_indexable')) {
        group.order_reason_codes.push('blocked_until_indexable');
      }
      if (!blocker.group.order_reason_codes.includes('unblocks_group')) {
        blocker.group.order_reason_codes.push('unblocks_group');
      }
    }
  }

  /**
   * R4. The second structural rule, and as narrow as the first. Merging two landings decides
   * *which page survives*; rewriting a page before that decision is made is work that may be
   * thrown away with the page. So content work waits for the landing decision on the very URLs
   * that decision names — and only for `landing_intent_merge`, the one family that removes a
   * page. `landing_intent_separation` adds one and `landing_targeting_clarification` moves
   * nothing, so neither blocks anything.
   *
   * The three R4 groups never wait on each other: they are alternative answers to the same
   * question about the same pages, and a dependency between them would be a cycle wearing an
   * order.
   */
  const landingDecisions = groups
    .map((group) => ({
      group,
      urls: new Set(
        (draftOfGroup.get(group.id)?.findings ?? [])
          .filter((finding) => finding.code === 'SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS')
          .flatMap((finding) => urlsOf(finding)),
      ),
    }))
    .filter((entry) => entry.urls.size > 0);

  for (const group of groups) {
    if (group.who !== 'content') continue;
    if (LANDING_INTENT_FAMILIES.has(group.remediation_code)) continue;
    const draft = draftOfGroup.get(group.id);
    if (draft === undefined) continue;
    const contentUrls = new Set(draft.findings.flatMap((finding) => urlsOf(finding)));
    if (contentUrls.size === 0) continue;

    for (const decision of landingDecisions) {
      if (decision.group.id === group.id) continue;
      if (![...contentUrls].some((url) => decision.urls.has(url))) continue;
      if (!group.depends_on.includes(decision.group.id)) group.depends_on.push(decision.group.id);
      if (!group.order_reason_codes.includes('waits_for_landing_decision')) {
        group.order_reason_codes.push('waits_for_landing_decision');
      }
      if (!decision.group.order_reason_codes.includes('unblocks_group')) {
        decision.group.order_reason_codes.push('unblocks_group');
      }
    }
  }

  for (const group of groups) {
    group.depends_on = [...new Set(group.depends_on)].filter((id) => byId.has(id)).sort();
  }
}

/**
 * A blocker cannot be scheduled later than the work it blocks. Without this a group could
 * read "Далее" while the task waiting on it read "Сейчас" — two statements about the same
 * week that contradict each other. Iterated to a fixed point over a graph that is already
 * acyclic in practice, and bounded by the group count so a cycle cannot spin here.
 */
function pullBlockersForward(groups: ActionGroup[]): void {
  const byId = new Map(groups.map((group) => [group.id, group] as const));
  for (let pass = 0; pass < groups.length; pass += 1) {
    let moved = false;
    for (const group of groups) {
      for (const id of group.depends_on) {
        const blocker = byId.get(id);
        if (blocker === undefined) continue;
        if (HORIZON_ORDER[blocker.horizon] <= HORIZON_ORDER[group.horizon]) continue;
        blocker.horizon = group.horizon;
        if (!blocker.order_reason_codes.includes('pulled_forward_as_blocker')) {
          blocker.order_reason_codes.push('pulled_forward_as_blocker');
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
}

const tierOfCodes = (codes: readonly string[]): number => {
  const known = codes.filter(isFindingCode);
  return known.length === 0 ? 5 : Math.min(...known.map(seoTierOf));
};

/**
 * A total order, so two runs over the same audit produce the same plan. Dependencies come
 * first — a group that unblocks another cannot follow it — and the rest is the SEO level,
 * severity, then how
 * much of the site the edit touches, then the cheaper work, then the id.
 */
function order(groups: ActionGroup[]): void {
  const rank = (group: ActionGroup): number[] => [
    HORIZON_ORDER[group.horizon],
    tierOfCodes(group.finding_codes),
    SEVERITY_ORDER[group.severity],
    -group.affected_pages,
    EFFORT_ORDER[group.combined_effort],
    group.priority_ranks[0] ?? Number.MAX_SAFE_INTEGER,
  ];

  const sorted = [...groups].sort((a, b) => {
    const left = rank(a);
    const right = rank(b);
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) return left[index]! - right[index]!;
    }
    return a.id < b.id ? -1 : 1;
  });

  // Dependencies win over the ranking key: a stable topological pass over an order that is
  // already total, so the result stays reproducible whatever the dependency graph looks like.
  const placed: ActionGroup[] = [];
  const pending = [...sorted];
  const done = new Set<string>();
  while (pending.length > 0) {
    const readyIndex = pending.findIndex((group) =>
      group.depends_on.every((id) => done.has(id) || !pending.some((other) => other.id === id)),
    );
    // A cycle can only come from the analyst's own dependency list; the plan takes the
    // highest-ranked member of it rather than refusing to print an order at all.
    const index = readyIndex === -1 ? 0 : readyIndex;
    const group = pending.splice(index, 1)[0]!;
    if (readyIndex === -1 && !group.order_reason_codes.includes('dependency_cycle_broken')) {
      group.order_reason_codes.push('dependency_cycle_broken');
    }
    done.add(group.id);
    placed.push(group);
  }

  placed.forEach((group, index) => {
    group.order = index + 1;
    if (group.depends_on.length > 0 && !group.order_reason_codes.includes('depends_on_group')) {
      group.order_reason_codes.push('depends_on_group');
    }
    if (group.root_cause_ids.length > 0) group.order_reason_codes.push('root_cause_named');
    if (group.priority_ranks.length > 0) group.order_reason_codes.push('analyst_rank');
    if (group.severity === 'critical' || group.severity === 'high') {
      group.order_reason_codes.push('high_severity');
    }
    if (group.kind === 'template' && group.affected_pages > 1) {
      group.order_reason_codes.push('one_edit_many_pages');
    }
    group.order_reason_codes = [...new Set(group.order_reason_codes)].sort();
  });

  groups.splice(0, groups.length, ...placed);
}
