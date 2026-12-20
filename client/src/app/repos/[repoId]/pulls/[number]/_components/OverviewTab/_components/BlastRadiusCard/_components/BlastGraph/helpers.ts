import type { BlastRadiusResponse } from "@devdigest/shared";
import { GRAPH_COLUMN_X, GRAPH_NODE_HEIGHT, GRAPH_NODE_WIDTH, GRAPH_ROW_GAP } from "./constants";

export interface GraphNode {
  id: string;
  column: 0 | 1 | 2;
  label: string;
  title: string;
  x: number;
  y: number;
}
export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  d: string;
}

export function truncateLabel(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

const COLUMNS = [0, 1, 2] as const;

function edgePath(a: GraphNode, b: GraphNode): string {
  const x1 = a.x + GRAPH_NODE_WIDTH;
  const y1 = a.y + GRAPH_NODE_HEIGHT / 2;
  const x2 = b.x;
  const y2 = b.y + GRAPH_NODE_HEIGHT / 2;
  const mx = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
}

/** Three columns: changed symbols → callers → endpoints, laid out on a fixed grid. */
export function buildBlastGraph(b: BlastRadiusResponse): { nodes: GraphNode[]; edges: GraphEdge[]; height: number } {
  const cols: Array<Array<Omit<GraphNode, "x" | "y">>> = [[], [], []];
  const links: Array<[string, string]> = [];
  const seen = new Set<string>();
  const add = (column: 0 | 1 | 2, id: string, label: string, title: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    cols[column]!.push({ id, column, label, title });
  };

  for (const d of b.downstream) add(0, `s:${d.symbol}`, d.symbol, d.symbol);
  for (const d of b.downstream) {
    for (const c of d.callers) {
      add(1, `c:${c.file}#${c.name}`, c.name, `${c.file}:${c.line}`);
      links.push([`s:${d.symbol}`, `c:${c.file}#${c.name}`]);
    }
  }
  const endpoints = new Set<string>();
  for (const d of b.downstream) {
    for (const c of d.callers) {
      for (const e of b.caller_facts[c.file]?.endpoints ?? []) {
        endpoints.add(e);
        links.push([`c:${c.file}#${c.name}`, `e:${e}`]);
      }
    }
  }
  [...endpoints].sort().forEach((e) => add(2, `e:${e}`, e, e));

  const nodes: GraphNode[] = [];
  for (const column of COLUMNS) {
    cols[column]!.forEach((n, i) => {
      nodes.push({ ...n, x: GRAPH_COLUMN_X[column], y: i * (GRAPH_NODE_HEIGHT + GRAPH_ROW_GAP) });
    });
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges: GraphEdge[] = [];
  const edgeSeen = new Set<string>();
  for (const [from, to] of links) {
    const id = `${from}->${to}`;
    const a = byId.get(from);
    const z = byId.get(to);
    if (edgeSeen.has(id) || !a || !z) continue;
    edgeSeen.add(id);
    edges.push({ id, from, to, d: edgePath(a, z) });
  }
  const tallest = Math.max(0, ...cols.map((c) => c.length));
  const height = tallest === 0 ? 0 : tallest * GRAPH_NODE_HEIGHT + (tallest - 1) * GRAPH_ROW_GAP;
  return { nodes, edges, height };
}
