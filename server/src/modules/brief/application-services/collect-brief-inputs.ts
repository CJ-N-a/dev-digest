import type { BriefInput, SmartDiffRole } from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import type { BlastRadiusView } from '../../blast/domain-model/blast-radius.js';
import type { PrIntent } from '../../intent/domain-model/intent.js';
import { classifyFile } from '../../smart-diff/domain-model/classify.js';
import { selectCurrentFindings } from '../../smart-diff/domain-model/smart-diff.js';
import { BRIEF_LIMITS } from '../domain-model/brief.js';
import { buildKnown, type KnownSets } from '../domain-model/known.js';
import { newSideRanges, type LineRange } from '../domain-model/ranges.js';
import type {
  BriefBlastSource,
  BriefFinding,
  BriefIntentSource,
  BriefPull,
  BriefPullReader,
} from '../domain-services/ports.js';
import type { BriefContext } from './context.js';

/** A changed file as the prompt sees it. There is deliberately no `patch` field. */
export interface BriefFileInput {
  path: string;
  role: SmartDiffRole;
  additions: number;
  deletions: number;
  ranges: LineRange[];
}

export interface CollectedBriefInputs {
  pull: BriefPull;
  title: string;
  /** Capped description; null when the PR has none. */
  description: string | null;
  intent: PrIntent | null;
  blast: BlastRadiusView | null;
  files: BriefFileInput[];
  /** Changed files beyond the first `BRIEF_LIMITS.maxFiles` (by size of change). */
  omittedFiles: number;
  findings: BriefFinding[];
  known: KnownSets;
  inputs: BriefInput[];
}

/** Collects every brief input in code (no model); a missing source is recorded, never guessed. */
export class CollectBriefInputs {
  constructor(
    private readonly reader: BriefPullReader,
    private readonly intents: BriefIntentSource,
    private readonly blast: BriefBlastSource,
  ) {}

  async execute(ctx: BriefContext, prId: string): Promise<CollectedBriefInputs> {
    const L = BRIEF_LIMITS;
    const pull = await this.reader.getPull(ctx.workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const inputs: BriefInput[] = [];

    // title: never missing
    const title = pull.title.slice(0, L.titleChars);
    inputs.push(
      pull.title.length > L.titleChars
        ? { kind: 'title', ref: null, status: 'shortened', note: `cut to ${L.titleChars} characters` }
        : { kind: 'title', ref: null, status: 'ok', note: null },
    );

    // description
    const body = pull.body ?? '';
    let description: string | null = null;
    if (body.trim().length === 0) {
      inputs.push({ kind: 'description', ref: null, status: 'missing', note: 'empty' });
    } else {
      description = body.slice(0, L.descriptionChars);
      inputs.push(
        body.length > L.descriptionChars
          ? { kind: 'description', ref: null, status: 'shortened', note: `cut to ${L.descriptionChars} characters` }
          : { kind: 'description', ref: null, status: 'ok', note: null },
      );
    }

    // intent
    const stored = await this.intents.get(ctx.workspaceId, prId);
    const intent = stored ?? null;
    if (!intent) {
      inputs.push({ kind: 'intent', ref: null, status: 'missing', note: 'not derived' });
    } else if (intent.headSha !== pull.headSha) {
      inputs.push({ kind: 'intent', ref: null, status: 'out_of_date', note: 'derived for an older commit' });
    } else {
      inputs.push({ kind: 'intent', ref: null, status: 'ok', note: null });
    }

    // blast radius
    let blast: BlastRadiusView | null = null;
    try {
      blast = await this.blast.read(ctx.workspaceId, prId);
    } catch {
      blast = null;
    }
    if (!blast) {
      inputs.push({ kind: 'blast', ref: null, status: 'missing', note: 'could not be read' });
    } else if (blast.degraded) {
      inputs.push({ kind: 'blast', ref: null, status: 'incomplete', note: blast.reason ?? 'no_data' });
    } else {
      inputs.push({ kind: 'blast', ref: null, status: 'ok', note: null });
    }

    // changed files: roles, stats and new-side line ranges (numbers only)
    const all = await this.reader.listFiles(ctx.workspaceId, prId);
    // Known lines use every hunk (AC-74); only the prompt is capped per file.
    const allRanges = all.map((f) => newSideRanges(f.patch, Number.POSITIVE_INFINITY));
    const knownFiles = all.map((f, i) => ({ path: f.path, ranges: allRanges[i]! }));
    const withRanges: BriefFileInput[] = all.map((f, i) => ({
      path: f.path,
      role: classifyFile(f.path),
      additions: f.additions,
      deletions: f.deletions,
      ranges: allRanges[i]!.slice(0, L.maxRangesPerFile),
    }));
    const files = pickLargest(withRanges, L.maxFiles);
    const omittedFiles = withRanges.length - files.length;
    inputs.push({
      kind: 'files',
      ref: `${withRanges.length} files`,
      status: omittedFiles > 0 ? 'shortened' : 'ok',
      note: omittedFiles > 0 ? `${omittedFiles} more files not shown` : null,
    });

    // current findings
    const findings = selectCurrentFindings(await this.reader.listReviewFindings(ctx.workspaceId, prId));
    inputs.push(
      findings.length === 0
        ? { kind: 'findings', ref: null, status: 'missing', note: 'no review findings' }
        : { kind: 'findings', ref: `${findings.length} findings`, status: 'ok', note: null },
    );

    return {
      pull,
      title,
      description,
      intent,
      blast,
      files,
      omittedFiles,
      findings,
      known: buildKnown(knownFiles, blast, findings),
      inputs,
    };
  }
}

/** The `max` files with the largest change, kept in their original order. */
function pickLargest(files: BriefFileInput[], max: number): BriefFileInput[] {
  if (files.length <= max) return files;
  const keep = new Set(
    files
      .map((f, i) => ({ i, size: f.additions + f.deletions }))
      .sort((a, b) => b.size - a.size || a.i - b.i)
      .slice(0, max)
      .map((x) => x.i),
  );
  return files.filter((_, i) => keep.has(i));
}
