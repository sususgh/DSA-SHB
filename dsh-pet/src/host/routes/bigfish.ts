/**
 * BigFish-to-DSH native conversation ingress.
 *
 * The desktop pet submits a user message to the currently active DSH Agent;
 * it never creates a second chat history or calls a model provider directly.
 * @module dsh-pet/src/host/routes/bigfish
 */
import { parseImageAttachment, type PetImageRef, type PetImageSink } from '../image-attachment.ts';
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

  let image: PetImageRef | undefined;
  if (parsed.attachment !== undefined) {
    const admitted = parseImageAttachment(parsed.attachment);
    if (!admitted.ok) return failResult('bad-request', admitted.message);
    const sink = deps.optionalService('attachments') as PetImageSink | undefined;
    if (typeof sink?.saveImages !== 'function') {
      return failResult('unsupported', '当前 DSH 宿主没有可用的图片附件服务');
    }
    const maxBytes = sink.imageLimits?.maxImageBytes;
    if (maxBytes !== undefined && admitted.bytes.length > maxBytes) {
      return failResult('bad-request', `图片过大（上限 ${maxBytes} 字节）`);
    }
    try {
      const [ref] = await sink.saveImages([{ data: admitted.bytes, mediaType: admitted.mediaType }]);
      if (!ref) return failResult('generate-error', 'DSH 附件服务没有返回图片引用');
      image = ref;
    } catch (error) {
      return failResult('generate-error', error instanceof Error ? error.message : String(error));
    }
  }

  try {
    const result = await deps.sendToActiveSession(text, image);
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
