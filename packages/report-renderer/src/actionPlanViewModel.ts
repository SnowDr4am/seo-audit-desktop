import type { Translate } from './i18n/index.js';
import type { ClientActionLayerView, ClientActionView } from './clientActionViewModel.js';


export type HygieneItemView = { title: string; whereLabel: string; ownerLabel: string };

/**
 * The plan of work as the page prints it. It is a layout over the normalized client-action
 * layer and nothing else: the order, the horizon and every word of a task were decided once,
 * so the plan, the executive summary and the developer brief cannot disagree about them.
 */
export type ActionGroupView = ClientActionView & {
  /** Only on the collapsed hygiene task: one line per template fix it stands for. */
  items: HygieneItemView[];
};

export type ActionPlanView = {
  available: boolean;
  title: string;
  description: string;
  horizons: { key: 'now' | 'next' | 'later'; label: string; groups: ActionGroupView[] }[];
  /** Tasks admitted as a first step, in plan order. The executive summary reads only these. */
  executiveGroups: ActionGroupView[];
  /** Questions a specialist has to settle before they become work; printed in the appendix. */
  decisions: ActionGroupView[];
  decisionsTitle: string;
  decisionsNote: string;
  horizonLabels: Record<'now' | 'next' | 'later', string>;
  labels: { what: string; where: string; why: string; check: string };
  disclaimer: string;
};

const asGroup = (action: ClientActionView): ActionGroupView => ({ ...action, items: [] });

const itemOf = (member: ClientActionView): HygieneItemView => ({
  title: member.findingTitles[0] ?? member.title,
  whereLabel: member.whereLabel,
  ownerLabel: member.ownerLabel,
});

/**
 * Several «which page answers this demand» tasks are one piece of work for one person; printed
 * one by one they filled pages with the same instruction. They become one task per horizon.
 */
function withBundles(groups: ClientActionView[], t: Translate): ActionGroupView[] {
  const out: ActionGroupView[] = [];
  const bundled = new Map<string, ActionGroupView>();
  for (const action of groups) {
    if (action.bundle === null) {
      out.push(asGroup(action));
      continue;
    }
    const known = bundled.get(action.bundle);
    if (known !== undefined) {
      known.items.push({ ...itemOf(action), title: action.title });
      known.findingIds.push(...action.findingIds);
      continue;
    }
    const group: ActionGroupView = {
      ...action,
      id: `bundle:${action.bundle}:${action.horizon}`,
      title: t(`action_plan.bundle.${action.bundle}.title`),
      whatText: t(`action_plan.bundle.${action.bundle}.what`),
      whereLabel: t(`action_plan.bundle.${action.bundle}.where`),
      whyText: t(`action_plan.bundle.${action.bundle}.why`),
      checkText: t(`action_plan.bundle.${action.bundle}.check`),
      statusLabel: null,
      provisionalLabel: null,
      dependsOnLabel: null,
      landing: null,
      metadata: [],
      scopeLabel: t(`action_plan.bundle.${action.bundle}.scope`),
      kindLabel: t(`client_action.type.landing_clarification`),
      findingTitles: [],
      findingIds: [...action.findingIds],
      executiveEligible: false,
      items: [{ ...itemOf(action), title: action.title }],
    };
    bundled.set(action.bundle, group);
    out.push(group);
  }
  return out;
}

/**
 * Level-9 work does not move positions, and a plan that prints ten such rows looks like ten
 * problems. They become one task at the very end, with the fixes listed under it.
 */
function hygieneGroupOf(members: ClientActionView[], t: Translate): ActionGroupView | null {
  const first = members[0];
  if (first === undefined) return null;
  const owners = [...new Set(members.map((member) => member.ownerLabel))];
  return {
    ...first,
    id: 'hygiene',
    horizon: 'later',
    title: t('action_plan.hygiene.title'),
    whatText: t('action_plan.hygiene.what'),
    whereLabel: t('action_plan.hygiene.where'),
    whyText: t('action_plan.hygiene.why'),
    checkText: null,
    ownerLabel: owners.join(', '),
    statusLabel: null,
    provisionalLabel: null,
    dependsOnLabel: null,
    landing: null,
    metadata: [],
    scopeLabel: t('action_plan.hygiene.scope'),
    kindLabel: t('action_plan.hygiene.kind'),
    findingTitles: [],
    findingIds: members.flatMap((member) => member.findingIds),
    findingCodes: [...new Set(members.flatMap((member) => member.findingCodes))],
    executiveEligible: false,
    items: members.map(itemOf),
  };
}

export function buildActionPlanView(layer: ClientActionLayerView, t: Translate): ActionPlanView {
  const plan = layer.actions.filter((action) => action.placement === 'plan');
  const hygiene = hygieneGroupOf(
    layer.actions.filter((action) => action.placement === 'hygiene'),
    t,
  );
  return {
    available: layer.actions.length > 0,
    title: t('action_plan.title'),
    description: t('action_plan.description'),
    horizons: (['now', 'next', 'later'] as const).map((key) => ({
      key,
      label: t(`analyst.horizon.${key}`),
      groups: [
        ...withBundles(
          plan.filter((action) => action.horizon === key),
          t,
        ),
        ...(key === 'later' && hygiene !== null ? [hygiene] : []),
      ],
    })),
    executiveGroups: plan.filter((action) => action.executiveEligible).map(asGroup),
    decisions: layer.actions.filter((action) => action.placement === 'decision').map(asGroup),
    decisionsTitle: t('action_plan.decisions.title'),
    decisionsNote: t('action_plan.decisions.note'),
    horizonLabels: {
      now: t('analyst.horizon.now'),
      next: t('analyst.horizon.next'),
      later: t('analyst.horizon.later'),
    },
    labels: layer.labels,
    disclaimer: t('action_plan.disclaimer'),
  };
}
