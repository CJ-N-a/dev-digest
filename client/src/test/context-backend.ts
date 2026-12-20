/* Test support: an in-memory stand-in for the Project Context API, installed on a mocked
   `api` object (`vi.mock("@/lib/api")`). GETs answer from `state`; PUTs of document sets and
   GETs of one set can be held (`hold`) and settled by hand, so tests can finish requests in
   any order. Expected numbers always come from the fixtures below, never from the code. */
import { vi } from "vitest";
import type { ContextDocument, DocumentSet, InheritedDocument } from "@devdigest/shared";

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const REPO_1 = {
  id: "r1",
  workspace_id: "w1",
  owner: "acme",
  name: "blog",
  full_name: "acme/blog",
  default_branch: "main",
  clone_path: "/tmp/blog",
  last_polled_at: null,
  created_by: null,
};
export const REPO_2 = { ...REPO_1, id: "r2", name: "shop", full_name: "acme/shop" };

export const doc = (
  path: string,
  tokens: number | null,
  status: ContextDocument["status"] = "ok",
  label: ContextDocument["label"] = null,
): ContextDocument => ({ path, label, tokens, status });

/** Repository 1: tokens are chosen so every sum in a test is easy to check by hand. */
export const DOCS_R1: ContextDocument[] = [
  doc("README.md", 100, "ok", "docs"),
  doc("docs/a.md", 40, "ok", "docs"),
  doc("docs/c.md", 20, "ok", "docs"),
  doc("specs/b.md", 60, "ok", "specs"),
  doc("big.md", null, "too_large"),
  doc("bin.md", null, "unreadable"),
];
export const DOCS_R2: ContextDocument[] = [doc("only-in-shop.md", 7), doc("guide/setup.md", 9)];

export interface BackendState {
  repos: unknown[];
  documents: Record<string, ContextDocument[]>;
  /** key `${kind}:${id}:${repoId}` → saved paths */
  sets: Record<string, string[]>;
  inherited: Record<string, InheritedDocument[]>;
  texts: Record<string, string>;
  /** PUTs wait for `settlePut` while true. */
  holdPuts: boolean;
  /** GETs of a document set wait for `settleSetGet` while true. */
  holdSetGets: boolean;
  puts: { url: string; body: { repo_id: string; paths: string[] }; d: Deferred<DocumentSet> }[];
  setGets: { url: string; d: Deferred<DocumentSet> }[];
  /** URL prefix → error to throw instead of answering. */
  failGet: Record<string, unknown>;
}

export function newBackend(): BackendState {
  return {
    repos: [REPO_1, REPO_2],
    documents: { r1: DOCS_R1, r2: DOCS_R2 },
    sets: {},
    inherited: {},
    texts: {},
    holdPuts: false,
    holdSetGets: false,
    puts: [],
    setGets: [],
    failGet: {},
  };
}

const setKey = (url: string, repoId: string) => {
  const m = url.match(/^\/(agent|skill)s\/([^/]+)\/context/);
  return `${m![1]}:${m![2]}:${repoId}`;
}

export function buildSet(st: BackendState, key: string, repoId: string, paths: string[]): DocumentSet {
  const byPath = new Map((st.documents[repoId] ?? []).map((d) => [d.path, d]));
  const items = paths.map((p) => byPath.get(p) ?? doc(p, null, "missing"));
  const inherited = st.inherited[key] ?? [];
  const own = new Set(paths);
  const sum = (d: ContextDocument) => (d.status === "ok" ? (d.tokens ?? 0) : 0);
  const total =
    items.reduce((n, d) => n + sum(d), 0) +
    inherited.filter((d) => !own.has(d.path)).reduce((n, d) => n + sum(d), 0);
  return { items, ...(key.startsWith("agent:") ? { inherited } : {}), total_tokens: total };
}

type Api = Record<"get" | "put" | "post" | "patch" | "del", ReturnType<typeof vi.fn>>;

/** Wire the fake onto a mocked api. Call in `beforeEach` after resetting the mocks. */
export function installBackend(api: Api, st: BackendState) {
  api.get.mockImplementation(async (url: string) => {
    for (const [prefix, err] of Object.entries(st.failGet)) if (url.startsWith(prefix)) throw err;
    if (url === "/repos") return st.repos;
    let m = url.match(/^\/repos\/([^/]+)\/context\/document\?path=(.*)$/);
    if (m) {
      const path = decodeURIComponent(m[2]!);
      return { path, text: st.texts[path] ?? `# ${path}\n\nbody of ${path}` };
    }
    m = url.match(/^\/repos\/([^/]+)\/context$/);
    if (m) {
      const documents = (st.documents[m[1]!] ?? []).map((d) => ({ ...d, used_by_agents: 0 }));
      const total = documents.reduce((n, d) => n + (d.status === "ok" ? (d.tokens ?? 0) : 0), 0);
      return { documents, total_tokens: total };
    }
    m = url.match(/^\/(agent|skill)s\/[^/]+\/context\?repo_id=(.*)$/);
    if (m) {
      const repoId = decodeURIComponent(m[2]!);
      const key = setKey(url, repoId);
      const snapshot = buildSet(st, key, repoId, st.sets[key] ?? []);
      if (st.holdSetGets) {
        const d = deferred<DocumentSet>();
        st.setGets.push({ url, d });
        return d.promise;
      }
      return snapshot;
    }
    throw new Error(`unexpected GET ${url}`);
  });
  api.put.mockImplementation(async (url: string, body: { repo_id: string; paths: string[] }) => {
    const d = deferred<DocumentSet>();
    st.puts.push({ url, body, d });
    if (!st.holdPuts) settlePut(st, st.puts.length - 1, "ok");
    return d.promise;
  });
}

/** Finish the n-th PUT: success stores the paths (the server's new truth); failure rejects. */
export function settlePut(st: BackendState, index: number, outcome: "ok" | "fail", error: unknown = new Error("save failed")) {
  const p = st.puts[index]!;
  if (outcome === "fail") {
    p.d.reject(error);
    return;
  }
  const key = setKey(p.url, p.body.repo_id);
  st.sets[key] = p.body.paths;
  p.d.resolve(buildSet(st, key, p.body.repo_id, p.body.paths));
}

/** Answer a held GET of a document set with an explicit set of paths (maybe an outdated one). */
export function settleSetGet(st: BackendState, index: number, repoId: string, paths: string[]) {
  const g = st.setGets[index]!;
  g.d.resolve(buildSet(st, setKey(g.url, repoId), repoId, paths));
}
