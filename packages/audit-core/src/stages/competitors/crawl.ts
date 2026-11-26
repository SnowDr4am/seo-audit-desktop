import {
  buildPageProfile,
  classifySerpResult,
  domainSubjectCompatibility,
  extractFromHtml,
  isReadableProfile,
  pageEvidenceOf,
  profileSubjectText,
  resolveDomainVerdict,
  selectCompetitorUrls,
  unreadableProfile,
  type DomainSubjectEvidence,
  type ResultFormSupport,
} from '@scanner/analyzers';
import { crawlDelayMs, fetchRawPage, fetchRobots, robotsVerdict } from '@scanner/crawler';
import type { RobotsDocument } from '@scanner/crawler';
import type {
  CompetitorCandidate,
  CompetitorPageProfile,
  SerpResultClassification,
  Warning,
} from '@scanner/report-schema';
import { AppError, type PageRendererPort } from '@scanner/shared';
import { competitiveCeiling, type CompetitorPageRole, type SerpResultKind } from '@scanner/config';
import { USER_AGENT_TOKEN } from '../technical.js';
import type { Stage, StageContext } from '../../stage.js';
import type { CompetitorContext } from './context.js';

export type CompetitorCrawlInput = {
  candidates: CompetitorCandidate[];
  classifications: SerpResultClassification[];
  serpText: Map<string, string>;
};

export type CompetitorCrawlDeps = {
  /**
   * The same browser the site crawl already opened. `null` simply removes the rescue path:
   * a page that is empty without JavaScript then stays `render_required` instead of being
   * called a non-product (CP4 calibration § 3).
   */
  renderer: PageRendererPort | null;
};

export type CompetitorCrawlOutput = {
  candidates: CompetitorCandidate[];
  profiles: CompetitorPageProfile[];
  /** Classifications re-decided with the page's own markup, replacing the SERP-only verdict. */
  classifications: SerpResultClassification[];
  pagesFetched: number;
  pagesFailed: number;
  renderedProbes: number;
  stoppedBy: string[];
  collectedAt: string | null;
};

const sleep = (ms: number): Promise<void> =>
  ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms));

/** Kinds a page may turn out to be and still be worth comparing against a product page. */
const PRODUCT_KINDS = new Set<SerpResultKind>(['product_business', 'platform_tool']);

/**
 * Kinds that genuinely contradict "this is a product": the page was read, and what it says
 * it is rules out the verdict the snippet suggested. `unknown` is deliberately absent — a
 * page that said too little is not a page that said no (CP4 calibration § 4).
 */
const CONTRADICTING_KINDS = new Set<SerpResultKind>([
  'content',
  'media',
  'forum_ugc',
  'dictionary_reference',
  'aggregator_marketplace',
  'search_engine_owned',
]);

const CONTENT_KINDS = new Set<SerpResultKind>([
  'content',
  'media',
  'forum_ugc',
  'dictionary_reference',
]);

type ReadOutcome = {
  profile: CompetitorPageProfile;
  /** `confirmed` here means only "we read enough of it"; the kind is decided separately. */
  state: 'read' | 'inaccessible' | 'render_required';
  rendered: boolean;
};

/**
 * COMPETITOR_CRAWL. Downloads a bounded set of pages from the qualified competitors through
 * the same `safeFetch` pipeline the site crawl uses — scheme allow-list, private-address
 * blocking, DNS pinning, redirect revalidation, timeouts and size limits all apply, because
 * there is exactly one way out to the network in this codebase (CP4 § 5).
 *
 * The calibration pass added two things it does on top of downloading: it reads the domain's
 * own front page before calling anyone a *business* competitor, and it renders a page that
 * came back empty rather than concluding from the emptiness (CP4 calibration § 1, § 3).
 */
export function createCompetitorCrawlStage(
  competitors: CompetitorContext,
  deps: CompetitorCrawlDeps = { renderer: null },
): Stage<CompetitorCrawlInput, CompetitorCrawlOutput> {
  return {
    id: 'COMPETITOR_CRAWL',
    required: false,
    labelCode: 'stage.competitor_crawl',
    async run(ctx: StageContext, input: CompetitorCrawlInput) {
      const qualified = input.candidates.filter((candidate) => candidate.qualified);

      const byStrength = (a: CompetitorCandidate, b: CompetitorCandidate): number => {
        // Probe budget goes to the domains whose SERP evidence is strongest first: repeated
        // presence across confirmed clusters and a subject that matches the audited site
        // (CP4 calibration § 7).
        const relevance = (candidate: CompetitorCandidate): number =>
          (candidate.signals.some((signal) => signal.code === 'subject_overlap') ? 1 : 0) +
          (candidate.signals.some((signal) => signal.code === 'multi_cluster_presence') ? 1 : 0);
        return (
          relevance(b) - relevance(a) ||
          b.score - a.score ||
          b.visibility_proxy - a.visibility_proxy
        );
      };

      /**
       * Product domains that qualified but did not fit the comparison budget. They are the
       * first to take a slot freed by a competitor whose page turned out to be an article or
       * that refused the request: the ceiling counts competitors actually compared, not
       * attempts (CP4 § 4).
       */
      const reserves = input.candidates
        .filter((candidate) => candidate.skip_reason === 'qualified_budget')
        .sort(byStrength);

      /**
       * Domains the SERP could not classify that still ranked well and repeatedly. A result
       * page shows a product landing and a brand page identically when the snippet leads
       * with an action rather than a price, so each of these gets exactly one request; only
       * a page that turns out to be a product is promoted and crawled further (CP4 § 3).
       */
      /**
       * Blockers that settle the question without a request. Everything else — an intent we
       * could not read as commercial, a subject overlap we could not measure — is a reason to
       * look, not a reason to conclude (CP4 calibration § 4, § 7).
       */
      const isSettled = (code: string): boolean =>
        code.startsWith('non_product_result_kind') ||
        code.startsWith('content_result_kind') ||
        code === 'single_appearance' ||
        code === 'page_signals_contradict' ||
        code === 'page_inaccessible';

      const probes = input.candidates
        .filter((candidate) => !candidate.qualified)
        .filter(
          (candidate) => candidate.kind === 'unknown' || candidate.kind.endsWith('_competitor'),
        )
        .filter((candidate) => !candidate.blockers.some(isSettled))
        .sort(byStrength);

      // One request each, and no more of them than the probe budget allows in total.
      const extra = [...reserves, ...probes].slice(0, competitors.budget.maxProbeDomains);

      if (qualified.length === 0 && extra.length === 0) {
        return { status: 'skipped', reasonCode: 'no_qualified_competitors' };
      }

      const warnings: Warning[] = [];
      const stoppedBy: string[] = [];
      const profiles: CompetitorPageProfile[] = [];
      const updated = new Map(
        input.candidates.map((candidate) => [candidate.domain, { ...candidate }]),
      );
      const classifications = [...input.classifications];

      const deadline = Date.now() + competitors.budget.wallClockMs;
      let pagesFetched = 0;
      let pagesFailed = 0;
      let renderedProbes = 0;
      let collectedAt: string | null = null;

      const robotsCache = new Map<string, RobotsDocument>();

      type FetchOutcome =
        | { ok: true; html: string; status: number; finalUrl: string; fetchedAt: string }
        | { ok: false; code: string; status: number | null };

      const fetchDocument = async (url: string): Promise<FetchOutcome> => {
        try {
          const response = await fetchRawPage(url, {
            ...competitors.fetchOptions,
            accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
            // R5. A 429 is "slow down", not "no". Without a retry the whole competitor was
            // lost to one rate-limited response and dropped out of every denominator it
            // belonged in. The shared crawl retry policy applies — bounded attempts, backoff,
            // and never past this phase's own deadline.
            retry: { remainingMs: () => deadline - Date.now() },
          });
          if (response.status >= 400) {
            return { ok: false, code: `HTTP_${response.status}`, status: response.status };
          }
          if (!response.isHtml) return { ok: false, code: 'NOT_HTML', status: response.status };
          return {
            ok: true,
            html: response.body,
            status: response.status,
            finalUrl: response.finalUrl,
            fetchedAt: response.completedAt,
          };
        } catch (error) {
          return { ok: false, code: AppError.from(error).code, status: null };
        }
      };

      type PageMeta = {
        url: string;
        domain: string;
        role: CompetitorPageRole;
        clusterId: string | null;
        query: string | null;
        rank: number | null;
      };

      /**
       * Open the page in the browser the site crawl already has. Budgeted, and used in
       * exactly two places: a page that came back empty, and a page whose markup left the
       * classification undecided. Anywhere else it would be paying for nothing
       * (CP4 calibration § 3).
       */
      const renderPage = async (meta: PageMeta): Promise<ReadOutcome | null> => {
        if (deps.renderer === null) return null;
        if (renderedProbes >= competitors.budget.maxRenderedCompetitorProbes) {
          stoppedBy.push('render_budget');
          return null;
        }
        renderedProbes += 1;
        try {
          const rendered = await deps.renderer.render(meta.url);
          const profile = buildPageProfile({
            ...meta,
            isTarget: false,
            fetchedAt: rendered.completedAt,
            httpStatus: rendered.status,
            fromRendered: true,
            extraction: extractFromHtml(rendered.html),
          });
          collectedAt = rendered.completedAt;
          return {
            profile,
            state: isReadableProfile(profile) ? 'read' : 'render_required',
            rendered: true,
          };
        } catch (error) {
          // A render that failed leaves the page unknown, never "not a product".
          warnings.push({
            code: AppError.from(error).code,
            stage: 'COMPETITOR_CRAWL',
            message: 'A competitor page could not be rendered',
            details: { domain: meta.domain },
          });
          return null;
        }
      };

      /**
       * Fetch, profile, and — only where a verdict depends on it — render. The rescue is
       * budgeted and applies to the ranking page and the front page alone; the rest of the
       * competitor crawl never opens a browser (CP4 calibration § 3).
       */
      const readPage = async (meta: PageMeta, mayRender: boolean): Promise<ReadOutcome> => {
        const outcome = await fetchDocument(meta.url);
        if (!outcome.ok) {
          pagesFailed += 1;
          return {
            profile: unreadableProfile({
              ...meta,
              isTarget: false,
              fetchedAt: competitors.now(),
              httpStatus: outcome.status,
              fromRendered: false,
              errorCode: outcome.code,
            }),
            state: 'inaccessible',
            rendered: false,
          };
        }

        pagesFetched += 1;
        collectedAt = outcome.fetchedAt;

        const raw = buildPageProfile({
          ...meta,
          isTarget: false,
          fetchedAt: outcome.fetchedAt,
          httpStatus: outcome.status,
          fromRendered: false,
          extraction: extractFromHtml(outcome.html),
        });
        if (isReadableProfile(raw)) return { profile: raw, state: 'read', rendered: false };

        if (!mayRender) return { profile: raw, state: 'render_required', rendered: false };
        const rescued = await renderPage(meta);
        return rescued ?? { profile: raw, state: 'render_required', rendered: false };
      };

      // Confirmed competitors are served first; the rest only ever use the slots they leave.
      const ordered = [...qualified, ...extra];
      const total = ordered.length;
      let done = 0;
      let comparedCount = 0;

      for (const candidate of ordered) {
        if (comparedCount >= competitors.budget.maxQualifiedCompetitors) {
          stoppedBy.push('domain_budget');
          break;
        }
        ctx.reportProgress({ current: done, total, labelCode: 'stage.competitor_crawl.fetching' });
        done += 1;

        const record = updated.get(candidate.domain)!;

        if (Date.now() >= deadline) {
          stoppedBy.push('wall_clock');
          record.skip_reason = 'wall_clock';
          continue;
        }
        if (pagesFetched >= competitors.budget.maxTotalPages) {
          stoppedBy.push('page_budget');
          record.skip_reason = 'page_budget';
          continue;
        }

        const rankingUrl = candidate.ranking_urls[0];
        if (rankingUrl === undefined) {
          record.skip_reason = 'no_ranking_url';
          continue;
        }

        let origin: string;
        try {
          origin = new URL(rankingUrl).origin;
        } catch {
          record.skip_reason = 'unparseable_url';
          continue;
        }

        // robots.txt is respected on someone else's site exactly as it is on the audited one.
        let robots = robotsCache.get(origin);
        if (robots === undefined) {
          robots = await fetchRobots(origin, competitors.fetchOptions);
          robotsCache.set(origin, robots);
        }
        const politeDelay = Math.max(
          competitors.budget.perHostDelayMs,
          crawlDelayMs(robots, USER_AGENT_TOKEN) ?? 0,
        );

        const allowed = (url: string): boolean =>
          robotsVerdict(robots!, url, USER_AGENT_TOKEN).state !== 'disallowed';

        if (!allowed(rankingUrl)) {
          record.skip_reason = 'robots_disallowed';
          record.evidence_state = 'inaccessible';
          record.blockers = [...new Set([...record.blockers, 'robots_disallowed'])].sort();
          continue;
        }

        const clusterId = candidate.cluster_ids[0] ?? null;
        const source = input.classifications.find((entry) => entry.url === rankingUrl);

        const rootUrl = `${origin}/`;
        let rootOutcome: { profile: CompetitorPageProfile | null; readable: boolean } | null = null;

        /**
         * The domain's front door, read once. Whose business this is cannot be read off a
         * page somewhere inside the site, so every question about the *domain* comes here
         * (CP4 calibration § 1).
         */
        const readRoot = async (
          rankingProfile: CompetitorPageProfile | null,
        ): Promise<{ profile: CompetitorPageProfile | null; readable: boolean }> => {
          if (rootOutcome !== null) return rootOutcome;
          if (rankingProfile !== null) {
            try {
              if (new URL(rankingProfile.url).pathname === '/') {
                rootOutcome = { profile: rankingProfile, readable: true };
                return rootOutcome;
              }
            } catch {
              // Unparseable ranking URL: fall through and fetch the root explicitly.
            }
          }
          if (
            !allowed(rootUrl) ||
            pagesFetched >= competitors.budget.maxTotalPages ||
            Date.now() >= deadline
          ) {
            return { profile: null, readable: false };
          }
          await sleep(politeDelay);
          const root = await readPage(
            {
              url: rootUrl,
              domain: candidate.domain,
              role: 'home',
              clusterId: null,
              query: null,
              rank: null,
            },
            true,
          );
          profiles.push(root.profile);
          record.pages_fetched += root.state === 'inaccessible' ? 0 : 1;
          record.pages_failed += root.state === 'inaccessible' ? 1 : 0;
          rootOutcome = { profile: root.profile, readable: root.state === 'read' };
          return rootOutcome;
        };

        const rootFormOf = (profile: CompetitorPageProfile): SerpResultKind =>
          classifySerpResult(
            {
              url: profile.url,
              domain: candidate.domain,
              rank: 1,
              title: profile.title,
              snippet: profile.h1,
              query: source?.query ?? '',
              clusterId: null,
            },
            pageEvidenceOf(profile),
          ).kind;

        const subjectOverlap = record.signals.some((signal) => signal.code === 'subject_overlap');

        /**
         * Was the domain's form established by its presence in the result pages, by its own
         * front page, or only by the one page this stage is about to fetch? "Direct
         * competitor" claims the domain sells the same thing, and a claim that strong may
         * not rest on a single probe: a legal database whose one readable page carried a
         * search form ranked as a direct competitor of a job board on exactly that evidence.
         * Such a domain still becomes a competitor — an adjacent one, which is what one page
         * can support.
         */
        let formSupport: ResultFormSupport = PRODUCT_KINDS.has(candidate.result_kind)
          ? 'serp_dominant'
          : 'single_page';

        // The ceiling the result pages alone allowed. Kept before any promotion rewrites
        // `result_kind`, because it is what a demoted domain falls back to.
        const serpCeiling = competitiveCeiling(
          competitors.targetArchetype.kind,
          candidate.result_kind,
        );

        let subject: DomainSubjectEvidence | null = null;

        const subjectOf = (
          root: { profile: CompetitorPageProfile | null; readable: boolean },
          pages: CompetitorPageProfile[],
        ): DomainSubjectEvidence =>
          domainSubjectCompatibility({
            coreTokens: [...competitors.vocabulary.coreTokens],
            rootText:
              root.readable && root.profile !== null ? profileSubjectText(root.profile) : null,
            pageTexts: pages.map(profileSubjectText),
          });

        /**
         * The domain ranked with more than one kind of page, so its dominant form is a
         * summary of its pages and not a verdict on its business. That question is settled
         * by the front page against the audited site's own form: a job board whose magazine
         * outnumbers its listings in the result window is still a job board, and a legal
         * database whose one readable page carried a search form is still a legal database
         * (`competitor_qualification@4`).
         */
        let businessPeer = false;
        if (candidate.blockers.some((code) => code.startsWith('mixed_result_forms:'))) {
          const root = await readRoot(null);
          const rootKind =
            root.profile === null || !root.readable ? null : rootFormOf(root.profile);
          subject = subjectOf(root, []);

          const verdict = resolveDomainVerdict({
            targetArchetype: competitors.targetArchetype.kind,
            serpCeiling,
            rootKind,
            rootReadable: root.readable,
            subject,
            presence: {
              appearances: candidate.appearances,
              clusters: candidate.cluster_ids.length,
              bestRank: candidate.best_rank,
            },
            serpSubjectOverlap: subjectOverlap,
            formSupport: 'root_resolved',
            rankingPageConfirmed: false,
          });
          // The question the front page answered is settled either way.
          record.blockers = record.blockers.filter(
            (code) => !code.startsWith('mixed_result_forms:'),
          );

          if (!verdict.peer) {
            // Only here is this the last word on the domain; a peer is re-decided below with
            // its ranking page in hand, and recording the provisional verdict as well would
            // read as two verdicts that disagree.
            record.signals = [...record.signals, ...verdict.signals];
            record.blockers = [...new Set([...record.blockers, ...verdict.blockers])].sort();
            record.kind = verdict.kind;
            record.business_evidence = verdict.businessEvidence;
            record.evidence_state = root.readable ? 'confirmed' : 'inaccessible';
            record.skip_reason = root.readable
              ? 'business_root_incompatible'
              : 'business_root_not_read';
            continue;
          }

          businessPeer = true;
          formSupport = 'root_resolved';
          record.qualified = true;
          record.result_kind = rootKind!;
          record.business_evidence = 'confirmed';
          record.signals = [
            ...record.signals,
            { code: 'business_root_compatible', weight: 3, detail: rootKind },
          ];
          record.score += 3;
          record.confidence = Math.min(0.95, record.score / 8);
          record.kind = verdict.kind;
          record.blockers = record.blockers.filter(
            (code) =>
              code !== 'kind_unknown' &&
              code !== 'qualified_budget' &&
              code !== 'below_qualification_threshold' &&
              code !== 'direct_requires_domain_evidence',
          );
        }

        const rankingMeta = {
          url: rankingUrl,
          domain: candidate.domain,
          role: 'ranking' as const,
          clusterId,
          query: source?.query ?? null,
          rank: candidate.best_rank,
        };
        let ranking = await readPage(rankingMeta, true);
        record.pages_fetched += ranking.state === 'inaccessible' ? 0 : 1;
        record.pages_failed += ranking.state === 'inaccessible' ? 1 : 0;
        record.crawled = ranking.state !== 'inaccessible';

        if (ranking.state === 'inaccessible') {
          // Still a qualified candidate — it ranks. It is simply not one we may compare, and
          // its absent factors are our blind spot rather than its shortcoming (§ 2). The
          // failed read is kept as evidence that we tried.
          profiles.push(ranking.profile);
          record.evidence_state = 'inaccessible';
          record.comparable = false;
          record.skip_reason = ranking.profile.error_code;
          record.blockers = [...new Set([...record.blockers, 'page_inaccessible'])].sort();
          warnings.push({
            code: ranking.profile.error_code ?? 'COMPETITOR_PAGE_UNREADABLE',
            stage: 'COMPETITOR_CRAWL',
            message: 'A competitor page could not be read',
            details: { domain: candidate.domain },
          });
          continue;
        }

        const classifyRanking = (): SerpResultClassification =>
          classifySerpResult(
            {
              url: rankingUrl,
              domain: candidate.domain,
              rank: candidate.best_rank ?? 1,
              title: ranking.profile.title,
              snippet: input.serpText.get(rankingUrl) ?? ranking.profile.title,
              query: source?.query ?? '',
              clusterId,
            },
            pageEvidenceOf(ranking.profile),
          );

        let refined = classifyRanking();

        /**
         * The raw markup was readable and still did not settle the question. On a page whose
         * interface is assembled by JavaScript that is exactly what an undecidable verdict
         * looks like, so the browser gets one budgeted attempt before the domain is written
         * off as undecidable (CP4 calibration § 3, § 4).
         */
        if (
          ranking.state === 'read' &&
          !ranking.rendered &&
          !PRODUCT_KINDS.has(refined.kind) &&
          !CONTRADICTING_KINDS.has(refined.kind)
        ) {
          const rescued = await renderPage(rankingMeta);
          if (rescued !== null && rescued.state === 'read') {
            ranking = rescued;
            refined = classifyRanking();
          }
        }

        profiles.push(ranking.profile);
        const index = classifications.findIndex(
          (entry) => entry.url === rankingUrl && entry.source === 'serp',
        );
        if (index === -1) classifications.push(refined);
        else classifications[index] = refined;

        if (ranking.state === 'render_required') {
          record.evidence_state = 'render_required';
          record.comparable = false;
          record.skip_reason = 'render_required';
          record.blockers = [...new Set([...record.blockers, 'render_required'])].sort();
          continue;
        }

        if (CONTRADICTING_KINDS.has(refined.kind) && !businessPeer) {
          record.qualified = false;
          record.result_kind = refined.kind;
          record.kind = CONTENT_KINDS.has(refined.kind)
            ? 'content_competitor'
            : 'non_product_serp_presence';
          record.evidence_state = 'confirmed';
          record.comparable = false;
          record.blockers = [...new Set([...record.blockers, 'page_signals_contradict'])].sort();
          record.skip_reason = 'page_signals_contradict';
          continue;
        }

        if (!PRODUCT_KINDS.has(refined.kind) && !businessPeer) {
          // Read, and it said too little either way. That is not evidence against it.
          record.evidence_state = 'insufficient';
          record.comparable = false;
          record.skip_reason = 'page_evidence_insufficient';
          record.blockers = [...new Set([...record.blockers, 'page_evidence_insufficient'])].sort();
          continue;
        }

        // A domain whose page states what its snippet could not, or one that only ever
        // waited for a slot. Either way the promotion is recorded as a signal, so the report
        // can say why this domain is treated as a competitor.
        if (!record.qualified && !businessPeer) {
          record.qualified = true;
          record.result_kind = refined.kind;
          record.signals = [
            ...record.signals,
            { code: 'page_confirmed_product', weight: 3, detail: refined.kind },
          ];
          record.score += 3;
          record.confidence = Math.min(0.95, record.score / 8);
          // The reasons it was held back are answered now; leaving them would read as
          // doubts that still stand.
          record.blockers = record.blockers.filter(
            (code) =>
              code !== 'kind_unknown' &&
              code !== 'qualified_budget' &&
              code !== 'below_qualification_threshold',
          );
        }
        record.evidence_state = 'confirmed';
        record.comparable = true;
        record.skip_reason = null;
        comparedCount += 1;

        /**
         * Whose business is this? A product page proves a product page. Claiming a *business*
         * competitor means claiming something about the domain, so the domain's own front
         * page is read — and asked what it is *about*, not only what shape it has — before
         * that claim is made (CP4 calibration § 1, `competitor_qualification@4`).
         */
        const root = await readRoot(ranking.profile);
        const rootKind = root.readable && root.profile !== null ? rootFormOf(root.profile) : null;
        subject = subject ?? subjectOf(root, [ranking.profile]);

        const verdict = resolveDomainVerdict({
          targetArchetype: competitors.targetArchetype.kind,
          serpCeiling,
          rootKind,
          rootReadable: root.readable,
          subject,
          presence: {
            appearances: candidate.appearances,
            clusters: candidate.cluster_ids.length,
            bestRank: candidate.best_rank,
          },
          serpSubjectOverlap: subjectOverlap,
          formSupport,
          rankingPageConfirmed: PRODUCT_KINDS.has(refined.kind),
        });

        record.kind = verdict.kind;
        record.business_evidence = verdict.businessEvidence;
        record.signals = [...record.signals, ...verdict.signals];
        record.blockers = [...new Set([...record.blockers, ...verdict.blockers])].sort();

        if (!verdict.peer) {
          // The page competes for this intent; the business behind it was not shown to.
          record.signals = [
            ...record.signals,
            {
              code: 'ranking_page_competes',
              weight: 1,
              detail: rootKind === null ? null : `root:${rootKind}`,
            },
          ];
        }

        // Only a business competitor is compared on price, reviews and legal details, so only
        // a business competitor is worth spending further pages on (CP4 calibration § 1).
        if (!verdict.peer) continue;

        const selected = selectCompetitorUrls({
          profile: ranking.profile,
          remainingForDomain: competitors.budget.maxPagesPerDomain - record.pages_fetched,
          remainingTotal: competitors.budget.maxTotalPages - pagesFetched,
          alreadySelected: new Set([rankingUrl, rootUrl]),
        });

        for (const target of selected) {
          if (Date.now() >= deadline) {
            stoppedBy.push('wall_clock');
            break;
          }
          if (pagesFetched >= competitors.budget.maxTotalPages) {
            stoppedBy.push('page_budget');
            break;
          }
          if (!allowed(target.url)) continue;

          await sleep(politeDelay);
          const page = await readPage(
            {
              url: target.url,
              domain: candidate.domain,
              role: target.role,
              clusterId,
              query: null,
              rank: null,
            },
            false,
          );
          if (page.state === 'inaccessible') {
            record.pages_failed += 1;
            continue;
          }
          record.pages_fetched += 1;
          profiles.push(page.profile);
        }
      }

      ctx.reportProgress({ current: total, total, labelCode: 'stage.competitor_crawl.done' });

      return {
        status: 'completed',
        warnings,
        data: {
          candidates: [...updated.values()],
          profiles,
          classifications,
          pagesFetched,
          pagesFailed,
          renderedProbes,
          stoppedBy: [...new Set(stoppedBy)],
          collectedAt,
        },
      };
    },
  };
}
