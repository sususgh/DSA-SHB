/**
 * BigFish Neural Memory Engine
 *
 * Hybrid memory graph: shared knowledge + per-pet private episodic memory.
 * This first version is deliberately conservative: extracted memories are pending
 * until confirmed; only approved memories can be recalled into a prompt.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChatMemoryProvider, ChatRequest, CaptureTurn, RecallRequest } from '../chat-memory-provider.ts';

export type MemoryScope = 'shared' | 'pet';
export type MemoryStatus = 'pending' | 'approved' | 'rejected';

export interface MemoryNode {
  id: string;
  scope: MemoryScope;
  petId?: string;
  kind: 'preference' | 'project' | 'fact' | 'episode';
  content: string;
  status: MemoryStatus;
  confidence: number;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  accessCount: number;
}

export interface MemoryEdge {
  from: string;
  to: string;
  relation: 'related' | 'same-topic' | 'supports';
  weight: number;
}

interface MemoryGraph {
  version: 1;
  nodes: MemoryNode[];
  edges: MemoryEdge[];
}

const EMPTY: MemoryGraph = { version: 1, nodes: [], edges: [] };
const MAX_NODES = 5000;
const MAX_CONTENT = 1200;
const TOKEN = /[\p{L}\p{N}]{2,}/gu;

function tokens(value: string): Set<string> {
  const chunks = value.toLocaleLowerCase().match(/[\\p{Script=Han}]+|[\\p{L}\\p{N}]+/gu) ?? [];
  const result = new Set<string>();
  for (const chunk of chunks) {
    if (/^\\p{Script=Han}+$/u.test(chunk)) {
      const chars = Array.from(chunk);
      if (chars.length === 1) result.add(chars[0]!);
      for (let i = 0; i < chars.length - 1; i++) result.add(chars[i]! + chars[i + 1]!);
    } else if (chunk.length > 1) result.add(chunk);
  }
  return result;
}

function stableId(scope: MemoryScope, petId: string | undefined, content: string): string {
  // Deterministic FNV-1a hash; not used as a security primitive.
  let hash = 0x811c9dc5;
  for (const char of (scope + ':' + (petId ?? '') + ':' + content.toLocaleLowerCase())) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return 'mem-' + (hash >>> 0).toString(16);
}

function safeGraph(value: unknown): MemoryGraph {
  if (!value || typeof value !== 'object') return { ...EMPTY, nodes: [], edges: [] };
  const graph = value as Partial<MemoryGraph>;
  return {
    version: 1,
    nodes: Array.isArray(graph.nodes) ? graph.nodes.filter((n): n is MemoryNode =>
      !!n && typeof n.id === 'string' && typeof n.content === 'string' &&
      (n.scope === 'shared' || n.scope === 'pet') &&
      (n.status === 'pending' || n.status === 'approved' || n.status === 'rejected'),
    ).slice(-MAX_NODES) : [],
    edges: Array.isArray(graph.edges) ? graph.edges.filter((e): e is MemoryEdge =>
      !!e && typeof e.from === 'string' && typeof e.to === 'string' &&
      Number.isFinite(e.weight),
    ) : [],
  };
}

function extractCandidate(turn: CaptureTurn): Omit<MemoryNode, 'id' | 'status' | 'createdAt' | 'updatedAt' | 'accessCount'> | undefined {
  const text = turn.userText.trim().replace(/\s+/g, ' ');
  if (text.length < 12 || text.length > MAX_CONTENT) return undefined;
  // Do not turn arbitrary small talk into long-term memory.
  const durable = /我(喜欢|偏好|希望|想要|正在|负责|习惯|不喜欢)|以后|记住|不要忘记|项目|必须保留|请保留|我的目标|长期目标|我使用|我在用/u.test(text);
  if (!durable) return undefined;
  const preference = /喜欢|偏好|希望|习惯|不喜欢|不要/u.test(text);
  const project = /项目|开发|仓库|代码|功能|版本/u.test(text);
  const scope: MemoryScope = preference || /以后|长期目标|我使用|我在用/u.test(text) ? 'shared' : 'pet';
  const tags = [...tokens(text)].slice(0, 12);
  return {
    scope,
    ...(scope === 'pet' ? { petId: turn.petId } : {}),
    kind: preference ? 'preference' : project ? 'project' : 'fact',
    content: text,
    confidence: 0.72,
    tags,
  };
}

export class BigFishNeuralMemory {
  private readonly path: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(userRoot: string) {
    this.path = join(userRoot, 'bigfish-neural-memory.json');
  }

  private async read(): Promise<MemoryGraph> {
    let raw: string;
    try { raw = await readFile(this.path, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ...EMPTY, nodes: [], edges: [] };
      throw error;
    }
    // Corruption must fail closed; never silently replace an unreadable graph with an empty one.
    return safeGraph(JSON.parse(raw));
  }

  private async write(graph: MemoryGraph): Promise<void> {
    await mkdir(join(this.path, '..'), { recursive: true });
    const temp = this.path + '.tmp';
    await writeFile(temp, JSON.stringify(graph, null, 2), 'utf8');
    await rename(temp, this.path);
  }

  private async mutate<T>(fn: (graph: MemoryGraph) => T | Promise<T>): Promise<T> {
    let result!: T;
    const run = this.queue.then(async () => {
      const graph = await this.read();
      result = await fn(graph);
      await this.write(graph);
    });
    this.queue = run.then(() => undefined, () => undefined);
    await run;
    return result;
  }

  async capture(turn: CaptureTurn): Promise<void> {
    const candidate = extractCandidate(turn);
    if (!candidate) return;
    await this.mutate((graph) => {
      const id = stableId(candidate.scope, candidate.petId, candidate.content);
      const existing = graph.nodes.find((n) => n.id === id);
      if (existing) {
        existing.updatedAt = turn.ts;
        existing.confidence = Math.min(0.98, existing.confidence + 0.04);
        return;
      }
      const node: MemoryNode = {
        ...candidate, id, status: 'pending', createdAt: turn.ts, updatedAt: turn.ts, accessCount: 0,
      };
      const related = graph.nodes.filter((n) =>
        n.status !== 'rejected' &&
        (n.scope === 'shared' || n.petId === turn.petId) &&
        [...tokens(n.content)].some((token) => candidate.tags.includes(token)),
      ).slice(-8);
      graph.nodes.push(node);
      for (const other of related) {
        graph.edges.push({ from: node.id, to: other.id, relation: 'related', weight: 0.35 });
      }
      graph.nodes = graph.nodes.slice(-MAX_NODES);
      graph.edges = graph.edges.slice(-MAX_NODES * 4);
    });
  }

  async recall(req: RecallRequest): Promise<ChatRequest | undefined> {
    const graph = await this.read();
    const query = tokens(req.userText);
    if (!query.size) return undefined;
    const candidates = graph.nodes
      .filter((node) => node.status === 'approved' &&
        (node.scope === 'shared' || node.petId === req.petId))
      .map((node) => {
        const words = tokens(node.content);
        let overlap = 0;
        for (const word of query) if (words.has(word) || node.tags.includes(word)) overlap++;
        const score = overlap / Math.max(1, Math.sqrt(query.size * words.size));
        return { node, score };
      })
      .filter((item) => item.score >= 0.12)
      .sort((a, b) => b.score - a.score || b.node.updatedAt - a.node.updatedAt)
      .slice(0, 6);
    if (!candidates.length) return undefined;
    const memoryText = candidates.map(({ node }) =>
      '- [' + node.kind + '] ' + node.content,
    ).join('\n');
    return {
      ...req.prepared,
      system: req.prepared.system +
        '\n\n[BigFish 已确认的长期记忆；仅作上下文参考，若与用户当前明确陈述冲突，以当前陈述为准]\n' +
        memoryText,
    };
  }

  async review(id: string, status: 'approved' | 'rejected'): Promise<boolean> {
    return this.mutate((graph) => {
      const node = graph.nodes.find((item) => item.id === id);
      if (!node) return false;
      node.status = status;
      node.updatedAt = Date.now();
      return true;
    });
  }

  async list(options: { status?: MemoryStatus; petId?: string } = {}): Promise<MemoryNode[]> {
    const graph = await this.read();
    return graph.nodes.filter((node) =>
      (options.status === undefined || node.status === options.status) &&
      (node.scope === 'shared' || options.petId === undefined || node.petId === options.petId),
    ).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async remove(id: string): Promise<boolean> {
    return this.mutate((graph) => {
      const before = graph.nodes.length;
      graph.nodes = graph.nodes.filter((node) => node.id !== id);
      graph.edges = graph.edges.filter((edge) => edge.from !== id && edge.to !== id);
      return graph.nodes.length !== before;
    });
  }
}

/** 内置 BigFish provider：共享知识 + 宠物私有记忆，待确认节点不参与召回。 */
export function createBigFishNeuralMemoryProvider(userRoot: string): ChatMemoryProvider {
  const engine = new BigFishNeuralMemory(userRoot);
  return {
    id: 'bigfish-neural',
    name: '大肥鱼神经记忆网络',
    recall: (req) => engine.recall(req),
    capture: (turn) => engine.capture(turn),
  };
}
