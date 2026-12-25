/**
 * 游戏经验路由：桌面观察桥接可写入精简行为事件，设置页可读取每款游戏的汇总。
 * 不接收截图或任意文件；只接受经过校验的结构化指标。
 */
import { failResult, invalidJson, methodNotAllowed, okResult, payloadTooLarge } from './result.ts';
import type { RouteResult } from '../http.ts';
import type { PetRouteDeps, RouteInput } from './types.ts';

const BODY_MAX_BYTES = 16 * 1024;
function parseObject(body: string | undefined): Record<string, unknown> | null {
  if (body === undefined) return null;
  try {
    const value: unknown = JSON.parse(body);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** 游戏经验 API：GET /game-learning[?gameId=...]、POST /game-learning/events。 */
export async function handleGameLearningRoutes(
  deps: PetRouteDeps,
  input: RouteInput,
): Promise<RouteResult | undefined> {
  const { rest, method, body, url } = input;
  if (
    rest !== 'game-learning' &&
    rest !== 'game-learning/events' &&
    rest !== 'learning-consent' &&
    rest !== 'skill-learning-consent' &&
    rest !== 'skill-learning/status'
  ) return undefined;
  try {
    if (rest === 'skill-learning/status') {
      if (method !== 'GET') return methodNotAllowed();
      return okResult({ ok: true, state: deps.skillLearning.getState() });
    }
    if (rest === 'skill-learning-consent') {
      if (method !== 'POST') return methodNotAllowed();
      if (Buffer.byteLength(body ?? '', 'utf8') > BODY_MAX_BYTES) return payloadTooLarge();
      const raw = parseObject(body);
      if (!raw || typeof raw.enabled !== 'boolean') return invalidJson('enabled must be a boolean');
      if (raw.enabled && raw.computerControlConfirmed !== true) {
        return failResult('computer-control-confirmation-required', '请先在 DSH 电脑客户端开启电脑控制并明确确认');
      }
      const state = deps.skillLearning.setConsent(raw.enabled, raw.computerControlConfirmed === true);
      return okResult({ ok: true, state });
    }
    if (rest === 'learning-consent') {
      if (method !== 'POST') return methodNotAllowed();
      if (Buffer.byteLength(body ?? '', 'utf8') > BODY_MAX_BYTES) return payloadTooLarge();
      const raw = parseObject(body);
      if (!raw || typeof raw.enabled !== 'boolean') return invalidJson('enabled must be a boolean');
      const consent = deps.learningWorker.setConsent(raw.enabled);
      return okResult({ ok: true, consent });
    }
    await deps.gameLearning.load();
    if (rest === 'game-learning') {
      if (method !== 'GET') return methodNotAllowed();
      const gameId = url.searchParams.get('gameId');
      const stats = gameId ? deps.gameLearning.get(gameId) : deps.gameLearning.list();
      return okResult({ ok: true, stats });
    }
    if (method !== 'POST') return methodNotAllowed();
    if (Buffer.byteLength(body ?? '', 'utf8') > BODY_MAX_BYTES) return payloadTooLarge();
    const raw = parseObject(body);
    if (!raw) return invalidJson();
    const event =
      raw.event && typeof raw.event === 'object' && !Array.isArray(raw.event)
        ? (raw.event as Parameters<typeof deps.gameLearning.record>[0])
        : (raw as unknown as Parameters<typeof deps.gameLearning.record>[0]);
    const stats = await deps.gameLearning.record(event);
    const memoryCandidate = await deps.learningWorker.ingest(event);
    return okResult({
      ok: true,
      stats,
      memoryCandidate: memoryCandidate ? { id: memoryCandidate.id, status: memoryCandidate.status } : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === 'active-dsh-session-required') return failResult('session-required', '请先在 DSH 电脑客户端打开原生对话，再开启无人值守学习');
    if (message === 'computer-control-confirmation-required') return failResult('computer-control-confirmation-required', '请先确认 DSH 电脑控制能力已开启');
    if (message.startsWith('invalid-')) return failResult('bad-request', '游戏经验事件字段不合法');
    deps.log.warn(`[dsh-pet] 游戏经验读写失败：${message}`);
    return failResult('internal-error', 'dsh-pet: 游戏经验读写失败');
  }
}
