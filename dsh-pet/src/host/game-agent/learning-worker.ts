import type { GameLearningEvent } from './game-learning.ts';
import { NeuralMemoryStore } from './neural-memory-store.ts';
import type { EpisodicMemory } from './neural-memory.ts';

export interface LearningConsentState {
  readonly enabled: boolean;
  readonly expiresAt: number;
}

/**
 * Local structured-event learning worker.
 * It converts already-validated game telemetry into untrusted memory candidates.
 * It does not run a model, capture media, call the cloud, or verify its own output.
 */
export class GameEventLearningWorker {
  declare readonly memory: NeuralMemoryStore;
  declare readonly leaseMs: number;
  declare readonly now: () => number;
  declare private leaseUntil: number;

  constructor(memory: NeuralMemoryStore, options: { leaseMs?: number; now?: () => number } = {}) {
    this.memory = memory;
    this.leaseUntil = 0;
    this.leaseMs = options.leaseMs ?? 30_000;
    this.now = options.now ?? Date.now;
    if (!Number.isFinite(this.leaseMs) || this.leaseMs < 1000 || this.leaseMs > 120_000) {
      throw new Error('invalid-learning-lease');
    }
  }

  setConsent(enabled: boolean): LearningConsentState {
    if (typeof enabled !== 'boolean') throw new Error('invalid-learning-consent');
    this.leaseUntil = enabled ? this.now() + this.leaseMs : 0;
    return this.getConsent();
  }

  heartbeat(): LearningConsentState {
    if (!this.isEnabled()) return this.getConsent();
    this.leaseUntil = this.now() + this.leaseMs;
    return this.getConsent();
  }

  isEnabled(): boolean {
    return this.leaseUntil > this.now();
  }

  getConsent(): LearningConsentState {
    const enabled = this.isEnabled();
    return { enabled, expiresAt: enabled ? this.leaseUntil : 0 };
  }

  async ingest(event: GameLearningEvent): Promise<EpisodicMemory | null> {
    if (!this.isEnabled()) return null;
    const at = event.at ?? this.now();
    const details = [
      'Game ' + event.gameId + ': ' + event.kind,
      event.enemyType ? 'enemy=' + event.enemyType : '',
      event.distance !== undefined ? 'distance=' + event.distance : '',
      event.reactionMs !== undefined ? 'reactionMs=' + event.reactionMs : '',
      event.movement ? 'movement=' + event.movement.x + ',' + event.movement.y : '',
    ].filter(Boolean);
    const summary = details.join('; ').slice(0, 1000);
    return this.memory.addCandidate({
      id: 'game-event-' + hashEvent(event),
      sessionId: event.sessionId,
      topicId: event.gameId,
      now: at,
      evidence: [
        {
          modality: 'action',
          sourceId: 'game-learning-event:' + event.kind,
          observedAt: at,
          modelId: 'local-structured-event-worker',
          confidence: 0.9,
          summary,
        },
      ],
    });
  }
}

function hashEvent(event: GameLearningEvent): string {
  const value = JSON.stringify(event);
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}
