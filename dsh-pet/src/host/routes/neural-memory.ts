/**
 * BigFish verified episodic-memory routes.
 * Only compact summaries and provenance are accepted; raw frames/audio are never stored here.
 */
import { failResult, invalidJson, methodNotAllowed, okResult, payloadTooLarge } from './result.ts';
import type { RouteResult } from '../http.ts';
import type { PetRouteDeps, RouteInput } from './types.ts';

const BODY_MAX_BYTES = 32 * 1024;

function parseObject(body: string | undefined): Record<string, unknown> | null {
  if (body === undefined) return null;
  try {
    const value: unknown = JSON.parse(body);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** GET /neural-memory; POST /neural-memory/candidates, /verify, or /reject. */
export async function handleNeuralMemoryRoutes(
  deps: PetRouteDeps,
  input: RouteInput,
): Promise<RouteResult | undefined> {
  const { rest, method, body, url } = input;
  if (!['neural-memory', 'neural-memory/candidates', 'neural-memory/verify', 'neural-memory/reject'].includes(rest)) {
    return undefined;
  }
  try {
    await deps.neuralMemory.load();
    if (rest === 'neural-memory') {
      if (method !== 'GET') return methodNotAllowed();
      const topicId = url.searchParams.get('topicId') ?? undefined;
      const includeCandidates = url.searchParams.get('includeCandidates') === 'true';
      const memories = await deps.neuralMemory.list({ topicId, includeCandidates });
      return okResult({ ok: true, memories });
    }
    if (method !== 'POST') return methodNotAllowed();
    if (Buffer.byteLength(body ?? '', 'utf8') > BODY_MAX_BYTES) return payloadTooLarge();
    const raw = parseObject(body);
    if (!raw) return invalidJson();

    if (rest === 'neural-memory/candidates') {
      const item = await deps.neuralMemory.addCandidate({
        id: raw.id as string,
        sessionId: raw.sessionId as string,
        topicId: raw.topicId as string,
        evidence: raw.evidence as Parameters<typeof deps.neuralMemory.addCandidate>[0]['evidence'],
        now: raw.now as number | undefined,
      });
      return okResult({ ok: true, memory: item });
    }
    if (typeof raw.id !== 'string' || typeof raw.note !== 'string') {
      return failResult('bad-request', '记忆 id 和审核说明不能为空');
    }
    const item =
      rest === 'neural-memory/verify'
        ? await deps.neuralMemory.verify(raw.id, raw.note, typeof raw.now === 'number' ? raw.now : Date.now())
        : await deps.neuralMemory.reject(raw.id, raw.note);
    return okResult({ ok: true, memory: item });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === 'memory-not-found') return failResult('memory-not-found', '找不到这条记忆');
    if (
      message.startsWith('invalid-') ||
      message.startsWith('empty-') ||
      message.startsWith('memory-') ||
      message === 'verification-note-required'
    ) {
      return failResult('bad-request', '记忆内容或审核状态不符合要求');
    }
    deps.log.warn('[dsh-pet] 神经记忆读写失败：' + message);
    return failResult('internal-error', 'dsh-pet: 神经记忆读写失败');
  }
}
