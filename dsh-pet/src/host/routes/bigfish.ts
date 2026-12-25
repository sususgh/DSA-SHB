/**
 * BigFish-to-DSH native conversation ingress.
 *
 * The desktop pet submits a user message to the currently active DSH Agent;
 * it never creates a second chat history or calls a model provider directly.
 * @module dsh-pet/src/host/routes/bigfish
 */
import type { PetRouteDeps, RouteHandler } from './types.ts';
import { failResult, invalidJson, methodNotAllowed, okResult } from './result.ts';

export const handleBigFishRoutes: RouteHandler = async (deps: PetRouteDeps, input) => {
  if (input.rest === 'bigfish/events') {
    if (input.method !== 'GET') return methodNotAllowed();
    const after = Number(input.url.searchParams.get('after') ?? '0');
    if (!Number.isSafeInteger(after) || after < 0) return failResult('bad-request', 'after 必须是非负整数');
    return okResult({ ok: true, events: deps.getBigFishEvents(after) });
  }
  if (input.rest !== 'bigfish/chat') return undefined;
  if (input.method !== 'POST') return methodNotAllowed();

  let parsed: Record<string, unknown>;
  try {
    parsed = (JSON.parse(input.body ?? 'null') as Record<string, unknown> | null) ?? {};
  } catch {
    return invalidJson();
  }

  const text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
  if (!text) return failResult('bad-request', '消息为空');
  if (text.length > 8000) return failResult('bad-request', '消息过长（限 8000 字）');

  try {
    const result = await deps.sendToActiveSession(text);
    if (!result.ok) return failResult('generate-error', result.message);
    return okResult({ ok: true, sessionId: result.sessionId, messageId: result.messageId });
  } catch (error) {
    deps.ctx.logger?.warn?.(
      '[dsh-pet] BigFish native chat delivery failed: ' +
        (error instanceof Error ? error.message : String(error)),
    );
    return failResult('generate-error', '发送到 DSH 原生会话失败');
  }
};
