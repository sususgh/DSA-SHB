/**
 * BigFish Neural Memory v1 — verified episodic memory core.
 *
 * This is a deterministic memory/validation layer, not neural-network training.
 * Model-produced observations enter as candidates and cannot become trusted
 * memories until confidence and human/independent verification gates pass.
 */
export type MemoryModality = 'vision' | 'audio' | 'text' | 'action';
export type MemoryStatus = 'candidate' | 'verified' | 'rejected';
export interface MemoryEvidence {
  readonly modality: MemoryModality;
  readonly sourceId: string;
  readonly observedAt: number;
  readonly modelId: string;
  readonly confidence: number;
  readonly summary: string;
}
export interface EpisodicMemory {
  readonly id: string;
  readonly sessionId: string;
  readonly topicId: string;
  readonly evidence: readonly MemoryEvidence[];
  readonly status: MemoryStatus;
  readonly createdAt: number;
  readonly verifiedAt?: number;
  readonly verificationNote?: string;
}
export interface MemoryPolicy {
  readonly minConfidence: number;
  readonly maxItems: number;
  readonly maxSummaryLength: number;
}
export const DEFAULT_MEMORY_POLICY: MemoryPolicy = Object.freeze({
  minConfidence: 0.85,
  maxItems: 5000,
  maxSummaryLength: 1000,
});

export class NeuralMemoryIndex {
  declare private items: Map<string, EpisodicMemory>;
  declare readonly policy: MemoryPolicy;

  constructor(policy: MemoryPolicy = DEFAULT_MEMORY_POLICY) {
    this.policy = policy;
    this.items = new Map<string, EpisodicMemory>();
    if (
      policy.minConfidence < 0 ||
      policy.minConfidence > 1 ||
      !Number.isInteger(policy.maxItems) ||
      policy.maxItems < 1 ||
      !Number.isInteger(policy.maxSummaryLength) ||
      policy.maxSummaryLength < 1
    ) {
      throw new Error('invalid-memory-policy');
    }
  }

  addCandidate(input: {
    id: string;
    sessionId: string;
    topicId: string;
    evidence: readonly MemoryEvidence[];
    now?: number;
  }): EpisodicMemory {
    if (
      !input ||
      typeof input.id !== 'string' ||
      typeof input.sessionId !== 'string' ||
      typeof input.topicId !== 'string' ||
      !input.id.trim() ||
      !input.sessionId.trim() ||
      !input.topicId.trim() ||
      input.id.length > 128 ||
      input.sessionId.length > 128 ||
      input.topicId.length > 128
    )
      throw new Error('invalid-memory-identity');
    if (!Array.isArray(input.evidence) || !input.evidence.length || input.evidence.length > 16) {
      throw new Error('invalid-memory-evidence-count');
    }
    if (this.items.has(input.id)) return this.items.get(input.id)!;
    const evidence = input.evidence.map((item) => {
      if (!['vision', 'audio', 'text', 'action'].includes(item.modality)) throw new Error('invalid-memory-modality');
      if (
        typeof item.sourceId !== 'string' ||
        typeof item.modelId !== 'string' ||
        typeof item.summary !== 'string' ||
        !item.sourceId.trim() ||
        !item.modelId.trim()
      ) {
        throw new Error('invalid-memory-provenance');
      }
      if (
        !Number.isFinite(item.observedAt) ||
        item.observedAt < 0 ||
        !Number.isFinite(item.confidence) ||
        item.confidence < 0 ||
        item.confidence > 1
      ) {
        throw new Error('invalid-memory-evidence');
      }
      const summary = item.summary.trim().slice(0, this.policy.maxSummaryLength);
      if (!summary) throw new Error('empty-memory-summary');
      return Object.freeze({ ...item, summary });
    });
    const memory: EpisodicMemory = Object.freeze({
      id: input.id,
      sessionId: input.sessionId,
      topicId: input.topicId,
      evidence: Object.freeze(evidence),
      status: 'candidate',
      createdAt: input.now ?? Date.now(),
    });
    this.items.set(memory.id, memory);
    this.trim();
    return memory;
  }

  verify(id: string, note: string, now = Date.now()): EpisodicMemory {
    const item = this.require(id);
    if (item.status !== 'candidate') throw new Error('memory-not-candidate');
    if (item.evidence.some((e) => e.confidence < this.policy.minConfidence)) {
      throw new Error('memory-confidence-below-threshold');
    }
    if (!note.trim()) throw new Error('verification-note-required');
    const verified: EpisodicMemory = Object.freeze({
      ...item,
      status: 'verified',
      verifiedAt: now,
      verificationNote: note.trim().slice(0, 500),
    });
    this.items.set(id, verified);
    return verified;
  }

  reject(id: string, note: string): EpisodicMemory {
    const item = this.require(id);
    if (item.status !== 'candidate') throw new Error('memory-not-candidate');
    const rejected: EpisodicMemory = Object.freeze({
      ...item,
      status: 'rejected',
      verificationNote: note.trim().slice(0, 500),
    });
    this.items.set(id, rejected);
    return rejected;
  }

  /** Retrieval defaults to trusted memories only; candidates require explicit opt-in. */
  retrieve(topicId: string, includeCandidates = false): EpisodicMemory[] {
    return [...this.items.values()]
      .filter(
        (item) =>
          item.topicId === topicId &&
          (item.status === 'verified' || (includeCandidates && item.status === 'candidate')),
      )
      .sort((a, b) => (b.verifiedAt ?? b.createdAt) - (a.verifiedAt ?? a.createdAt));
  }

  get(id: string): EpisodicMemory | undefined {
    return this.items.get(id);
  }
  list(): EpisodicMemory[] {
    return [...this.items.values()].sort((a, b) => b.createdAt - a.createdAt);
  }
  get size(): number {
    return this.items.size;
  }

  private require(id: string): EpisodicMemory {
    const item = this.items.get(id);
    if (!item) throw new Error('memory-not-found');
    return item;
  }
  private trim(): void {
    while (this.items.size > this.policy.maxItems) {
      const oldest = [...this.items.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
      if (oldest) this.items.delete(oldest.id);
    }
  }
}
