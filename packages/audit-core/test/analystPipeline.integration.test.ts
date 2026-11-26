import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ArtifactStore,
  AuditRepository,
  ProviderCacheRepository,
  StageRepository,
  openDatabase,
  type Db,
} from '@scanner/persistence';
import { ANALYST_PROMPT_VERSION } from '@scanner/config';
import { AppError, nullLogger } from '@scanner/shared';
import type { LlmProviderPort, LlmRequest, LlmResponse, ReportRendererPort } from '@scanner/shared';
import { buildReportViewModel } from '../../report-renderer/src/viewModel.js';
import { createAuditCore } from '../src/pipeline.js';

let server: http.Server;
let origin: string;
let dataDir: string;
let db: Db;

const fakeRenderer: ReportRendererPort = {
  async renderPdf({ destinationPath }) {
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.writeFileSync(destinationPath, '%PDF-1.4 stub');
    return destinationPath;
  },
};

/**
 * The answer references a finding id, which is the only kind of evidence a technical-only
 * audit holds — no search provider is bound in this test, so a cluster or a gap would be a
 * reference to something that does not exist, and the guard would (correctly) drop it.
 */
class RecordingLlm implements LlmProviderPort {
  readonly id = 'openrouter';
  readonly routingId = 'openrouter-routing@test/strong=fake-model';
  readonly requests: LlmRequest[] = [];
  constructor(private readonly reply: (request: LlmRequest, findingId: string) => string | Error) {}
  findingId = '';

  async complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    const answer = this.reply(request, this.findingId);
    if (answer instanceof Error) throw answer;
    return {
      text: answer,
      usage: {
        modelId: 'claude-sonnet-5',
        inputTokens: 4200,
        outputTokens: 700,
        cachedInputTokens: null,
        creditsReported: null,
        costUsd: 0.0308,
        costBasis: 'estimated',
        pricingSnapshotVersion: 'openrouter-pricing@none',
      },
    };
  }
}

const answerFor = (findingId: string): string =>
  JSON.stringify({
    executive_assessment: {
      short_summary: 'Сайт читается краулером, но часть страниц оформлена небрежно.',
      readiness: 'early',
      main_constraint: 'Небрежные мета-данные на части страниц',
    },
    root_causes: [
      {
        id: 'rc_meta',
        title: 'Мета-данные заполнены непоследовательно',
        explanation: 'Часть проверенных страниц осталась без описания и заголовка.',
        confidence: 'high',
        inference_type: 'observed_fact',
        evidence_refs: [{ kind: 'finding', ref: findingId }],
        affected_areas: ['technical', 'content'],
      },
    ],
    priorities: [
      {
        rank: 1,
        title: 'Заполнить мета-данные на затронутых страницах',
        action: 'Проставить описание и заголовок там, где аудит их не нашёл.',
        why_now: 'Это единственная подтверждённая находка уровня выше информационного.',
        expected_direction: 'improves_technical_health',
        effort: 'low',
        confidence: 'high',
        evidence_refs: [{ kind: 'finding', ref: findingId }],
      },
    ],
    uncertainties: [
      { text: 'Выдача не проверялась: поисковый провайдер не настроен.', code: 'not_checked' },
    ],
    do_not_conclude: ['Что сайт не индексируется — индексация не проверялась.'],
  });

const page = (body: string): string =>
  `<html lang="ru"><head><title>Фикстура</title>${body}</html>`;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]!;
    if (url === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('User-agent: *\nAllow: /\n');
      return;
    }
    if (url === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        page(
          '<meta name="description" content="Описание"></head><body><h1>Заголовок</h1><p>Текст страницы для подсчёта слов.</p><a href="/about">О нас</a></body>',
        ),
      );
      return;
    }
    if (url === '/about') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(page('</head><body><p>Страница без заголовка и без описания.</p></body>'));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/html' });
    res.end('nope');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-cp5-core-'));
  db = openDatabase(path.join(dataDir, 'scanner.db'));
});

afterEach(() => {
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const makeCore = (llm: LlmProviderPort | null, sharedCache = true) =>
  createAuditCore({
    audits: new AuditRepository(db),
    stages: new StageRepository(db),
    artifacts: new ArtifactStore(dataDir),
    reportRenderer: fakeRenderer,
    createPageRenderer: () => null,
    logger: nullLogger,
    appVersion: '0.1.0-test',
    guard: { allowPrivateTargets: true },
    fetchOptions: { allowPrivateTargets: true },
    createLlmProvider: () => llm,
    ...(sharedCache ? { analystCache: new ProviderCacheRepository(db) } : {}),
  });

describe('CP5 in the audit pipeline', () => {
  it('runs the analyst once and stores its answer in the AuditResult', async () => {
    const llm = new RecordingLlm((_request, findingId) => answerFor(findingId));
    // The finding ids are generated during the run, so the reply is bound to the first one
    // the audit actually produced rather than to a guess about it.
    const core = createAuditCore({
      audits: new AuditRepository(db),
      stages: new StageRepository(db),
      artifacts: new ArtifactStore(dataDir),
      reportRenderer: fakeRenderer,
      createPageRenderer: () => null,
      logger: nullLogger,
      appVersion: '0.1.0-test',
      guard: { allowPrivateTargets: true },
      fetchOptions: { allowPrivateTargets: true },
      createLlmProvider: () => {
        return {
          id: 'openrouter',
          routingId: 'openrouter-routing@test/strong=fake-model',
          complete: async (request: LlmRequest) => {
            const bundle = JSON.parse(request.user) as {
              technical: { findings: { id: string }[] };
            };
            llm.findingId = bundle.technical.findings[0]?.id ?? 'f0';
            return llm.complete(request);
          },
        };
      },
      analystCache: new ProviderCacheRepository(db),
    });

    const outcome = await core.runAudit({ inputUrl: `${origin}/` });

    expect(outcome.result.metadata.status).not.toBe('FAILED');
    expect(llm.requests).toHaveLength(1);

    const analysis = outcome.result.strategic_analysis.data!;
    expect(analysis.analysis_status).toBe('completed');
    expect(analysis.root_causes).toHaveLength(1);
    expect(analysis.priorities).toHaveLength(1);
    expect(analysis.usage.live_executions).toBe(1);

    // Cost and prompt version are accounted for like every other paid call.
    const usage = outcome.result.llm_usage.filter((entry) => entry.stage === 'AI_ANALYST');
    expect(usage).toHaveLength(1);
    expect(outcome.result.metadata.versions.prompts['ai-analyst']).toBe(ANALYST_PROMPT_VERSION);
    expect(outcome.result.cost.by_provider['openrouter']).toBeGreaterThan(0);
  });

  it('completes the audit when no model is configured', async () => {
    const outcome = await makeCore(null).runAudit({ inputUrl: `${origin}/` });

    expect(outcome.result.metadata.status).not.toBe('FAILED');
    expect(outcome.pdfPath).not.toBeNull();
    expect(outcome.result.strategic_analysis.data?.analysis_status).toBe('unavailable');
    // Everything the audit measured is still there.
    expect(outcome.result.technical.data).not.toBeNull();
    expect(outcome.result.findings.length).toBeGreaterThan(0);
    expect(outcome.result.llm_usage).toHaveLength(0);
  });

  it('completes the audit when the provider fails', async () => {
    const llm = new RecordingLlm(() => new AppError('PROVIDER_UNAVAILABLE', 'boom'));
    const outcome = await makeCore(llm).runAudit({ inputUrl: `${origin}/` });

    expect(outcome.result.metadata.status).not.toBe('FAILED');
    expect(outcome.pdfPath).not.toBeNull();
    expect(outcome.result.strategic_analysis.data?.analysis_status).toBe('failed');
    expect(outcome.result.findings.length).toBeGreaterThan(0);
  });

  it('keeps a measured assessment in the client report when the provider times out', async () => {
    const llm = new RecordingLlm(() => new AppError('PROVIDER_TIMEOUT', 'slow'));
    const outcome = await makeCore(llm).runAudit({ inputUrl: `${origin}/` });

    expect(outcome.pdfPath).not.toBeNull();
    expect(outcome.result.strategic_analysis.data?.reason_code).toBe('provider_timeout');

    const vm = buildReportViewModel(outcome.result);
    const measured = vm.analyst.measuredAssessment;
    expect(measured?.label).toBe(
      'Краткая оценка по измеренным данным (AI-анализ недоступен: провайдер не ответил за отведённое время)',
    );
    expect(measured?.sentences.join(' ')).toContain(
      `«критично»: ${vm.facts.findings.critical}, уровня «высоко»: ${vm.facts.findings.high}`,
    );
    expect(measured?.steps.length).toBeGreaterThan(0);
    expect(measured?.steps.map((step) => step.order)).toEqual(
      vm.clientActions.actions
        .filter((action) => action.status === 'actionable' || action.status === 'needs_review')
        .slice(0, measured?.steps.length)
        .map((action) => action.order),
    );
  });

  it('drops an answer that cites evidence the audit does not hold', async () => {
    const llm = new RecordingLlm(() => answerFor('f_this_finding_never_existed'));
    const outcome = await makeCore(llm).runAudit({ inputUrl: `${origin}/` });

    const analysis = outcome.result.strategic_analysis.data!;
    expect(analysis.analysis_status).toBe('failed');
    expect(analysis.root_causes).toHaveLength(0);
    expect(analysis.validation.dropped.map((entry) => entry.code)).toContain(
      'unknown_evidence_ref',
    );
    // One retry, then it stops: an invalid answer is not worth an unbounded budget.
    expect(llm.requests).toHaveLength(2);
  });
});
