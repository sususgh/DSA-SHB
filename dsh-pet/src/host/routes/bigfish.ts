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
import { validateBigFishSingingRequest, validateBigFishSingingResult } from '../music/singing.ts';

export const handleBigFishRoutes: RouteHandler = async (deps: PetRouteDeps, input) => {
  if (input.rest === 'bigfish/music/status') {
    if (input.method !== 'GET') return methodNotAllowed();
    const available = deps.singing?.healthCheck ? await deps.singing.healthCheck() : false;
    return okResult({ ok: true, configured: Boolean(deps.singing), available, provider: deps.singing?.id ?? null });
  }
  if (input.rest === 'bigfish/music/sing') {
    if (input.method !== 'POST') return methodNotAllowed();
    if (!deps.singing)
      return failResult('unsupported', '现场演唱引擎尚未配置；请启动 ACE-Step 1.5 并设置 ACESTEP_API_URL');
    let raw: Record<string, unknown>;
    try {
      raw = (JSON.parse(input.body ?? 'null') as Record<string, unknown> | null) ?? {};
    } catch {
      return invalidJson();
    }
    const lyrics = typeof raw.lyrics === 'string' ? raw.lyrics : '';
    const style = typeof raw.style === 'string' ? raw.style : '';
    const request = {
      lyrics,
      style,
      language: typeof raw.language === 'string' ? raw.language : 'zh',
      mood: typeof raw.mood === 'string' ? raw.mood : undefined,
      tempoBpm: typeof raw.tempoBpm === 'number' ? raw.tempoBpm : undefined,
      durationSeconds: typeof raw.durationSeconds === 'number' ? raw.durationSeconds : undefined,
      output: 'full-song-with-vocals-and-accompaniment' as const,
    };

    const validation = validateBigFishSingingRequest(request);
    if (!validation.ok) return failResult('bad-request', validation.reason);
    try {
      const result = await deps.singing.generate(validation.request, input.signal);
      if (!validateBigFishSingingResult(result)) {
        return failResult('generate-error', '演唱引擎没有返回完整的人声、旋律和伴奏');
      }
      if (result.audio.byteLength > 32 * 1024 * 1024) {
        return failResult('generate-error', '生成歌曲超过 32 MiB；请缩短歌曲时长后重试');
      }
      return okResult({
        ok: true,
        provider: deps.singing.id,
        mediaType: result.mediaType,
        durationMs: result.durationMs,
        audioBase64: Buffer.from(result.audio).toString('base64'),
        hasLeadVocals: result.hasLeadVocals,
        hasMelody: result.hasMelody,
        hasAccompaniment: result.hasAccompaniment,
      });
    } catch (error) {
      deps.ctx.logger?.warn?.(
        '[dsh-pet] singing generation failed: ' + (error instanceof Error ? error.message : String(error)),
      );
      return failResult('generate-error', error instanceof Error ? error.message : '现场演唱生成失败');
    }
  }

  if (input.rest === 'bigfish/music/recognize') {
    if (input.method !== 'POST') return methodNotAllowed();
    if (!deps.recognizeMusic) return failResult('unsupported', '音乐指纹识别服务未启用');
    let raw: Record<string, unknown>;
    try {
      raw = (JSON.parse(input.body ?? 'null') as Record<string, unknown> | null) ?? {};
    } catch {
      return invalidJson();
    }
    const encoded =
      typeof raw.audioBase64 === 'string' ? raw.audioBase64.replace(/^data:audio\/[^;]+;base64,/i, '') : '';
    if (
      !encoded ||
      encoded.length > 16 * 1024 * 1024 ||
      encoded.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)
    ) {
      return failResult('bad-request', '请提供不超过 12 MiB 的有效音频 Base64 数据');
    }
    const audio = Buffer.from(encoded, 'base64');
    if (!audio.length || audio.length > 12 * 1024 * 1024) {
      return failResult('bad-request', '解码后的音频必须小于等于 12 MiB');
    }
    try {
      const result = await deps.recognizeMusic(new Uint8Array(audio), input.signal);
      if (result.status !== 'matched') return okResult({ ok: true, recognition: result, learned: false });
      const { match } = result;
      const summary =
        '歌曲识别结果：' +
        match.title +
        '；艺术家：' +
        match.artist +
        '；AcoustID 匹配分数：' +
        match.score.toFixed(3) +
        '。该结果来自音频指纹匹配，仍需结合音频分析核验，不代表已获得歌曲版权或原始音轨。';
      const sent = await deps.sendToActiveSession(
        '请对以下已识别音乐进行深度音乐学分析：识别结果、匹配置信度、可能的版本差异；如有可用工具，请进一步分析节拍、调性、和弦、旋律轮廓、乐器与人声特征。区分数据库元数据与音频中实际可验证的特征，不要复述或补全受版权保护的完整歌词，也不要声称已训练模型权重。\\n\\n' +
          summary,
      );
      const now = Date.now();
      const memory = await deps.neuralMemory.addCandidate({
        id: 'bigfish-music-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 8),
        sessionId: sent.ok ? sent.sessionId : 'music-recognition',
        topicId: 'music:' + (match.recordingId || match.title).slice(0, 100),
        now,
        evidence: [
          {
            modality: 'text',
            sourceId: 'acoustid:' + (match.recordingId || match.title),
            observedAt: now,
            modelId: 'chromaprint-acoustid',
            confidence: match.score,
            summary,
          },
        ],
      });
      return okResult({
        ok: true,
        recognition: result,
        learned: true,
        memoryId: memory.id,
        analysisSent: sent.ok,
      });
    } catch (error) {
      deps.ctx.logger?.warn?.(
        '[dsh-pet] music recognition failed: ' + (error instanceof Error ? error.message : String(error)),
      );
      return failResult('generate-error', '音乐识别发生未分类故障：' + (error instanceof Error ? error.message : String(error)));
    }
  }
  if (input.rest === 'bigfish/events') {
    if (input.method !== 'GET') return methodNotAllowed();
    const after = Number(input.url.searchParams.get('after') ?? '0');
    if (!Number.isSafeInteger(after) || after < 0) return failResult('bad-request', 'after 必须是非负整数');
    return okResult({ ok: true, events: deps.getBigFishEvents(after) });
  }
  if (input.rest === 'bigfish/learn') {
    if (input.method !== 'POST') return methodNotAllowed();
    let raw: Record<string, unknown>;
    try {
      raw = (JSON.parse(input.body ?? 'null') as Record<string, unknown> | null) ?? {};
    } catch {
      return invalidJson();
    }
    const content = typeof raw.content === 'string' ? raw.content.trim() : '';
    const topicId =
      typeof raw.topicId === 'string' && raw.topicId.trim() ? raw.topicId.trim().slice(0, 128) : 'general';
    if (!content) return failResult('bad-request', '学习内容不能为空');
    if (content.length > 8000) return failResult('bad-request', '单次学习内容不能超过 8000 字');
    try {
      const prompt =
        '请学习并理解下面的资料，将其作为新知识融入当前对话上下文。请先提炼核心事实、概念、规则和可复用方法；区分资料明确陈述与推断；若需要补充最新信息，可使用当前 DSH 会话已配置的工具。不要声称已训练模型权重。请给出结构化、可复查的学习摘要。\n\n学习主题：' +
        topicId +
        '\n资料内容：\n' +
        content;
      const sent = await deps.sendToActiveSession(prompt);
      if (!sent.ok) return failResult('generate-error', sent.message);
      const chunks = content.match(/[\s\S]{1,1000}/g) ?? [];
      const now = Date.now();
      const saved = [];
      for (let index = 0; index < chunks.length; index += 1) {
        const id =
          'bigfish-learn-' + now.toString(36) + '-' + index.toString(36) + '-' + Math.random().toString(36).slice(2, 8);
        const item = await deps.neuralMemory.addCandidate({
          id,
          sessionId: sent.sessionId,
          topicId,
          now: now + index,
          evidence: [
            {
              modality: 'text',
              sourceId: 'dsh-native-learning:' + sent.messageId + ':' + index,
              observedAt: now,
              modelId: 'dsh-active-conversation',
              confidence: 1,
              summary: chunks[index],
            },
          ],
        });
        saved.push(
          await deps.neuralMemory.verify(item.id, '用户明确发起学习；原始文本分段保存在本机神经记忆库。', now + index),
        );
      }
      return okResult({
        ok: true,
        sessionId: sent.sessionId,
        messageId: sent.messageId,
        savedMemories: saved.length,
        topicId,
      });
    } catch (error) {
      deps.ctx.logger?.warn?.(
        '[dsh-pet] BigFish learning failed: ' + (error instanceof Error ? error.message : String(error)),
      );
      return failResult('generate-error', '学习请求已处理失败；请检查本地记忆存储和 DSH 会话状态');
    }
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
      '[dsh-pet] BigFish native chat delivery failed: ' + (error instanceof Error ? error.message : String(error)),
    );
    return failResult('generate-error', '发送到 DSH 原生会话失败');
  }
};
