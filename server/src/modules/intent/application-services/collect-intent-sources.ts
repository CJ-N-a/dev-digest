import { NotFoundError } from '../../../platform/errors.js';
import {
  INTENT_LIMITS,
  type ChangedFileOutline,
  type IntentSource,
} from '../domain-model/intent.js';
import {
  extractDocLinks,
  extractExternalTicketUrls,
  extractIssueRefs,
  outlineFromRawDiff,
} from '../domain-model/intent-refs.js';
import type {
  FetchedText,
  IntentSourceFetcher,
  PullSnapshot,
  PullSnapshotReader,
} from '../domain-services/ports.js';
import type { IntentContext } from './context.js';

export interface CollectedText {
  kind: IntentSource['kind'];
  ref: string | null;
  title?: string;
  text: string;
}

export interface CollectedIntentSources {
  pull: PullSnapshot;
  sources: IntentSource[];
  texts: CollectedText[];
  files: ChangedFileOutline[];
  unavailable: IntentSource[];
}

const FILES_NOT_SYNCED = 'PR files not synced yet — open the PR page';

/**
 * Collects every intent input in code (no model): title, description, linked
 * issues, same-repo spec docs and the changed-file outline. An unreachable
 * source is recorded as `unavailable`, never replaced by a guess.
 */
export class CollectIntentSources {
  constructor(
    private readonly reader: PullSnapshotReader,
    private readonly fetcher: IntentSourceFetcher,
  ) {}

  async execute(
    ctx: IntentContext,
    prId: string,
    opts: { rawDiff?: string } = {},
  ): Promise<CollectedIntentSources> {
    const pull = await this.reader.getPull(ctx.workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const sources: IntentSource[] = [];
    const texts: CollectedText[] = [];
    const L = INTENT_LIMITS;
    const body = pull.body ?? '';

    // title
    const title = pull.title.slice(0, L.titleChars);
    sources.push({ kind: 'title', ref: null, status: 'ok', chars: title.length, note: null });
    texts.push({ kind: 'title', ref: null, text: title });

    // description
    if (body.trim().length > 0) {
      const text = body.slice(0, L.descriptionChars);
      sources.push({
        kind: 'description',
        ref: null,
        status: 'ok',
        chars: text.length,
        note: body.length > L.descriptionChars ? 'truncated' : null,
      });
      texts.push({ kind: 'description', ref: null, text });
    } else {
      sources.push({ kind: 'description', ref: null, status: 'skipped', chars: 0, note: 'empty' });
    }

    // linked issues (GitHub API only, max 3)
    const refs = extractIssueRefs(body, pull.repo);
    let fetchedIssues = 0;
    for (const r of refs) {
      const same =
        r.owner.toLowerCase() === pull.repo.owner.toLowerCase() &&
        r.name.toLowerCase() === pull.repo.name.toLowerCase();
      const label = same ? `#${r.number}` : `${r.owner}/${r.name}#${r.number}`;
      if (fetchedIssues >= L.maxIssues) {
        sources.push({ kind: 'issue', ref: label, status: 'skipped', chars: 0, note: 'limit' });
        continue;
      }
      fetchedIssues++;
      const res = await this.fetcher.getIssue({ owner: r.owner, name: r.name }, r.number);
      this.record(sources, texts, 'issue', label, res, L.issueChars);
    }

    // external trackers: recorded as unavailable, never fetched
    for (const url of extractExternalTicketUrls(body).slice(0, L.maxExternalTickets)) {
      sources.push({
        kind: 'issue',
        ref: url,
        status: 'unavailable',
        chars: 0,
        note: 'external tracker not fetched',
      });
    }

    // same-repo spec docs read at the PR head SHA
    let readDocs = 0;
    for (const link of extractDocLinks(body, pull.repo)) {
      if ('skipped' in link) {
        sources.push({ kind: 'spec', ref: link.skipped, status: 'skipped', chars: 0, note: link.note });
        continue;
      }
      if (readDocs >= L.maxDocs) {
        sources.push({ kind: 'spec', ref: link.path, status: 'skipped', chars: 0, note: 'limit' });
        continue;
      }
      readDocs++;
      const res = await this.fetcher.readFile(pull.repo, link.path, pull.headSha);
      this.record(sources, texts, 'spec', link.path, res, L.docChars);
    }

    // changed files: hunk headers only
    const files = (
      opts.rawDiff !== undefined
        ? outlineFromRawDiff(opts.rawDiff)
        : await this.reader.listChangedFiles(ctx.workspaceId, prId)
    ).slice(0, L.maxFiles);
    if (files.length === 0) {
      sources.push({ kind: 'files', ref: null, status: 'unavailable', chars: 0, note: FILES_NOT_SYNCED });
    } else {
      const chars = files.reduce(
        (n, f) => n + f.path.length + f.hunkHeaders.reduce((m, h) => m + h.length, 0),
        0,
      );
      sources.push({ kind: 'files', ref: `${files.length} files`, status: 'ok', chars, note: null });
    }

    return { pull, sources, texts, files, unavailable: sources.filter((s) => s.status === 'unavailable') };
  }

  private record(
    sources: IntentSource[],
    texts: CollectedText[],
    kind: 'issue' | 'spec',
    ref: string,
    res: FetchedText,
    cap: number,
  ): void {
    if (res.status === 'unavailable') {
      sources.push({ kind, ref, status: 'unavailable', chars: 0, note: res.note });
      return;
    }
    const text = res.text.slice(0, cap);
    sources.push({
      kind,
      ref,
      status: 'ok',
      chars: text.length,
      note: res.text.length > cap ? 'truncated' : null,
    });
    texts.push({ kind, ref, ...(res.title ? { title: res.title } : {}), text });
  }
}
