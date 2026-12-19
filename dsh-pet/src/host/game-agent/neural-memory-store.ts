import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { NeuralMemoryIndex, type EpisodicMemory, type MemoryEvidence } from './neural-memory.ts';

interface PersistedNeuralMemory {
  version: 1;
  items: EpisodicMemory[];
}

/**
 * Local-first verified episodic memory store.
 * Candidate observations stay untrusted until explicitly verified.
 * Raw frames/audio are never persisted; only bounded summaries and provenance are stored.
 */
export class NeuralMemoryStore {
  #index = new NeuralMemoryIndex();
  #loaded = false;
  #loadPromise: Promise<void> | undefined;
  #writeQueue: Promise<void> = Promise.resolve();
  readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  async load(): Promise<void> {
    if (this.#loaded) return;
    if (this.#loadPromise) return this.#loadPromise;
    this.#loadPromise = this.#readPersisted();
    try {
      await this.#loadPromise;
    } finally {
      this.#loadPromise = undefined;
    }
  }

  async #readPersisted(): Promise<void> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.#loaded = true;
        return;
      }
      throw error;
    }

    let parsed: PersistedNeuralMemory;
    try {
      parsed = JSON.parse(raw) as PersistedNeuralMemory;
    } catch {
      throw new Error('neural-memory-store-corrupt');
    }
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.items) || parsed.items.length > 5000) {
      throw new Error('neural-memory-store-version-unsupported');
    }

    for (const item of parsed.items) {
      if (!item || typeof item.id !== 'string' || !Array.isArray(item.evidence)) {
        throw new Error('neural-memory-store-invalid-record');
      }
      const candidate = this.#index.addCandidate({
        id: item.id,
        sessionId: item.sessionId,
        topicId: item.topicId,
        evidence: item.evidence as MemoryEvidence[],
        now: item.createdAt,
      });
      if (item.status === 'verified') {
        this.#index.verify(
          item.id,
          item.verificationNote ?? 'restored verified memory',
          item.verifiedAt ?? item.createdAt,
        );
      } else if (item.status === 'rejected') {
        this.#index.reject(item.id, item.verificationNote ?? 'restored rejected memory');
      } else if (item.status !== 'candidate') {
        throw new Error('neural-memory-store-invalid-status');
      }
      void candidate;
    }
    this.#loaded = true;
  }

  async addCandidate(input: {
    id: string;
    sessionId: string;
    topicId: string;
    evidence: readonly MemoryEvidence[];
    now?: number;
  }): Promise<EpisodicMemory> {
    await this.load();
    const item = this.#index.addCandidate(input);
    await this.#persist();
    return item;
  }

  async verify(id: string, note: string, now = Date.now()): Promise<EpisodicMemory> {
    await this.load();
    const item = this.#index.verify(id, note, now);
    await this.#persist();
    return item;
  }

  async reject(id: string, note: string): Promise<EpisodicMemory> {
    await this.load();
    const item = this.#index.reject(id, note);
    await this.#persist();
    return item;
  }

  async list(options: { topicId?: string; includeCandidates?: boolean } = {}): Promise<EpisodicMemory[]> {
    await this.load();
    return this.#index
      .list()
      .filter(
        (item) =>
          (!options.topicId || item.topicId === options.topicId) &&
          (options.includeCandidates === true || item.status === 'verified'),
      );
  }

  async retrieve(topicId: string): Promise<EpisodicMemory[]> {
    await this.load();
    return this.#index.retrieve(topicId);
  }

  async #persist(): Promise<void> {
    const snapshot: PersistedNeuralMemory = { version: 1, items: this.#index.list() };
    const write = async (): Promise<void> => {
      await mkdir(dirname(this.file), { recursive: true });
      const temporary = this.file + '.tmp';
      await writeFile(temporary, JSON.stringify(snapshot, null, 2), { encoding: 'utf8', mode: 0o600 });
      await rename(temporary, this.file);
    };
    const pending = this.#writeQueue.then(write, write);
    this.#writeQueue = pending.catch(() => undefined);
    await pending;
  }
}
