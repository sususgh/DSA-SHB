import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export type GameLearningEventKind = 'shot' | 'hit' | 'miss' | 'death' | 'enemy-seen' | 'movement';
export interface GameLearningEvent {
  readonly sessionId: string;
  readonly gameId: string;
  readonly kind: GameLearningEventKind;
  readonly at?: number;
  readonly enemyType?: string;
  readonly distance?: number;
  readonly reactionMs?: number;
  readonly movement?: { readonly x: number; readonly y: number };
}
export interface GameLearningStats {
  readonly gameId: string;
  readonly sessions: number;
  readonly shots: number;
  readonly hits: number;
  readonly misses: number;
  readonly deaths: number;
  readonly enemies: Readonly<Record<string, number>>;
  readonly movementSamples: number;
  readonly averageReactionMs: number | null;
  readonly accuracy: number | null;
  readonly updatedAt: number;
}
interface MutableStats {
  gameId: string;
  sessions: Set<string>;
  shots: number;
  hits: number;
  misses: number;
  deaths: number;
  enemies: Record<string, number>;
  movementSamples: number;
  reactionTotal: number;
  reactionSamples: number;
  updatedAt: number;
}
interface PersistedLearning {
  version: 1;
  games: Array<Omit<MutableStats, 'sessions'> & { sessions: string[] }>;
}

/** A local-first experience recorder. It stores compact outcomes, never raw screenshots. */
export class GameLearningStore {
  declare private games: Map<string, MutableStats>;
  declare private loaded: boolean;
  declare private loadPromise: Promise<void> | undefined;
  declare private writeQueue: Promise<void>;
  declare readonly file: string;

  constructor(file: string) {
    this.file = file;
    this.games = new Map<string, MutableStats>();
    this.loaded = false;
    this.loadPromise = undefined;
    this.writeQueue = Promise.resolve();
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.readPersisted();
    try {
      await this.loadPromise;
    } finally {
      this.loadPromise = undefined;
    }
  }

  private async readPersisted(): Promise<void> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.loaded = true;
        return;
      }
      throw error;
    }
    let parsed: PersistedLearning;
    try {
      parsed = JSON.parse(raw) as PersistedLearning;
    } catch {
      throw new Error('game-learning-store-corrupt');
    }
    if (parsed.version !== 1 || !Array.isArray(parsed.games)) {
      throw new Error('game-learning-store-version-unsupported');
    }
    for (const item of parsed.games) {
      if (!item || typeof item.gameId !== 'string' || !Array.isArray(item.sessions)) {
        throw new Error('game-learning-store-invalid-record');
      }
      this.games.set(item.gameId, { ...item, sessions: new Set(item.sessions) });
    }
    this.loaded = true;
  }

  async record(event: GameLearningEvent): Promise<GameLearningStats> {
    await this.load();
    validateEvent(event);
    const game = this.games.get(event.gameId) ?? createStats(event.gameId);
    game.sessions.add(event.sessionId);
    if (game.sessions.size > 1000) game.sessions.delete(game.sessions.values().next().value as string);
    game.updatedAt = event.at ?? Date.now();
    switch (event.kind) {
      case 'shot':
        game.shots += 1;
        break;
      case 'hit':
        game.hits += 1;
        break;
      case 'miss':
        game.misses += 1;
        break;
      case 'death':
        game.deaths += 1;
        break;
      case 'enemy-seen': {
        const enemy = normalizeLabel(event.enemyType ?? 'unknown');
        const key = Object.keys(game.enemies).length >= 64 && !(enemy in game.enemies) ? 'other' : enemy;
        game.enemies[key] = (game.enemies[key] ?? 0) + 1;
        break;
      }
      case 'movement':
        game.movementSamples += 1;
        break;
    }
    if (event.reactionMs !== undefined) {
      game.reactionTotal += event.reactionMs;
      game.reactionSamples += 1;
    }
    this.games.set(event.gameId, game);
    if (this.games.size > 100) {
      const oldest = [...this.games.values()]
        .filter((item) => item.gameId !== event.gameId)
        .sort((a, b) => a.updatedAt - b.updatedAt)[0];
      if (oldest) this.games.delete(oldest.gameId);
    }
    await this.persist();
    return toSnapshot(game);
  }

  get(gameId: string): GameLearningStats | undefined {
    const item = this.games.get(gameId);
    return item ? toSnapshot(item) : undefined;
  }

  list(): GameLearningStats[] {
    return [...this.games.values()].map(toSnapshot).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  private async persist(): Promise<void> {
    const snapshot: PersistedLearning = {
      version: 1,
      games: [...this.games.values()].map((item) => ({
        ...item,
        sessions: [...item.sessions],
      })),
    };
    const write = async (): Promise<void> => {
      await mkdir(dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      await writeFile(temporary, JSON.stringify(snapshot, null, 2), { encoding: 'utf8', mode: 0o600 });
      await rename(temporary, this.file);
    };
    const pending = this.writeQueue.then(write, write);
    this.writeQueue = pending.catch(() => undefined);
    await pending;
  }
}

export type GameAnalysisMode = 'local' | 'hybrid' | 'cloud';
export interface GameTokenBudget {
  readonly mode: GameAnalysisMode;
  readonly tokensUsedThisHour: number;
  readonly maxTokensPerHour: number;
}

/** Cloud analysis is opt-in and budget-capped; local analysis remains the safe fallback. */
export function mayUseCloudAnalysis(budget: GameTokenBudget, estimatedTokens: number): boolean {
  if (budget.mode === 'local') return false;
  if (!Number.isFinite(estimatedTokens) || estimatedTokens <= 0) return false;
  if (!Number.isFinite(budget.tokensUsedThisHour) || budget.tokensUsedThisHour < 0) return false;
  if (!Number.isFinite(budget.maxTokensPerHour) || budget.maxTokensPerHour <= 0) return false;
  return budget.tokensUsedThisHour + estimatedTokens <= budget.maxTokensPerHour;
}

function validateEvent(event: GameLearningEvent): void {
  if (!event || typeof event !== 'object') throw new Error('invalid-event');
  if (typeof event.sessionId !== 'string' || !event.sessionId.trim() || event.sessionId.length > 128)
    throw new Error('invalid-session-id');
  if (typeof event.gameId !== 'string' || !event.gameId.trim() || event.gameId.length > 128)
    throw new Error('invalid-game-id');
  if (!['shot', 'hit', 'miss', 'death', 'enemy-seen', 'movement'].includes(event.kind)) {
    throw new Error('invalid-event-kind');
  }
  if (event.enemyType !== undefined && typeof event.enemyType !== 'string') throw new Error('invalid-enemy-type');
  if (event.at !== undefined && (!Number.isFinite(event.at) || event.at < 0)) throw new Error('invalid-event-time');
  if (
    event.reactionMs !== undefined &&
    (!Number.isFinite(event.reactionMs) || event.reactionMs < 0 || event.reactionMs > 120_000)
  ) {
    throw new Error('invalid-reaction-time');
  }
  if (
    event.distance !== undefined &&
    (!Number.isFinite(event.distance) || event.distance < 0 || event.distance > 1_000_000)
  ) {
    throw new Error('invalid-distance');
  }
  if (event.movement && ![event.movement.x, event.movement.y].every(Number.isFinite)) {
    throw new Error('invalid-movement');
  }
}
function normalizeLabel(value: string): string {
  const label = value.trim().slice(0, 64);
  return label || 'unknown';
}
function createStats(gameId: string): MutableStats {
  return {
    gameId,
    sessions: new Set(),
    shots: 0,
    hits: 0,
    misses: 0,
    deaths: 0,
    enemies: {},
    movementSamples: 0,
    reactionTotal: 0,
    reactionSamples: 0,
    updatedAt: Date.now(),
  };
}
function toSnapshot(item: MutableStats): GameLearningStats {
  const attempts = item.hits + item.misses;
  return Object.freeze({
    gameId: item.gameId,
    sessions: item.sessions.size,
    shots: item.shots,
    hits: item.hits,
    misses: item.misses,
    deaths: item.deaths,
    enemies: Object.freeze({ ...item.enemies }),
    movementSamples: item.movementSamples,
    averageReactionMs: item.reactionSamples ? item.reactionTotal / item.reactionSamples : null,
    accuracy: attempts ? item.hits / attempts : null,
    updatedAt: item.updatedAt,
  });
}
