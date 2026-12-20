import type { Container } from '../../platform/container.js';
import type { Provider, Review, RunTrace, UnifiedDiff } from '@devdigest/shared';
import { reviewPullRequest, countBlockers } from '@devdigest/reviewer-core';
import { randomUUID } from 'node:crypto';
import { RunLogger } from '../../platform/run-logger.js';
import {
  buildPromptLogRecord,
  sha256_12,
  type PromptLogVerbose,
  type PromptStage,
} from '../../platform/prompt-log.js';
import { redactSecrets } from '../../platform/redact.js';
import type { PromptSectionMeta } from '@devdigest/shared';
import * as schema from '../../db/schema.js';
import type { AgentRow } from '../../db/rows.js';
import type { ReviewRepository, FindingRow, PullRow, ReviewRow, RunSkillRow } from './repository.js';
import { EMPTY_DIFF_ERROR, REVIEW_STRATEGY } from './constants.js';
import {
  documentsLogLine,
  runSkillRows,
  skillsLogLine,
  skippedDocumentLogLine,
  taskLine,
  toPromptSkills,
} from './helpers.js';
import { loadDiff } from './diff-loader.js';
import type { EnsureIntentForReview } from '../intent/application-services/ensure-intent.js';
import type { ResolveRunDocuments } from '../project-context/application-services/resolve-run-documents.js';

/** What `EnsureIntentForReview` hands back to a run. */
type IntentResult = Awaited<ReturnType<EnsureIntentForReview['execute']>>;

/** Thrown by a run when the user cancels it mid-flight (between map files). */
export class RunCancelledError extends Error {
  constructor() {
    super('Run cancelled');
    this.name = 'RunCancelledError';
  }
}

/** Minimal structured logger (pino-compatible: (obj, msg)) for runtime logs. */
export type Logger = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
  debug: (obj: unknown, msg?: string) => void;
};

// A reduced "Review per file" — same schema as Review (the model returns a small
// Review per file; we merge findings + take the worst verdict / mean score).
export type RunOutcome = {
  review: ReviewRow;
  findings: FindingRow[];
  grounding: string;
  raw: Review;
};

/**
 * Owns the background execution of queued agent runs (extracted from
 * ReviewService; behaviour unchanged). Loads the diff + intent once, then
 * map-reduces each agent, streaming events over the runBus and persisting each
 * review. Per-agent failures are isolated.
 */
export class ReviewRunExecutor {
  constructor(
    private container: Container,
    private repo: ReviewRepository,
    private agents: Container['agentsRepo'],
    private ensureIntent: Pick<EnsureIntentForReview, 'execute'>,
    private resolveDocuments: Pick<ResolveRunDocuments, 'execute'>,
  ) {}

  /**
   * Background execution of the queued agent runs (NOT awaited by the route).
   * Loads the diff + intent once, then map-reduces each agent, streaming events
   * over the runBus and persisting each review. Per-agent failures are isolated.
   */
  async executeRuns(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    jobs: { agent: AgentRow; runId: string }[],
    logger?: Logger,
    correlationId?: string,
  ): Promise<void> {
    // M4.1 — shared by the request, the intent call and every review call of this batch.
    const cid = correlationId ?? randomUUID();
    // ONE logger fanned out over every queued run: shared pre-work (diff +
    // intent) is streamed into each target agent's Live Log and persisted into
    // each run's trace. Per-agent work below narrows it to a single run.
    const runLog = new RunLogger(
      this.container.runBus,
      jobs.map((j) => j.runId),
      logger,
      { prId: pull.id, correlation_id: cid },
    );

    // Pre-work failure (e.g. diff load) fails EVERY queued run. The error was
    // already emitted via runLog (fanned out → in each run's buffer); here we
    // mark the rows failed and persist the buffered log so it survives a reload.
    const failAll = async (msg: string) => {
      for (const { runId, agent } of jobs) {
        await this.repo
          .completeAgentRun(runId, {
            status: 'failed',
            durationMs: 0,
            tokensIn: 0,
            tokensOut: 0,
            findingsCount: 0,
            grounding: '0/0 passed',
            error: msg,
          })
          .catch(() => undefined);
        await this.repo
          .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed'))
          .catch(() => undefined);
        this.container.runBus.complete(runId);
      }
    };

    let diff: UnifiedDiff;
    try {
      diff = await runLog.step('Loading PR diff', () => loadDiff(this.container, this.repo, workspaceId, pull, repo), {
        kind: 'tool',
      });
    } catch (err) {
      const msg = redactSecrets((err as Error).message);
      runLog.error(`Failed to load PR diff: ${msg}`);
      await failAll(`Failed to load PR diff: ${msg}`);
      return;
    }
    runLog.info(`Diff ready — ${diff.files.length} changed file(s); starting ${jobs.length} agent run(s)`);

    // Nothing to review: fail fast, before the intent classifier and the agents
    // (0 LLM tokens) so clients see a failed run instead of "0 findings".
    if (diff.files.length === 0) {
      runLog.error(EMPTY_DIFF_ERROR);
      await failAll(EMPTY_DIFF_ERROR);
      return;
    }

    // M4 — PR intent: best-effort. A classifier failure (no key, provider or
    // schema error) must never fail the run; we review without the intent block.
    let intentResult: IntentResult | undefined;
    try {
      intentResult = await this.ensureIntent.execute(
        {
          workspaceId,
          correlationId: cid,
          promptLogVerbose: this.container.config.promptLogVerbose,
        },
        pull.id,
        runLog,
        diff.raw,
      );
    } catch (err) {
      runLog.info(`intent: unavailable — ${redactSecrets((err as Error).message)}; reviewing without intent`);
    }

    for (const { agent, runId } of jobs) {
      const agentStart = Date.now();
      logger?.info(
        { runId, agent: agent.name, provider: agent.provider, model: agent.model, prId: pull.id },
        `review: agent "${agent.name}" started (${agent.provider}/${agent.model})`,
      );
      try {
        const outcome = await this.runOneAgent(
          workspaceId,
          pull,
          repo,
          diff,
          agent,
          runId,
          runLog,
          cid,
          intentResult,
        );
        logger?.info(
          {
            runId,
            agent: agent.name,
            findings: outcome.findings.length,
            grounding: outcome.grounding,
            durationMs: Date.now() - agentStart,
          },
          `review: agent "${agent.name}" done — ${outcome.findings.length} finding(s)`,
        );
      } catch (err) {
        // runOneAgent already persisted the failure/cancel (status + error +
        // trace) and completed the bus; here we only log at the run level.
        const cancelled = err instanceof RunCancelledError;
        logger?.[cancelled ? 'info' : 'error'](
          { runId, agent: agent.name, err: redactSecrets((err as Error).message), durationMs: Date.now() - agentStart },
          `review: agent "${agent.name}" ${cancelled ? 'cancelled' : 'failed'}`,
        );
      }
    }
  }

  /** Execute a single agent's review against a PR, streaming progress. */
  private async runOneAgent(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    diff: UnifiedDiff,
    agent: AgentRow,
    runId: string,
    parentLog: RunLogger,
    correlationId: string,
    intentResult?: IntentResult,
  ): Promise<RunOutcome> {
    const start = Date.now();
    // Narrow the fanned-out pre-work logger to THIS run; the shared diff/intent
    // events are already in this run's buffer, so the persisted trace below
    // (built from the buffer) includes them too.
    const runLog = parentLog.forRun(runId, { agent: agent.name });

    runLog.info(`Starting review with agent "${agent.name}" (${agent.provider}/${agent.model})`);

    // M2 — skills snapshot for agent_run_skills; written on done AND on
    // failed/cancelled (once loaded) so the history shows what was in the prompt.
    let runSkills: RunSkillRow[] = [];
    // Best-effort: a failed snapshot must never flip a finished run to failed.
    const persistRunSkills = async () => {
      if (runSkills.length === 0) return;
      try {
        await this.repo.insertRunSkills(runId, runSkills);
      } catch (err) {
        runLog.info(`skills: failed to record run skills — ${(err as Error).message}`);
      }
    };

    try {
      // M2 — the agent's skills (skill AND link enabled), in agent_skills order.
      const loadedSkills = await this.repo.listPromptSkillsForAgent(workspaceId, agent.id);
      const promptSkills = toPromptSkills(loadedSkills);
      runSkills = runSkillRows(loadedSkills);
      runLog.info(skillsLogLine(promptSkills));

      // Project context: the agent's documents + its skills' documents, read now.
      // A thrown (database) error fails only this run.
      let documents: Awaited<ReturnType<ResolveRunDocuments['execute']>>;
      try {
        documents = await this.resolveDocuments.execute({
          workspaceId,
          agentId: agent.id,
          repo: { id: repo.id, clonePath: repo.clonePath },
        });
      } catch (err) {
        throw new Error(`Failed to read document sets: ${(err as Error).message}`);
      }
      runLog.info(documentsLogLine(documents.included.length, documents.skipped.length, documents.tokens));
      for (const s of documents.skipped) runLog.info(skippedDocumentLogLine(s.path, s.reason));

      // Resolve the agent's LLM provider. (container.llm throws if the provider
      // key is missing — caught below and persisted as a failed run.)
      const llm = await runLog.step(
        `Resolving ${agent.provider} provider`,
        () => this.container.llm(agent.provider as Provider),
        { kind: 'tool' },
      );

      // Per-agent repo-intel toggle (Agent editor). When an agent opts out we
      // skip all enrichment entirely so its prompt is identical to the
      // repo-intel-off baseline — independent of the global REPO_INTEL_ENABLED
      // flag, which still gates the facade internally.
      const repoIntelOn = agent.repoIntel !== false;
      if (!repoIntelOn) runLog.info('Repo intel disabled for this agent — skipping context enrichment');

      // T1.3 — callers-in-prompt. Best-effort: when repo-intel is off the facade
      // returns []; we omit the section and behavior is identical to the
      // pre-T1.3 prompt (acceptance #10).
      const callersDigest = repoIntelOn
        ? await this.buildCallersDigest(pull.repoId, diff, runLog)
        : undefined;

      // T3 — repo skeleton + "changed files are top-5%" framing. Both best-
      // effort: when repo-intel is off / unindexed the facade degrades and the
      // prompt is identical to the pre-T3 shape.
      const repoMap = repoIntelOn ? await this.buildRepoMapDigest(pull.repoId, runLog) : undefined;
      const rankNote = repoIntelOn ? await this.buildRankNote(pull.repoId, diff, runLog) : '';

      const task = taskLine(pull) + rankNote;

      // ---- Engine: assemble → single-pass → grounding -----------------------
      // The pure review pipeline lives in @devdigest/reviewer-core (shared with
      // the CI runner). The service owns only I/O: repo-intel context resolution
      // above, and persistence + observability below.
      runLog.tool(`LLM call · main review — ${agent.provider}/${agent.model}`);
      const outcome = await reviewPullRequest({
        systemPrompt: agent.systemPrompt,
        model: agent.model,
        diff,
        llm,
        // Per-agent review strategy (configured in the Agent editor); falls back
        // to the studio default. single-pass = whole diff in one call.
        strategy: agent.strategy ?? REVIEW_STRATEGY,
        // M2 — formatted skill blocks; the engine puts them in every call.
        ...(promptSkills.length > 0 ? { skills: promptSkills } : {}),
        // Project context documents (path + full text); omitted when none.
        ...(documents.included.length > 0 ? { specs: documents.included } : {}),
        // T1.3 — pass the callers digest only when we built one. assemblePrompt
        // omits the section when this is empty/undefined.
        ...(callersDigest ? { callers: callersDigest } : {}),
        // T3 — repo skeleton, same omit-when-empty contract.
        ...(repoMap ? { repoMap } : {}),
        // PR author's description/body — untrusted; assemblePrompt wraps +
        // truncates it. Omitted when the PR has no body.
        ...(pull.body ? { prDescription: pull.body } : {}),
        ...(intentResult
          ? {
              intent: {
                summary: intentResult.intent.summary,
                in_scope: intentResult.intent.inScope,
                out_of_scope: intentResult.intent.outOfScope,
                confidence: intentResult.intent.confidence,
              },
            }
          : {}),
        task,
        sessionId: `${repo.owner}/${repo.name}#${pull.number}:${agent.name}`,
        onEvent: (e) => {
          const meta = promptEventMeta(e.data);
          if (!meta) return runLog.event(e.kind, e.msg, e.data);
          // The engine attaches size metadata to its per-chunk `tool` event; log it as
          // one structured `prompt.assembled` record and keep the plain Live Log line.
          runLog.event(e.kind, e.msg, meta.file !== undefined ? { file: meta.file } : undefined);
          const verbose = this.container.config.promptLogVerbose
            ? this.verboseExtras(meta, diff, agent.systemPrompt, task, pull.body)
            : null;
          runLog.promptAssembled(
            buildPromptLogRecord(
              meta.sections,
              {
                correlationId,
                runId,
                prId: pull.id,
                stage: meta.stage,
                ...(meta.chunk !== undefined ? { chunk: meta.chunk } : {}),
              },
              { provider: agent.provider, model: agent.model },
              verbose,
            ),
          );
        },
        checkCancelled: () => {
          if (this.container.runBus.isCancelled(runId)) throw new RunCancelledError();
        },
      });
      const { tokensIn, tokensOut, grounding } = outcome;

      const keptFindings = outcome.review.findings;

      // ---- Persist review + findings ----------------------------------------
      const { review, findings: findingRows } = await this.repo.insertReviewWithFindings(
        {
          workspaceId,
          prId: pull.id,
          agentId: agent.id,
          runId,
          kind: 'review',
          verdict: outcome.review.verdict,
          summary: outcome.review.summary,
          score: outcome.review.score,
          model: agent.model,
        },
        keptFindings,
      );
      runLog.result(`Persisted review ${review.id} with ${findingRows.length} finding(s)`);

      // Mark the commit this review ran against so the PR list can tell
      // reviewed / needs-review (head moved) / stale apart.
      await this.repo.markReviewed(pull.id, pull.headSha);

      const durationMs = Date.now() - start;

      // Deterministic blocker count (severity ≥ the agent's gate) — the signal
      // the timeline colors on, NOT the model's self-reported verdict.
      const blockers = countBlockers(keptFindings, agent.ciFailOn);

      // ---- Observability: agent_runs + ONE run_traces document --------------
      await this.repo.completeAgentRun(runId, {
        status: 'done',
        durationMs,
        tokensIn,
        tokensOut,
        findingsCount: findingRows.length,
        grounding,
        score: outcome.review.score,
        blockers,
        error: null,
      });
      await persistRunSkills();

      const trace: RunTrace = {
        config: {
          agent: agent.name,
          version: String(agent.version),
          provider: agent.provider,
          model: agent.model,
          pr: pull.number,
          source: 'local',
        },
        stats: {
          duration_ms: durationMs,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          findings: findingRows.length,
          grounding,
          out_of_scope_dropped: outcome.scopeDropped.length,
        },
        prompt_assembly: outcome.assembly,
        tool_calls: [
          // Classifier call (only when derived in THIS run) — a separate LLM
          // call on the review_intent model; its tokens are not added to the run's.
          ...(intentResult?.call
            ? [
                {
                  tool: 'intent_classifier',
                  args: `${intentResult.call.provider}/${intentResult.call.model}`,
                  meta: `review_intent · ${intentResult.call.tokensIn}/${intentResult.call.tokensOut} tokens`,
                  ms: intentResult.call.durationMs,
                },
              ]
            : []),
          ...outcome.chunks.map((c) => ({
            tool: 'review_file',
            args: c.label,
            meta: outcome.mode,
            ms: Math.round(durationMs / Math.max(outcome.chunks.length, 1)),
          })),
        ],
        raw_output: outcome.raw,
        memory_pulled: [],
        specs_read: documents.included.map((d) => d.path),
        ...(documents.skipped.length > 0 ? { specs_skipped: documents.skipped } : {}),
        // Persisted log = the run's FULL event buffer (incl. shared pre-work:
        // diff load + intent), not just events recorded inside this method.
        log: runLog.logFor(runId),
      };
      runLog.info('Run complete; trace persisted');
      await this.repo.saveRunTrace(runId, trace);
      this.container.runBus.complete(runId);

      return { review, findings: findingRows, grounding, raw: outcome.review };
    } catch (err) {
      // Failure/cancel: persist status + the error text + the log-so-far so the
      // run (and WHY it failed) is visible on the UI after a reload.
      const cancelled = err instanceof RunCancelledError;
      const status = cancelled ? 'cancelled' : 'failed';
      const msg = cancelled ? 'Cancelled by user' : redactSecrets((err as Error).message);
      runLog.error(cancelled ? 'Run cancelled by user' : `Run failed: ${msg}`);
      await this.repo
        .completeAgentRun(runId, {
          status,
          durationMs: Date.now() - start,
          tokensIn: 0,
          tokensOut: 0,
          findingsCount: 0,
          grounding: '0/0 passed',
          error: msg,
        })
        .catch(() => undefined);
      await persistRunSkills();
      await this.repo
        .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed', Date.now() - start))
        .catch(() => undefined);
      this.container.runBus.complete(runId);
      throw err;
    }
  }

  /** Local-only extras for the review `prompt.assembled` record: hashes, previews, diff stats, chunk file. */
  private verboseExtras(
    meta: { file?: string; stage: PromptStage },
    diff: UnifiedDiff,
    systemPrompt: string,
    task: string,
    prBody: string | null,
  ): PromptLogVerbose {
    const files =
      meta.stage === 'review_chunk' ? diff.files.filter((f) => f.path === meta.file) : diff.files;
    return {
      ...(meta.file !== undefined && meta.stage === 'review_chunk' ? { chunk_file: meta.file } : {}),
      diff_stats: files.map((f) => ({
        path: f.path,
        additions: f.additions,
        deletions: f.deletions,
        hunks: f.hunks.length,
      })),
      sha256_12: {
        system: sha256_12(systemPrompt),
        task: sha256_12(task),
        ...(prBody ? { pr_description: sha256_12(prBody) } : {}),
      },
      preview: { system: systemPrompt, task },
    };
  }

  /**
   * Build a compact "Callers of changed symbols" digest for the prompt.
   *
   * Returns `undefined` when nothing should be added (flag off, no callers
   * found, or repo-intel errors) — `reviewPullRequest` omits the section in
   * that case (acceptance #10: flag off → identical prompt).
   *
   * Compact format: one bullet per caller, grouped by file. Trimmed (limit 10
   * rows per `getCallerSignatures` call) so the section stays under ~600
   * tokens even on heavy PRs.
   */
  private async buildCallersDigest(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return undefined;
    let rows;
    try {
      rows = await this.container.repoIntel.getCallerSignatures(repoId, changedFiles, 10);
    } catch (err) {
      // Never let an enrichment break the run — surface only as a Live Log info.
      runLog.info(`callers digest: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
    if (rows.length === 0) return undefined;

    const byFile = new Map<string, string[]>();
    for (const r of rows) {
      const lines = byFile.get(r.file) ?? [];
      lines.push(`- \`${r.symbol}\` — ${r.signature}`);
      byFile.set(r.file, lines);
    }
    const out: string[] = [];
    for (const [file, lines] of byFile) {
      out.push(`### ${file}`);
      out.push(...lines);
    }
    runLog.info(`callers digest: ${rows.length} caller signature(s) attached`);
    return out.join('\n');
  }

  /**
   * T3 — fetch the cached repo skeleton for the prompt's `## Repo skeleton`
   * slot. Returns `undefined` when repo-intel is off / the repo isn't indexed
   * (the facade degrades), so the prompt stays identical to the pre-T3 shape.
   */
  private async buildRepoMapDigest(
    repoId: string,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    try {
      const map = await this.container.repoIntel.getRepoMap(repoId);
      if (map.degraded || map.text.trim().length === 0) return undefined;
      runLog.info(`repo map: ${map.tokens} token(s) attached (cached=${map.cached})`);
      return map.text;
    } catch (err) {
      runLog.info(`repo map: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
  }

  /**
   * T3 — a one-line "N of M changed files are in the top 5% most-depended-on"
   * note appended to the task framing, so the model prioritises hot core files.
   * Empty string when repo-intel is off / no changed file is hot.
   */
  private async buildRankNote(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return '';
    try {
      const ranks = await this.container.repoIntel.getFileRank(repoId, changedFiles);
      if (ranks.length === 0) return '';
      const hot = ranks.filter((r) => r.percentile >= 95);
      if (hot.length === 0) return '';
      runLog.info(`file rank: ${hot.length}/${changedFiles.length} changed file(s) in top 5%`);
      return `\n\n${hot.length} of ${changedFiles.length} changed file(s) are in the top 5% most-depended-on (high blast risk) — prioritise their correctness.`;
    } catch {
      return '';
    }
  }

  /**
   * A minimal RunTrace whose `log` is the run's full SSE buffer — persisted on
   * failure/cancel (and pre-work failures) so the events (and WHY it failed)
   * survive a reload, not just the in-memory stream.
   */
  private traceFromBuffer(
    runId: string,
    pull: PullRow,
    agent: AgentRow,
    grounding: string,
    durationMs = 0,
  ): RunTrace {
    return {
      config: {
        agent: agent.name,
        version: String(agent.version),
        provider: agent.provider,
        model: agent.model,
        pr: pull.number,
        source: 'local',
      },
      stats: { duration_ms: durationMs, tokens_in: 0, tokens_out: 0, findings: 0, grounding },
      prompt_assembly: { system: agent.systemPrompt, skills: null, memory: null, specs: null, user: '' },
      tool_calls: [],
      raw_output: '',
      memory_pulled: [],
      specs_read: [],
      log: this.container.runBus.buffer(runId).map((e) => ({ t: e.t, kind: e.kind, msg: e.msg })),
    };
  }
}

/** Narrow the engine's per-chunk `tool` event data to the M4.1 prompt metadata, or null. */
function promptEventMeta(
  data: unknown,
): { file?: string; stage: PromptStage; chunk?: number; sections: PromptSectionMeta[] } | null {
  const d = data as Record<string, unknown> | null | undefined;
  if (!d || !Array.isArray(d.sections)) return null;
  if (d.stage !== 'review' && d.stage !== 'review_chunk') return null;
  return {
    ...(typeof d.file === 'string' ? { file: d.file } : {}),
    stage: d.stage,
    ...(typeof d.chunk === 'number' ? { chunk: d.chunk } : {}),
    sections: d.sections as PromptSectionMeta[],
  };
}
