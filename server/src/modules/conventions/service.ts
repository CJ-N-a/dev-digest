import {
  ConventionExtraction,
  type ConventionItem,
  type ConventionList,
  type ConventionPatch,
  type ConventionScan,
  type ConventionSkillCreate,
  type ConventionSkillDraft,
  type Skill,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { readContainedFile } from '../../platform/contained-read.js';
import { defaultFeatureModel, getFeatureModelOverride } from '../settings/feature-models.js';
import { composeSkills } from '../skills/compose.js';
import { toSkillDto } from '../skills/dto.js';
import {
  DEFAULT_SKILL_NAME,
  EXTRACTION_SCHEMA_NAME,
  LLM_TEMPERATURE,
  LLM_TIMEOUT_MS,
  SAMPLE_FILES,
} from './constants.js';
import {
  buildExtractionPrompt,
  buildSkillDraft,
  capFiles,
  configCandidatePaths,
  dedupeCandidates,
  slugify,
  toConventionItemDto,
  verifyCandidates,
  type SampledFile,
} from './helpers.js';
import { ConventionsRepository, type ConventionScanRow, type RepoRef } from './repository.js';

export class RepoNotIndexedError extends AppError {
  constructor(message = 'The repo is not cloned or indexed yet — sync it, then run extraction again.') {
    super('repo_not_indexed', message, 409);
  }
}

export class ExtractionFailedError extends AppError {
  constructor(message: string) {
    super('extraction_failed', message, 502);
  }
}

export class ConventionNotAcceptedError extends AppError {
  constructor(ids: string[]) {
    super('convention_not_accepted', 'Only accepted conventions can go into a skill.', 422, { ids });
  }
}

const toScanDto = (s: ConventionScanRow): ConventionScan => ({
  at: s.createdAt.toISOString(),
  status: s.status,
  sample_files: s.sampleFiles,
  proposed: s.proposed,
  dropped: s.dropped,
  error: s.error,
});

/**
 * Conventions Extractor (M3). Code picks the files (repo-intel rank), ONE
 * structured LLM call proposes candidates, code drops every candidate whose
 * evidence it can't find, the user accepts/rejects, and the accepted ones
 * become a `convention` / `extracted` skill.
 */
export class ConventionsService {
  private repo: ConventionsRepository;

  constructor(private container: Container) {
    this.repo = new ConventionsRepository(container.db);
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<RepoRef> {
    const repo = await this.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  async list(workspaceId: string, repoId: string): Promise<ConventionList> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const [rows, scan] = await Promise.all([
      this.repo.list(workspaceId, repoId),
      this.repo.lastScan(workspaceId, repoId),
    ]);
    return {
      items: rows.map((r) => toConventionItemDto(r, repo)),
      last_scan: scan ? toScanDto(scan) : null,
    };
  }

  /** Code-only sampling: configs + top-N ranked files, read safely from the clone. */
  private async sample(repo: RepoRef): Promise<SampledFile[]> {
    if (!repo.clonePath) throw new RepoNotIndexedError();
    const paths = await this.container.repoIntel.getConventionSamples(repo.id, SAMPLE_FILES);
    if (paths.length === 0) throw new RepoNotIndexedError();

    const files: SampledFile[] = [];
    for (const p of configCandidatePaths(paths)) {
      const content = await readContainedFile(repo.clonePath, p);
      if (content !== null && content.trim()) files.push({ path: p, content, kind: 'config' });
    }
    for (const p of paths) {
      const content = await readContainedFile(repo.clonePath, p);
      if (content !== null && content.trim()) files.push({ path: p, content, kind: 'source' });
    }
    return capFiles(files);
  }

  async extract(workspaceId: string, repoId: string): Promise<ConventionList> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const files = await this.sample(repo);
    const sampleFiles = files.filter((f) => f.kind === 'source').length;

    let candidates: ConventionExtraction['candidates'];
    try {
      const choice =
        (await getFeatureModelOverride(this.container, workspaceId, 'conventions')) ??
        defaultFeatureModel('conventions');
      const llm = await this.container.llm(choice.provider);
      const res = await llm.completeStructured({
        model: choice.model,
        schema: ConventionExtraction,
        schemaName: EXTRACTION_SCHEMA_NAME,
        messages: buildExtractionPrompt(repo.fullName, files),
        temperature: LLM_TEMPERATURE,
        timeoutMs: LLM_TIMEOUT_MS,
      });
      candidates = res.data.candidates;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.repo.insertScan(workspaceId, repoId, {
        status: 'failed',
        sampleFiles,
        proposed: 0,
        dropped: 0,
        error: message,
      });
      throw new ExtractionFailedError(message);
    }

    const { kept, dropped } = verifyCandidates(candidates, files);
    const existing = (await this.repo.list(workspaceId, repoId)).filter((r) => r.status !== 'pending');
    const { kept: fresh } = dedupeCandidates(
      kept,
      existing.map((r) => r.rule),
    );

    await this.repo.replacePending(
      workspaceId,
      repoId,
      fresh.map((c) => ({
        rule: c.rule,
        category: c.category,
        evidencePath: c.evidence_path,
        evidenceSnippet: c.evidence_snippet,
        evidenceLineStart: c.lines.start,
        evidenceLineEnd: c.lines.end,
        confidence: c.confidence,
      })),
      { status: 'done', sampleFiles, proposed: candidates.length, dropped },
    );
    return this.list(workspaceId, repoId);
  }

  async patch(
    workspaceId: string,
    repoId: string,
    id: string,
    patch: ConventionPatch,
  ): Promise<ConventionItem> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const row = await this.repo.update(workspaceId, repoId, id, patch);
    if (!row) throw new NotFoundError('Convention not found');
    return toConventionItemDto(row, repo);
  }

  /** Accepted rows for `ids` (default: all accepted); throws if any id is not accepted. */
  private async acceptedRows(workspaceId: string, repoId: string, ids?: string[]) {
    if (!ids) {
      return (await this.repo.list(workspaceId, repoId)).filter((r) => r.status === 'accepted');
    }
    const rows = await this.repo.getMany(workspaceId, repoId, ids);
    const ok = new Set(rows.filter((r) => r.status === 'accepted').map((r) => r.id));
    const bad = ids.filter((id) => !ok.has(id));
    if (bad.length > 0) throw new ConventionNotAcceptedError(bad);
    return rows;
  }

  async skillDraft(workspaceId: string, repoId: string, ids?: string[]): Promise<ConventionSkillDraft> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const rows = await this.acceptedRows(workspaceId, repoId, ids);
    if (rows.length === 0) throw new ConventionNotAcceptedError([]);
    const name = (await this.repo.skillNameTaken(workspaceId, DEFAULT_SKILL_NAME))
      ? `${slugify(repo.name)}-conventions`
      : DEFAULT_SKILL_NAME;
    return { ...buildSkillDraft(name, repo.fullName, rows), convention_ids: rows.map((r) => r.id) };
  }

  async createSkill(workspaceId: string, repoId: string, input: ConventionSkillCreate): Promise<Skill> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const rows = await this.acceptedRows(workspaceId, repoId, input.convention_ids);
    const evidenceFiles = [...new Set(rows.map((r) => r.evidencePath).filter((p): p is string => !!p))];
    const skill = await composeSkills(this.container).createSkill.execute(
      { workspaceId },
      {
        name: input.name,
        description: input.description,
        type: 'convention',
        body: input.body,
        enabled: input.enabled ?? false,
      },
      { source: 'extracted', message: `Extracted from ${repo.fullName}`, evidenceFiles },
    );
    return toSkillDto(skill);
  }
}
