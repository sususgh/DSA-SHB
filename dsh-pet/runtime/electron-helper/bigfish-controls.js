/**
 * BigFish 2.0 desktop control console.
 * All capture is explicit and session-scoped. Unconnected capabilities are shown as reserved,
 * not falsely presented as working features.
 */
'use strict';

(function installBigFishControls() {
  const CAPABILITIES = [
    {
      name: 'screenObservation',
      label: '视觉观察',
      detail: '手动截屏、选择游戏窗口并查看实时预览。画面只在内存中短暂传递。',
      active: true,
    },
    { name: 'microphone', label: '麦克风 / 听觉输入', detail: '允许使用现有按住说话与语音识别功能。', active: true },
    {
      name: 'systemAudio',
      label: '系统声音识别',
      detail: 'Windows 用户主动选择显示器音频源后，可进行连续音频采集与分段转写；也支持手动采集 5 秒样本。',
      active: true,
    },
    {
      name: 'backgroundLearning',
      label: '后台学习',
      detail: '仅把已校验的结构化游戏事件写成待审核记忆候选；每 10 秒续租，helper 关闭后 30 秒自动失效。',
      active: true,
    },
    {
      name: 'inputControl',
      label: '键鼠行动',
      detail: '仅对你选择且当前位于前台的 Windows 游戏窗口发送白名单按键或鼠标点击；控制租约最长 5 秒。',
      active: true,
    },
  ];

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function makeOption(label, value) {
    const node = make('option');
    node.textContent = label;
    node.value = value;
    return node;
  }

  function button(text, className) {
    const node = make('button', className || '', text);
    node.type = 'button';
    return node;
  }

  function resampleMono(input, sourceRate, targetRate) {
    if (sourceRate === targetRate) return input;
    const ratio = sourceRate / targetRate;
    const length = Math.floor(input.length / ratio);
    const output = new Float32Array(length);
    for (let i = 0; i < length; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let total = 0;
      for (let j = start; j < end; j += 1) total += input[j];
      output[i] = end > start ? total / (end - start) : input[start] || 0;
    }
    return output;
  }

  function encodePcmWav(samples, sampleRate) {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeText = (offset, value) => {
      for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
    };
    writeText(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    writeText(8, 'WAVE');
    writeText(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeText(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i += 1) {
      const sample = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return new Uint8Array(buffer);
  }

  function toBase64(bytes) {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + 0x8000)));
    }
    return btoa(binary);
  }

  function installStyles() {
    if (document.getElementById('bigfish-control-styles')) return;
    const style = make('style');
    style.id = 'bigfish-control-styles';
    style.textContent = [
      '.dsh-pet-bigfish-panel{position:fixed;left:12px;top:12px;width:min(350px,calc(100vw - 24px));max-height:min(82vh,680px);overflow:auto;z-index:10000;pointer-events:auto;user-select:text;background:rgba(255,255,255,.97);color:#20242a;border:1px solid rgba(30,40,55,.16);border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.24);padding:14px;font:13px/1.5 "Segoe UI","Microsoft YaHei",sans-serif}',
      '.dsh-pet-bigfish-panel *{box-sizing:border-box}',
      '.dsh-pet-bigfish-panel header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}',
      '.dsh-pet-bigfish-panel h3{margin:0;font-size:16px;font-weight:700}',
      '.dsh-pet-bigfish-panel p{margin:4px 0;color:#606975}',
      '.dsh-pet-bigfish-panel .bf-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid #e8ebef}',
      '.dsh-pet-bigfish-panel .bf-row strong{display:block;font-size:13px}',
      '.dsh-pet-bigfish-panel .bf-row small{display:block;color:#697380;max-width:235px}',
      '.dsh-pet-bigfish-panel button{border:1px solid #cbd3dd;border-radius:9px;padding:6px 10px;background:#fff;color:#20242a;cursor:pointer;font:inherit;white-space:nowrap}',
      '.dsh-pet-bigfish-panel button:disabled{opacity:.45;cursor:not-allowed}',
      '.dsh-pet-bigfish-panel button[aria-pressed="true"]{background:#e8f4ec;border-color:#78b88a;color:#176534}',
      '.dsh-pet-bigfish-panel .bf-primary{background:#245e9b;color:#fff;border-color:#245e9b}',
      '.dsh-pet-bigfish-panel .bf-danger{color:#a52a2a;border-color:#dfaaaa}',
      '.dsh-pet-bigfish-panel select{width:100%;margin:6px 0;padding:7px;border:1px solid #cbd3dd;border-radius:8px;background:#fff;color:#20242a}',
      '.dsh-pet-bigfish-panel .bf-actions{display:flex;flex-wrap:wrap;gap:7px;margin:8px 0}',
      '.dsh-pet-bigfish-panel .bf-status{padding:7px 9px;border-radius:8px;background:#f1f4f7;color:#4b5663;margin:8px 0}',
      '.dsh-pet-bigfish-panel .bf-preview{display:block;width:100%;max-height:150px;object-fit:contain;background:#15191f;border-radius:8px;margin:8px 0}',
      '.dsh-pet-bigfish-panel .bf-section{margin-top:12px;font-weight:700}',
      '.dsh-pet-bigfish-panel .bf-muted{font-size:11px;color:#77818d}',
      '.dsh-pet-bigfish-panel textarea,.dsh-pet-bigfish-panel input{width:100%;margin:5px 0;padding:8px;border:1px solid #cbd3dd;border-radius:8px;background:#fff;color:#20242a;font:inherit}',
      '.dsh-pet-bigfish-panel textarea{min-height:64px;resize:vertical}',
      '.dsh-pet-bigfish-panel .bf-memory-card{padding:8px;margin:7px 0;border:1px solid #e1e6ec;border-radius:9px;background:#fafbfd}',
      '.dsh-pet-bigfish-panel .bf-memory-card strong{display:block}',
      '.dsh-pet-bigfish-panel .bf-memory-card small{display:block;color:#697380;overflow-wrap:anywhere}',
    ].join('');
    document.head.appendChild(style);
  }

  Object.assign(PetSprite.prototype, {
    toggleBigFishPanel() {
      if (this.bigFishPanelOpen) {
        this.closeBigFishPanel();
        return;
      }
      if (!window.petBridge || !window.petBridge.getBigFishStatus) {
        this.showWhisper('当前桌面运行环境不支持大肥鱼控制台');
        return;
      }
      installStyles();
      const panel = make('section', 'dsh-pet-bigfish-panel');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', '大肥鱼 2.0 控制台');
      const header = make('header');
      header.appendChild(make('h3', '', '🐟 大肥鱼 2.0'));
      const close = button('关闭');
      header.appendChild(close);
      panel.appendChild(header);
      panel.appendChild(make('p', '', '权限默认关闭。只有你主动开启的能力才允许工作。'));
      const statusLine = make('div', 'bf-status', '正在读取能力状态…');
      panel.appendChild(statusLine);

      panel.appendChild(make('div', 'bf-section', 'DSH 原生对话 · 共用当前会话'));
      panel.appendChild(
        make(
          'p',
          'bf-muted',
          '这里发送的文字会进入最近一条由你发起的 DSH 原生会话，继续使用 DSH 当前模型、工具和密钥。不会另建聊天记录。',
        ),
      );
      const nativeChatInput = make('textarea');
      nativeChatInput.placeholder = '给大肥鱼说句话……发送后会出现在 DSH 原生聊天里。';
      nativeChatInput.setAttribute('aria-label', '发送到 DSH 原生会话');
      panel.appendChild(nativeChatInput);
      const nativeChatActions = make('div', 'bf-actions');
      const nativeChatSend = button('发送到 DSH 原生聊天', 'bf-primary');
      nativeChatActions.appendChild(nativeChatSend);
      panel.appendChild(nativeChatActions);
      const nativeChatState = make(
        'div',
        'bf-muted',
        '等待发送。请先在 DSH 原生聊天中发过一条消息，以便确定当前会话。',
      );
      panel.appendChild(nativeChatState);
      const sendToNativeDsh = async (text, attachment) => {
        const response = await fetch(BASE + '/bigfish/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text, ...(attachment ? { attachment } : {}) }),
        });
        const result = await response.json();
        if (!response.ok || result.ok !== true) {
          throw new Error(result.message || 'DSH 原生会话未接受消息');
        }
        return result;
      };
      const nativeChatLog = make('div', 'bf-memory-card');
      nativeChatLog.textContent = '正在同步当前 DSH 会话…';
      panel.appendChild(nativeChatLog);
      let nativeChatCursor = 0;
      const refreshNativeChat = async () => {
        try {
          const response = await fetch(BASE + '/bigfish/events?after=' + nativeChatCursor, { cache: 'no-store' });
          const payload = await response.json();
          if (!response.ok || payload.ok !== true) throw new Error(payload.message || '会话同步失败');
          for (const event of payload.events || []) {
            nativeChatCursor = Math.max(nativeChatCursor, Number(event.id) || 0);
            const line = make('p', 'bf-muted');
            line.textContent = (event.role === 'assistant' ? '大肥鱼 / DSH：' : '你：') + event.text;
            nativeChatLog.appendChild(line);
          }
          if (nativeChatLog.childElementCount > 40) {
            while (nativeChatLog.childElementCount > 40) nativeChatLog.firstElementChild.remove();
          }
          if (!nativeChatLog.childElementCount) nativeChatLog.textContent = '等待当前 DSH 会话的新消息…';
        } catch (error) {
          nativeChatState.textContent = '同步 DSH 消息失败：' + String((error && error.message) || error);
        }
      };
      void refreshNativeChat();
      this.bigFishNativeChatTimer = setInterval(() => void refreshNativeChat(), 1500);
      nativeChatSend.addEventListener('click', async () => {
        const text = nativeChatInput.value.trim();
        if (!text) {
          nativeChatState.textContent = '先输入要发送的内容。';
          return;
        }
        nativeChatSend.disabled = true;
        nativeChatState.textContent = '正在发送到 DSH 原生会话…';
        try {
          const result = await sendToNativeDsh(text);
          nativeChatInput.value = '';
          nativeChatState.textContent = '已进入 DSH 原生会话。消息 ID：' + result.messageId;
        } catch (error) {
          nativeChatState.textContent = '发送失败：' + String((error && error.message) || error);
        } finally {
          nativeChatSend.disabled = false;
        }
      });

      panel.appendChild(make('div', 'bf-section', '持续学习 · API 对话 + 本地长期记忆'));
      panel.appendChild(
        make(
          'p',
          'bf-muted',
          '把新资料交给当前 DSH 原生对话模型学习，沿用当前会话、模型、API 配置和工具；资料会分段保存到本机神经记忆文件，插件重启后仍保留。不会另开 API 或另建聊天服务。',
        ),
      );
      const learningTopic = make('input');
      learningTopic.placeholder = '学习主题（例如：生物学、编程、世界历史）';
      learningTopic.value = 'general';
      panel.appendChild(learningTopic);
      const learningContent = make('textarea');
      learningContent.placeholder = '粘贴要学习的新知识、笔记或资料（单次最多 8000 字）…';
      learningContent.maxLength = 8000;
      panel.appendChild(learningContent);
      const learningActions = make('div', 'bf-actions');
      const learnAndRemember = button('调用当前 DSH API 学习并保存记忆', 'bf-primary');
      learningActions.appendChild(learnAndRemember);
      panel.appendChild(learningActions);
      const learningState = make('div', 'bf-muted', '等待学习内容。每次成功学习都会增加本地长期记忆。');
      panel.appendChild(learningState);
      learnAndRemember.addEventListener('click', async () => {
        const content = learningContent.value.trim();
        const topicId = learningTopic.value.trim() || 'general';
        if (!content) {
          learningState.textContent = '请先粘贴要学习的内容。';
          return;
        }
        learnAndRemember.disabled = true;
        learningState.textContent = '正在通过当前 DSH 原生对话/API 学习，并写入本地记忆…';
        try {
          const response = await fetch(BASE + '/bigfish/learn', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ topicId, content }),
          });
          const payload = await response.json();
          if (!response.ok || payload.ok !== true) throw new Error(payload.message || '学习请求失败');
          learningContent.value = '';
          learningState.textContent =
            '学习任务已发送到当前 DSH 会话；' + payload.savedMemories + ' 段资料已保存到本机长期记忆。';
          await refreshMemory();
        } catch (error) {
          learningState.textContent = '学习或本地保存失败：' + String((error && error.message) || error);
        } finally {
          learnAndRemember.disabled = false;
        }
      });

      panel.appendChild(make('div', 'bf-section', '无人值守技能进化 · 自动联网研究'));
      panel.appendChild(
        make(
          'p',
          'bf-muted',
          '开启后，大肥鱼会通过当前 DSH 原生 Agent 和已配置的公开网页搜索/浏览工具，每 15 分钟研究一个新技能或知识主题；每天最多 24 次。研究摘要与来源保存在本机神经记忆库，作为待审核记忆，不会下载或执行网页代码。',
        ),
      );
      const skillControlConfirmLabel = make('label', 'bf-muted');
      const skillControlConfirm = make('input');
      skillControlConfirm.type = 'checkbox';
      skillControlConfirmLabel.append(
        skillControlConfirm,
        document.createTextNode(' 我已在 DSH 电脑客户端打开电脑控制能力，并确认当前原生对话会话正在运行。'),
      );
      panel.appendChild(skillControlConfirmLabel);
      const skillLearningActions = make('div', 'bf-actions');
      const startSkillLearning = button('开启无人值守学习', 'bf-primary');
      const stopSkillLearning = button('停止学习', 'bf-danger');
      stopSkillLearning.disabled = true;
      skillLearningActions.append(startSkillLearning, stopSkillLearning);
      panel.appendChild(skillLearningActions);
      const skillLearningState = make('div', 'bf-muted', '无人值守学习已关闭。DSH 客户端与电脑控制确认后才可启动。');
      panel.appendChild(skillLearningState);
      let skillLearningHeartbeat = null;
      const sendSkillLearningConsent = async (enabled) => {
        const response = await fetch(BASE + '/skill-learning-consent', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ enabled, computerControlConfirmed: enabled && skillControlConfirm.checked }),
        });
        const payload = await response.json();
        if (!response.ok || payload.ok !== true) throw new Error(payload.message || '无人值守学习授权失败');
        return payload.state;
      };
      const stopAutonomousSkillLearning = async (notifyHost = true) => {
        if (skillLearningHeartbeat) clearInterval(skillLearningHeartbeat);
        skillLearningHeartbeat = null;
        if (notifyHost) {
          try {
            await sendSkillLearningConsent(false);
          } catch (_) {}
        }
        startSkillLearning.disabled = !skillControlConfirm.checked;
        stopSkillLearning.disabled = true;
        skillLearningState.textContent = '无人值守学习已停止；本机已保存的学习记忆不会删除。';
      };
      skillControlConfirm.addEventListener('change', () => {
        if (!skillControlConfirm.checked && skillLearningHeartbeat) {
          void stopAutonomousSkillLearning(true);
          return;
        }
        startSkillLearning.disabled = !skillControlConfirm.checked || Boolean(skillLearningHeartbeat);
      });
      startSkillLearning.disabled = true;
      startSkillLearning.addEventListener('click', async () => {
        if (!skillControlConfirm.checked) {
          skillLearningState.textContent = '请先确认 DSH 电脑客户端和电脑控制能力已开启。';
          return;
        }
        startSkillLearning.disabled = true;
        skillLearningState.textContent = '正在连接当前 DSH 会话并申请无人值守学习租约…';
        try {
          const state = await sendSkillLearningConsent(true);
          skillLearningState.textContent =
            '已启动：当前 DSH Agent 负责公开网页搜索与研究；每 15 分钟一项，每日最多 24 项。已保存 ' +
            state.learnedToday +
            ' 项已提交的研究任务。';
          stopSkillLearning.disabled = false;
          skillLearningHeartbeat = setInterval(async () => {
            try {
              const renewed = await sendSkillLearningConsent(true);
              skillLearningState.textContent =
                '无人值守学习运行中 · 今日已提交 ' + renewed.learnedToday + ' 项 · 记忆保存在本机。';
            } catch (error) {
              await stopAutonomousSkillLearning(false);
              skillLearningState.textContent =
                'DSH 会话或授权已失效，自动停止：' + String((error && error.message) || error);
            }
          }, 10_000);
        } catch (error) {
          startSkillLearning.disabled = !skillControlConfirm.checked;
          skillLearningState.textContent = '启动失败：' + String((error && error.message) || error);
        }
      });
      stopSkillLearning.addEventListener('click', () => void stopAutonomousSkillLearning(true));

      const capabilityButtons = new Map();
      let inputLeaseActive = false;
      for (const item of CAPABILITIES) {
        const row = make('div', 'bf-row');
        const copy = make('div');
        copy.appendChild(make('strong', '', item.label));
        copy.appendChild(make('small', '', item.detail));
        const control = button(item.active ? '开启' : '未接入');
        control.disabled = !item.active;
        control.setAttribute('aria-pressed', 'false');
        if (item.active) {
          control.addEventListener('click', async () => {
            try {
              if (item.name === 'screenObservation' && control.getAttribute('aria-pressed') === 'true') {
                try {
                  await window.petBridge.stopGameObserver();
                } catch (_) {}
              }
              const current = await window.petBridge.getBigFishStatus();
              const enabled = current.capabilities[item.name] !== true;
              const next = await window.petBridge.setBigFishCapability(item.name, enabled);
              updateStatus(next);
              if (item.name === 'backgroundLearning') {
                if (enabled) await startLearningHeartbeat();
                else await stopLearningHeartbeat();
              }
            } catch (error) {
              statusLine.textContent = '权限更新失败：' + String((error && error.message) || error);
            }
          });
        }
        row.appendChild(copy);
        row.appendChild(control);
        panel.appendChild(row);
        capabilityButtons.set(item.name, control);
      }

      panel.appendChild(make('div', 'bf-section', '视觉神经 · 画面理解'));
      const screenActions = make('div', 'bf-actions');
      const captureButton = button('分析当前屏幕', 'bf-primary');
      const refreshWindows = button('刷新窗口 / 桌面');
      const liveVisionStart = button('开始持续 AI 识别', 'bf-primary');
      const liveVisionStop = button('停止持续识别', 'bf-danger');
      liveVisionStop.disabled = true;
      screenActions.append(captureButton, refreshWindows, liveVisionStart, liveVisionStop);
      panel.appendChild(screenActions);
      const gameSelect = make('select');
      gameSelect.setAttribute('aria-label', '选择要观察的游戏窗口');
      gameSelect.appendChild(makeOption('刷新后选择游戏窗口或整个桌面', ''));
      panel.appendChild(gameSelect);
      const gameActions = make('div', 'bf-actions');
      const startGame = button('开始观察');
      const stopGame = button('停止观察');
      const analyzeGame = button('让 AI 分析游戏画面', 'bf-primary');
      gameActions.append(startGame, stopGame, analyzeGame);
      panel.appendChild(gameActions);
      const preview = make('img', 'bf-preview');
      preview.alt = '最近一帧游戏画面预览';
      preview.hidden = true;
      panel.appendChild(preview);
      const gameState = make(
        'div',
        'bf-muted',
        '尚未启动实时识别。支持游戏窗口、浏览器、流媒体和桌面；仅分析你选择的来源。',
      );
      panel.appendChild(gameState);
      const visionOutput = make('div', 'bf-memory-card', 'AI 视觉分析结果将在这里显示。');
      visionOutput.setAttribute('aria-live', 'polite');
      panel.appendChild(visionOutput);
      let visionInFlight = false;
      let visionAbort = null;
      const analyzeVisionFrame = async (frame, source = 'live') => {
        if (!frame || typeof frame.dataUrl !== 'string' || visionInFlight) return;
        const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/.exec(frame.dataUrl);
        if (!match) {
          visionOutput.textContent = '视觉分析失败：画面不是受支持的图片格式。';
          return;
        }
        visionInFlight = true;
        visionAbort = new AbortController();
        const capturedAt = Number(frame.capturedAt) || Date.now();
        gameState.textContent = '画面已采集，正在通过 DSH 当前 API 请求视觉分析…';
        try {
          const response = await fetch(
            BASE + '/vision/analyze?pet=' + encodeURIComponent(this.pet.id) + '&surface=desktop',
            {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              signal: visionAbort.signal,
              body: JSON.stringify({
                text:
                  '你正在进行桌面实时视觉观察。请只分析这张最新画面，简洁描述可见内容、界面/游戏状态、重要文字和值得注意的变化。不要猜测看不清的内容；浏览器或视频网站画面也按普通桌面内容理解。此次请求来自 ' +
                  source +
                  '。',
                attachment: { mediaType: match[1], data: match[2] },
              }),
            },
          );
          const payload = await response.json();
          if (!response.ok || payload.ok === false)
            throw new Error(payload.message || payload.reason || 'DSH API HTTP ' + response.status);
          const resultText = typeof payload.text === 'string' ? payload.text : '';
          if (!resultText) throw new Error('DSH API 已响应但没有视觉分析文本；请检查当前模型是否支持图片输入。');
          visionOutput.textContent = resultText;
          gameState.textContent = 'AI 已分析画面 · ' + new Date(capturedAt).toLocaleTimeString() + ' · DSH API 正常';
          const learningEnabled = capabilityButtons.get('backgroundLearning')?.getAttribute('aria-pressed') === 'true';
          const now = Date.now();
          if (
            learningEnabled &&
            now - (this.bigFishLastLearningAt || 0) >= 60_000 &&
            resultText !== this.bigFishLastLearningSummary
          ) {
            const learningResponse = await fetch(BASE + '/neural-memory/candidates', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                id: 'vision-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 8),
                sessionId: 'desktop-vision-' + now.toString(36),
                topicId: 'desktop-observation',
                now,
                evidence: [
                  {
                    modality: 'text',
                    sourceId: 'bigfish-live-vision',
                    observedAt: capturedAt,
                    modelId: 'dsh-active-model',
                    confidence: 0.65,
                    summary: resultText,
                  },
                ],
              }),
            });
            const learningPayload = await learningResponse.json();
            if (!learningResponse.ok || learningPayload.ok === false)
              throw new Error(learningPayload.message || '视觉学习候选保存失败');
            this.bigFishLastLearningAt = now;
            this.bigFishLastLearningSummary = resultText;
            gameState.textContent += ' · 已加入待审核学习记忆';
          }
        } catch (error) {
          if (error && error.name === 'AbortError') return;
          const message = String((error && error.message) || error);
          visionOutput.textContent = '视觉分析失败：' + message;
          gameState.textContent = /image|vision|图片|图像|视觉|unsupported|不支持/i.test(message)
            ? '当前 DSH API / 模型可能不支持图片输入：' + message
            : 'DSH API 请求失败：' + message;
        } finally {
          visionInFlight = false;
          visionAbort = null;
        }
      };
      let liveVisionBusy = false;
      const stopLiveVision = () => {
        if (this.bigFishLiveVisionTimer) clearInterval(this.bigFishLiveVisionTimer);
        this.bigFishLiveVisionTimer = undefined;
        if (visionAbort) visionAbort.abort();
        visionAbort = null;
        visionInFlight = false;
        liveVisionStart.disabled = false;
        liveVisionStop.disabled = true;
      };
      liveVisionStop.addEventListener('click', () => {
        stopLiveVision();
        gameState.textContent = '已停止持续视觉识别。';
      });
      liveVisionStart.addEventListener('click', async () => {
        if (capabilityButtons.get('screenObservation')?.getAttribute('aria-pressed') !== 'true') {
          gameState.textContent = '请先开启视觉观察权限。';
          return;
        }
        if (!gameSelect.value) {
          gameState.textContent = '请先刷新并选择游戏窗口、浏览器窗口或桌面屏幕。';
          return;
        }
        try {
          await window.petBridge.startGameObserver({ sourceId: gameSelect.value, interval: 1000 });
          stopLiveVision();
          liveVisionStart.disabled = true;
          liveVisionStop.disabled = false;
          gameState.textContent =
            '持续识别已启动：每 5 秒将最新画面和分析指令送入当前 DSH 原生聊天；停止按钮可随时终止。';
          this.bigFishLiveVisionTimer = setInterval(async () => {
            if (liveVisionBusy || !this.bigFishLastFrame?.dataUrl) return;
            liveVisionBusy = true;
            try {
              await analyzeVisionFrame(this.bigFishLastFrame, '实时桌面观察');
              gameState.textContent = '持续分析中 · 最近一帧已送入 DSH 原生对话：' + new Date().toLocaleTimeString();
            } catch (error) {
              gameState.textContent = '实时画面发送失败：' + String((error && error.message) || error);
            } finally {
              liveVisionBusy = false;
            }
          }, 5000);
        } catch (error) {
          stopLiveVision();
          gameState.textContent = '无法启动持续识别：' + String((error && error.message) || error);
        }
      });

      panel.appendChild(make('div', 'bf-section', '行动神经 · Windows 键鼠控制'));
      panel.appendChild(
        make(
          'p',
          'bf-muted',
          '先在上方选择游戏窗口并开启“键鼠行动”授权，再启动 5 秒控制租约。操作前请手动把游戏窗口置于前台；窗口失去前台焦点时，系统会拒绝输入。',
        ),
      );
      const inputActions = make('div', 'bf-actions');
      const inputStart = button('启动 5 秒控制');
      const inputStop = button('紧急停止', 'bf-danger');
      const inputClick = button('鼠标左键点击');
      inputActions.append(inputStart, inputStop, inputClick);
      panel.appendChild(inputActions);
      const inputKeys = make('div', 'bf-actions');
      const inputKeyButtons = new Map();
      for (const key of ['W', 'A', 'S', 'D', 'SPACE', 'E', 'F', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'ENTER', 'ESC']) {
        const control = button(key);
        control.disabled = true;
        control.addEventListener('click', async () => {
          try {
            await window.petBridge.tapBigFishKey(key);
            inputState.textContent = '已发送 ' + key + '；每次按键都会重新校验目标窗口前台状态。';
          } catch (error) {
            inputLeaseActive = false;
            syncInputControls();
            inputState.textContent = '按键被拒绝：' + String((error && error.message) || error);
          }
        });
        inputKeyButtons.set(key, control);
        inputKeys.appendChild(control);
      }
      panel.appendChild(inputKeys);
      const inputState = make('div', 'bf-muted', '键鼠控制尚未启动。');
      panel.appendChild(inputState);
      const syncInputControls = () => {
        inputStart.disabled =
          !gameSelect.value ||
          capabilityButtons.get('inputControl')?.getAttribute('aria-pressed') !== 'true' ||
          inputLeaseActive;
        inputStop.disabled = !inputLeaseActive;
        inputClick.disabled = !inputLeaseActive;
        for (const control of inputKeyButtons.values()) control.disabled = !inputLeaseActive;
      };
      inputStart.addEventListener('click', async () => {
        if (!gameSelect.value) {
          inputState.textContent = '请先刷新并选择游戏窗口。';
          return;
        }
        try {
          const lease = await window.petBridge.startBigFishInput({ sourceId: gameSelect.value });
          inputLeaseActive = lease.state === 'active';
          syncInputControls();
          inputState.textContent =
            '控制租约已开启：' + lease.target + '，最长 ' + lease.leaseMs + ' 毫秒。请保持该游戏窗口在前台。';
        } catch (error) {
          inputLeaseActive = false;
          syncInputControls();
          inputState.textContent = '启动控制失败：' + String((error && error.message) || error);
        }
      });
      inputStop.addEventListener('click', async () => {
        try {
          await window.petBridge.stopBigFishInput();
        } catch (_) {}
        inputLeaseActive = false;
        syncInputControls();
        inputState.textContent = '已紧急停止键鼠控制。';
      });
      inputClick.addEventListener('click', async () => {
        try {
          await window.petBridge.clickBigFishTarget();
          inputState.textContent = '已在当前光标位置发送左键点击。';
        } catch (error) {
          inputLeaseActive = false;
          syncInputControls();
          inputState.textContent = '鼠标点击被拒绝：' + String((error && error.message) || error);
        }
      });
      gameSelect.addEventListener('change', () => {
        if (inputLeaseActive) void window.petBridge.stopBigFishInput().catch(() => {});
        inputLeaseActive = false;
        syncInputControls();
      });

      panel.appendChild(make('div', 'bf-section', '听觉神经 · 语音交互'));
      const micActions = make('div', 'bf-actions');
      const startMic = button('开始语音输入');
      const stopMic = button('结束语音输入');
      micActions.append(startMic, stopMic);
      panel.appendChild(micActions);
      panel.appendChild(make('p', 'bf-muted', '语音识别结果进入现有对话框，由你确认后再发送。'));

      panel.appendChild(make('div', 'bf-section', '系统听觉 · 连续音频识别'));
      panel.appendChild(
        make(
          'p',
          'bf-muted',
          '仅支持 Windows。选择显示器音频源后，可手动识别 5 秒，也可启动连续音频流；连续模式保持同一采集会话，按 5 秒重叠分段送入已配置的语音识别服务。',
        ),
      );
      const audioActions = make('div', 'bf-actions');
      const refreshAudioSources = button('刷新音频源');
      const captureAudio = button('识别 5 秒系统声音', 'bf-primary');
      const liveAudioStart = button('开始持续听觉识别', 'bf-primary');
      const liveAudioStop = button('停止持续听觉', 'bf-danger');
      refreshAudioSources.disabled = true;
      captureAudio.disabled = true;
      liveAudioStop.disabled = true;
      audioActions.append(refreshAudioSources, captureAudio, liveAudioStart, liveAudioStop);
      panel.appendChild(audioActions);
      const audioSourceSelect = make('select');
      audioSourceSelect.setAttribute('aria-label', '选择系统音频来源');
      audioSourceSelect.appendChild(makeOption('先刷新并选择显示器', ''));
      panel.appendChild(audioSourceSelect);
      const audioTranscript = make('textarea');
      audioTranscript.readOnly = true;
      audioTranscript.placeholder = '系统声音识别文字会显示在这里。';
      panel.appendChild(audioTranscript);
      const copyAudioTranscript = button('复制识别文字');
      panel.appendChild(copyAudioTranscript);
      const audioState = make('div', 'bf-muted', '系统声音尚未采集。持续识别仅处理你选择的音频源。');
      panel.appendChild(audioState);
      const stopLiveAudio = () => {
        this.bigFishLiveAudioActive = false;
        this.stopBigFishAudioCapture();
        this.bigFishLiveAudioTimer = undefined;
        liveAudioStart.disabled = false;
        liveAudioStop.disabled = true;
      };
      liveAudioStop.addEventListener('click', () => {
        stopLiveAudio();
        audioState.textContent = '已停止持续听觉识别，音频设备已释放。';
      });
      liveAudioStart.addEventListener('click', async () => {
        if (capabilityButtons.get('systemAudio')?.getAttribute('aria-pressed') !== 'true') {
          audioState.textContent = '请先开启系统声音权限。';
          return;
        }
        if (!audioSourceSelect.value) {
          audioState.textContent = '请先刷新并选择要识别的系统音频源。';
          return;
        }
        stopLiveAudio();
        liveAudioStart.disabled = true;
        liveAudioStop.disabled = false;
        this.bigFishLiveAudioActive = true;
        audioState.textContent = '正在建立持续音频流…';
        try {
          await this.startBigFishContinuousSystemAudio(
            audioSourceSelect.value,
            async (transcript) => {
              audioTranscript.value = (audioTranscript.value + '\n' + transcript).trim().slice(-12000);
              await sendToNativeDsh(
                '【大肥鱼实时听觉识别】以下是连续音频流中的一个带重叠边界片段。' +
                  '请结合前后文判断语音、对话、音乐或环境声音；音乐只分析可辨识的风格、节奏、乐器与线索，并说明不确定性；语音请提炼重点。' +
                  '\n\n识别文字：\n' +
                  transcript,
              );
              audioState.textContent = '持续听觉运行中 · 最近片段已分析：' + new Date().toLocaleTimeString();
            },
            (message) => {
              audioState.textContent = message;
            },
          );
          audioState.textContent = '持续音频流已建立：连续采集、5 秒重叠分段、队列处理与失败重试已启动。';
        } catch (error) {
          stopLiveAudio();
          audioState.textContent = '启动持续听觉失败：' + String((error && error.message) || error);
        }
      });

      const musicToggleLabel = make('label', 'bf-muted');
      const musicToggle = make('input');
      musicToggle.type = 'checkbox';
      musicToggle.checked = false;
      musicToggleLabel.append(
        musicToggle,
        document.createTextNode(' 独立启用音乐神经（默认关闭，不影响普通语音聊天）'),
      );
      panel.appendChild(musicToggleLabel);
      const musicModule = make('section', 'bf-music-module');
      musicModule.hidden = true;
      musicModule.appendChild(make('div', 'bf-section', '音乐神经 · 识别线索与原创创作'));
      musicModule.appendChild(
        make('p', 'bf-muted', '音乐模块独立运行。它只在你打开此开关后启用；系统听觉权限仍单独控制音频采集。'),
      );
      const musicFileInput = make('input');
      musicFileInput.type = 'file';
      musicFileInput.accept = 'audio/*,.wav,.mp3,.flac,.ogg,.m4a';
      const recognizeMusicFile = button('用音乐指纹识别歌曲', 'bf-primary');
      recognizeMusicFile.disabled = true;
      musicModule.append(musicFileInput, recognizeMusicFile);
      const musicTranscript = make('textarea');
      musicTranscript.placeholder = '采集后显示识别到的人声或歌词片段；嘈杂伴奏可能影响识别。';
      musicTranscript.readOnly = true;
      musicModule.appendChild(musicTranscript);
      const musicLyrics = make('textarea');
      musicLyrics.placeholder = '在这里粘贴原创歌词（也可以先点击“让大肥鱼创作歌词草案”，再把歌词复制到这里）…';
      musicLyrics.maxLength = 12000;
      musicModule.appendChild(musicLyrics);
      const musicStyle = make('input');
      musicStyle.value = '温暖轻快的中文流行歌曲，明亮钢琴、吉他与柔和鼓组';
      musicStyle.placeholder = '歌曲风格 / 配器 / 氛围';
      musicModule.appendChild(musicStyle);
      const musicTempo = make('input');
      musicTempo.type = 'number';
      musicTempo.min = '40';
      musicTempo.max = '240';
      musicTempo.value = '112';
      musicTempo.placeholder = 'BPM';
      musicModule.appendChild(musicTempo);
      const musicActions = make('div', 'bf-actions');
      const identifyMusicClues = button('采集并提取歌词线索', 'bf-primary');
      identifyMusicClues.disabled = true;
      const composeSong = button('让大肥鱼创作歌词草案');
      composeSong.disabled = true;
      const liveSingingStart = button('生成歌曲并播放', 'bf-primary');
      liveSingingStart.disabled = true;
      const musicDownload = button('下载生成的 MP3');
      musicDownload.disabled = true;
      musicActions.append(identifyMusicClues, composeSong, liveSingingStart, musicDownload);
      musicModule.appendChild(musicActions);
      const musicAudio = make('audio');
      musicAudio.controls = true;
      musicAudio.hidden = true;
      musicAudio.preload = 'none';
      musicModule.appendChild(musicAudio);
      let musicAudioObjectUrl = null;
      const liveSingingNote = make(
        'p',
        'bf-muted',
        '使用 ACE-Step 1.5 生成带人声与伴奏的原创歌曲。默认使用原创合成音色；音乐模块独立开关，不会改变普通语音聊天。',
      );
      musicModule.appendChild(liveSingingNote);
      const musicState = make('div', 'bf-muted', '音乐模块已关闭。开启后会检查本机 ACE-Step 1.5 服务。');
      musicModule.appendChild(musicState);
      panel.appendChild(musicModule);
      musicToggle.addEventListener('change', async () => {
        musicModule.hidden = !musicToggle.checked;
        identifyMusicClues.disabled = !musicToggle.checked || !audioSourceSelect.value;
        composeSong.disabled = !musicToggle.checked;
        recognizeMusicFile.disabled = !musicToggle.checked || !musicFileInput.files?.length;
        liveSingingStart.disabled = true;
        musicDownload.disabled = !musicAudioObjectUrl;
        if (!musicToggle.checked) {
          musicState.textContent = '音乐模块已关闭；普通语音聊天和系统听觉权限不受影响。';
          return;
        }
        musicState.textContent = '正在检查本机 ACE-Step 1.5 歌曲生成服务…';
        try {
          const response = await fetch(BASE + '/bigfish/music/status', { cache: 'no-store' });
          const status = await response.json();
          if (!response.ok || status.ok !== true) throw new Error(status.message || '音乐服务状态查询失败');
          liveSingingStart.disabled = !status.available;
          musicState.textContent = status.available
            ? '现场演唱引擎已连接：' + status.provider + '。填写歌词与曲风即可生成带人声和伴奏的歌曲。'
            : status.configured
              ? 'ACE-Step 地址已配置，但本机服务当前无法访问。请启动模型服务后重试。'
              : '尚未配置 ACE-Step。请设置 ACESTEP_API_URL 并重启插件。';
        } catch (error) {
          musicState.textContent = '检查音乐服务失败：' + String((error && error.message) || error);
        }
      });
      musicDownload.addEventListener('click', () => {
        if (!musicAudioObjectUrl) return;
        const link = document.createElement('a');
        link.href = musicAudioObjectUrl;
        link.download = 'bigfish-original-song.mp3';
        link.click();
      });
      liveSingingStart.addEventListener('click', async () => {
        const lyrics = musicLyrics.value.trim();
        const style = musicStyle.value.trim();
        const tempoBpm = Number(musicTempo.value);
        if (!lyrics || !style) {
          musicState.textContent = '请先填写原创歌词和歌曲风格。';
          return;
        }
        liveSingingStart.disabled = true;
        musicState.textContent = '大肥鱼正在创作旋律、生成歌声与伴奏；生成时间取决于本机模型和硬件…';
        try {
          const response = await fetch(BASE + '/bigfish/music/sing', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ lyrics, style, language: 'zh', tempoBpm }),
          });
          const payload = await response.json();
          if (!response.ok || payload.ok !== true) throw new Error(payload.message || '歌曲生成失败');
          const binary = window.atob(payload.audioBase64);
          const bytes = new Uint8Array(binary.length);
          for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
          const blob = new Blob([bytes], { type: payload.mediaType || 'audio/mpeg' });
          if (musicAudioObjectUrl) URL.revokeObjectURL(musicAudioObjectUrl);
          musicAudioObjectUrl = URL.createObjectURL(blob);
          musicAudio.src = musicAudioObjectUrl;
          musicAudio.hidden = false;
          musicDownload.disabled = false;
          musicState.textContent = '歌曲生成成功：人声、旋律与伴奏已合成。正在播放；也可以下载 MP3。';
          await musicAudio.play().catch(() => undefined);
        } catch (error) {
          musicState.textContent = '现场演唱失败：' + String((error && error.message) || error);
        } finally {
          liveSingingStart.disabled = !musicToggle.checked;
        }
      });

      panel.appendChild(make('div', 'bf-section', '记忆神经 · 用户审核的长期记忆'));
      const memoryTopic = make('input');
      memoryTopic.placeholder = '主题 / 游戏 ID（例如 game-demo）';
      memoryTopic.value = 'general';
      panel.appendChild(memoryTopic);
      const memorySummary = make('textarea');
      memorySummary.placeholder = '写下希望大肥鱼记住的观察或经验。原始截图和音频不会保存。';
      panel.appendChild(memorySummary);
      const memoryActions = make('div', 'bf-actions');
      const memoryAdd = button('保存为待审核记忆', 'bf-primary');
      const memoryRefresh = button('刷新记忆');
      memoryActions.append(memoryAdd, memoryRefresh);
      panel.appendChild(memoryActions);
      const memoryReviewNote = make('input');
      memoryReviewNote.value = '已由用户核对';
      memoryReviewNote.placeholder = '审核说明（验证时必填）';
      panel.appendChild(memoryReviewNote);
      const memoryList = make('div', 'bf-muted', '正在读取记忆…');
      panel.appendChild(memoryList);
      this.bigFishMemoryElements = {
        memoryTopic,
        memorySummary,
        memoryAdd,
        memoryRefresh,
        memoryReviewNote,
        memoryList,
      };

      panel.appendChild(make('div', 'bf-section', '其他神经模块'));
      panel.appendChild(
        make(
          'p',
          'bf-muted',
          '后台学习只处理已提交的结构化游戏事件，不采集屏幕/麦克风、不调用云模型，也不会自动验证候选记忆。键鼠行动仍未接入。',
        ),
      );

      const stopAll = button('关闭全部已授权能力', 'bf-danger');
      panel.appendChild(stopAll);
      const footer = make('p', 'bf-muted', '本次授权只在当前桌面会话有效；关闭 helper 后自动撤销。');
      panel.appendChild(footer);
      document.body.appendChild(panel);

      this.bigFishPanel = panel;
      this.bigFishPanelOpen = true;
      this.bigFishPanelElements = {
        statusLine,
        capabilityButtons,
        captureButton,
        refreshWindows,
        gameSelect,
        startGame,
        stopGame,
        analyzeGame,
        preview,
        gameState,
        startMic,
        stopMic,
        refreshAudioSources,
        captureAudio,
        audioSourceSelect,
        audioTranscript,
        copyAudioTranscript,
        audioState,
      };
      this.syncInputBusy();
      this.setInteractive(true);

      const stopLearningHeartbeat = async () => {
        if (window.__bigFishLearningHeartbeat) {
          clearInterval(window.__bigFishLearningHeartbeat);
          window.__bigFishLearningHeartbeat = null;
        }
        try {
          await fetch(BASE + '/learning-consent', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ enabled: false }),
          });
        } catch (_) {}
      };

      const startLearningHeartbeat = async () => {
        if (window.__bigFishLearningHeartbeat) return;
        const renew = async () => {
          const response = await fetch(BASE + '/learning-consent', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ enabled: true }),
          });
          const payload = await response.json();
          if (!response.ok || payload.ok === false)
            throw new Error(payload.message || 'learning-consent-renewal-failed');
        };
        try {
          await renew();
          window.__bigFishLearningHeartbeat = setInterval(() => {
            void renew().catch(async (error) => {
              clearInterval(window.__bigFishLearningHeartbeat);
              window.__bigFishLearningHeartbeat = null;
              statusLine.textContent = '后台学习授权续租失败，已停止：' + String((error && error.message) || error);
              try {
                const state = await window.petBridge.setBigFishCapability('backgroundLearning', false);
                updateStatus(state);
              } catch (_) {}
            });
          }, 10_000);
        } catch (error) {
          statusLine.textContent = '后台学习授权失败：' + String((error && error.message) || error);
          try {
            const state = await window.petBridge.setBigFishCapability('backgroundLearning', false);
            updateStatus(state);
          } catch (_) {}
        }
      };

      const updateStatus = (state) => {
        if (!state || !state.capabilities) return;
        const enabled = Object.values(state.capabilities).filter(Boolean).length;
        statusLine.textContent =
          state.state === 'stopped'
            ? '本次会话已停止。请重启桌面宠物以重新授权。'
            : '会话运行中 · 已授权 ' + enabled + ' 项能力（仅显示真实接线状态）';
        for (const item of CAPABILITIES) {
          const control = capabilityButtons.get(item.name);
          if (!control) continue;
          const on = state.capabilities[item.name] === true;
          control.textContent = item.active ? (on ? '已开启' : '开启') : '未接入';
          control.setAttribute('aria-pressed', String(on));
        }
        captureButton.disabled = state.capabilities.screenObservation !== true;
        refreshWindows.disabled = state.capabilities.screenObservation !== true;
        startGame.disabled = state.capabilities.screenObservation !== true;
        analyzeGame.disabled = state.capabilities.screenObservation !== true || !this.bigFishLastFrame;
        if (state.capabilities.inputControl !== true && inputLeaseActive) {
          void window.petBridge.stopBigFishInput().catch(() => {});
          inputLeaseActive = false;
        }
        syncInputControls();
        startMic.disabled = state.capabilities.microphone !== true;
        stopMic.disabled = state.capabilities.microphone !== true;
        refreshAudioSources.disabled = state.capabilities.systemAudio !== true;
        captureAudio.disabled = state.capabilities.systemAudio !== true || !audioSourceSelect.value;
        identifyMusicClues.disabled =
          !musicToggle.checked || state.capabilities.systemAudio !== true || !audioSourceSelect.value;
        if (state.capabilities.screenObservation !== true) {
          stopLiveVision();
          void window.petBridge.stopGameObserver().catch(() => {});
        }
        if (state.capabilities.systemAudio !== true) stopLiveAudio();
        if (state.capabilities.systemAudio !== true && this.bigFishAudioCapture) {
          this.stopBigFishAudioCapture();
          audioState.textContent = '系统声音权限已撤销，采集已停止。';
        }
        if (state.capabilities.backgroundLearning !== true && window.__bigFishLearningHeartbeat) {
          void stopLearningHeartbeat();
        }
      };

      this.bigFishStopLiveVision = stopLiveVision;
      this.bigFishStopLiveAudio = stopLiveAudio;
      this.bigFishUpdateStatus = updateStatus;
      this.bigFishStatusUnsubscribe = window.petBridge.onBigFishStatus(updateStatus);
      this.bigFishFrameUnsubscribe = window.petBridge.onGameFrame((frame) => {
        this.bigFishLastFrame = frame;
        preview.src = frame.dataUrl;
        preview.hidden = false;
        analyzeGame.disabled = false;
        gameState.textContent =
          '已收到画面 · ' + frame.width + '×' + frame.height + ' · ' + new Date(frame.capturedAt).toLocaleTimeString();
      });
      this.bigFishObserverUnsubscribe = window.petBridge.onGameObserverState((state) => {
        gameState.textContent = '游戏观察：' + state.state + (state.reason ? ' · ' + state.reason : '');
      });

      close.addEventListener('click', () => this.closeBigFishPanel());
      captureButton.addEventListener('click', async () => {
        captureButton.disabled = true;
        gameState.textContent = '正在截取桌面，并把截图与说明作为同一条消息发送到 DSH 原生聊天…';
        try {
          const frame = await window.petBridge.captureScreen();
          if (!frame || !frame.data) throw new Error('没有取得桌面截图');
          const dataUrl = 'data:' + frame.mediaType + ';base64,' + frame.data;
          await analyzeVisionFrame({ dataUrl, capturedAt: Date.now() }, '单次桌面截图');
          gameState.textContent = '截图已送入 DSH 当前视觉分析 API。';
        } catch (error) {
          gameState.textContent = '截图发送失败：' + String((error && error.message) || error);
        } finally {
          captureButton.disabled = false;
        }
      });
      refreshWindows.addEventListener('click', async () => {
        try {
          const windows = await window.petBridge.listGameWindows();
          gameSelect.replaceChildren(makeOption('选择游戏窗口 / 桌面屏幕…', ''));
          for (const item of windows) {
            if (!item.thumbnailAvailable) continue;
            const sourceLabel = item.kind === 'screen' ? '桌面屏幕 · ' : '窗口 · ';
            gameSelect.appendChild(makeOption(sourceLabel + (item.name || item.id), item.id));
          }
          gameState.textContent = windows.length
            ? '找到 ' + windows.length + ' 个可观察来源（游戏窗口、浏览器窗口或桌面屏幕）。请选择一个。'
            : '没有找到可观察窗口或桌面屏幕来源。';
        } catch (error) {
          gameState.textContent = '无法读取窗口列表：' + String((error && error.message) || error);
        }
      });
      startGame.addEventListener('click', async () => {
        if (!gameSelect.value) {
          gameState.textContent = '请先选择一个游戏窗口。';
          return;
        }
        try {
          const state = await window.petBridge.startGameObserver({ sourceId: gameSelect.value, interval: 500 });
          gameState.textContent =
            '游戏观察：' + state.state + ' · ' + (gameSelect.selectedOptions[0]?.textContent || '');
        } catch (error) {
          gameState.textContent = '启动失败：' + String((error && error.message) || error);
        }
      });
      stopGame.addEventListener('click', async () => {
        try {
          const state = await window.petBridge.stopGameObserver();
          gameState.textContent = '游戏观察：' + state.state;
        } catch (error) {
          gameState.textContent = '停止失败：' + String((error && error.message) || error);
        }
      });
      analyzeGame.addEventListener('click', () => {
        const frame = this.bigFishLastFrame;
        if (!frame || typeof frame.dataUrl !== 'string') return;
        void analyzeVisionFrame(frame, '用户手动分析');
      });
      startMic.addEventListener('click', () => void this.startHearChat());
      stopMic.addEventListener('click', () => this.stopHearChat());

      const refreshSystemAudioSources = async () => {
        try {
          const sources = await window.petBridge.listBigFishAudioSources();
          audioSourceSelect.replaceChildren(makeOption('选择显示器音频源…', ''));
          for (const source of sources) {
            audioSourceSelect.appendChild(makeOption(source.name || source.id, source.id));
          }
          audioState.textContent = sources.length
            ? '找到 ' + sources.length + ' 个显示器音频源。选择一个后可手动采集 5 秒。'
            : '没有找到可用显示器音频源。';
        } catch (error) {
          audioState.textContent = '刷新音频源失败：' + String((error && error.message) || error);
        }
        captureAudio.disabled = !audioSourceSelect.value;
        identifyMusicClues.disabled = !musicToggle.checked || !audioSourceSelect.value;
      };
      refreshAudioSources.addEventListener('click', () => void refreshSystemAudioSources());
      audioSourceSelect.addEventListener('change', () => {
        if (this.bigFishLiveAudioActive) {
          stopLiveAudio();
          audioState.textContent = '音频来源已更改，旧来源的持续采集已停止；请重新启动识别。';
        }
        captureAudio.disabled = !audioSourceSelect.value;
        identifyMusicClues.disabled = !audioSourceSelect.value;
      });
      captureAudio.addEventListener('click', async () => {
        if (!audioSourceSelect.value) {
          audioState.textContent = '请先选择一个显示器音频源。';
          return;
        }
        captureAudio.disabled = true;
        audioState.textContent = '正在采集 5 秒系统声音并调用 DSH 语音识别…';
        try {
          const transcript = await this.captureBigFishSystemAudio(audioSourceSelect.value);
          audioTranscript.value = transcript;
          if (transcript.trim()) {
            await sendToNativeDsh(
              '这是我主动采集的 5 秒系统音频语音识别结果。请结合上下文理解内容并继续对话：\\n\\n' + transcript,
            );
            audioState.textContent = '识别完成，转写文本已送入 DSH 原生会话；原始音频没有写入长期记忆。';
          } else {
            audioState.textContent = '识别完成，但没有检测到清晰语音。';
          }
        } catch (error) {
          audioState.textContent = '系统声音识别失败：' + String((error && error.message) || error);
        } finally {
          captureAudio.disabled = !audioSourceSelect.value;
          identifyMusicClues.disabled = !audioSourceSelect.value;
        }
      });
      copyAudioTranscript.addEventListener('click', async () => {
        if (!audioTranscript.value.trim()) {
          audioState.textContent = '当前没有可复制的识别文字。';
          return;
        }
        try {
          await navigator.clipboard.writeText(audioTranscript.value);
          audioState.textContent = '识别文字已复制。';
        } catch (error) {
          audioState.textContent = '复制失败：' + String((error && error.message) || error);
        }
      });

      musicFileInput.addEventListener('change', () => {
        recognizeMusicFile.disabled = !musicToggle.checked || !musicFileInput.files?.length;
      });
      recognizeMusicFile.addEventListener('click', async () => {
        const file = musicFileInput.files?.[0];
        if (!file) return;
        if (file.size > 12 * 1024 * 1024) {
          musicState.textContent = '音频文件超过 12 MiB，请先裁剪为 8–120 秒的片段。';
          return;
        }
        recognizeMusicFile.disabled = true;
        musicState.textContent = '正在使用本地 Chromaprint 生成音频指纹，再查询 AcoustID 曲库…';
        try {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error || new Error('音频读取失败'));
            reader.readAsDataURL(file);
          });
          const response = await fetch(BASE + '/bigfish/music/recognize', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ audioBase64: String(dataUrl).split(',')[1] || '' }),
          });
          const payload = await response.json();
          if (!response.ok || payload.ok === false) throw new Error(payload.message || '音乐识别请求失败');
          const recognition = payload.recognition;
          if (recognition.status === 'matched') {
            const match = recognition.match;
            musicTranscript.value = match.title + ' — ' + match.artist;
            musicState.textContent =
              '识别成功：' +
              match.title +
              ' — ' +
              match.artist +
              '（匹配分数 ' +
              match.score.toFixed(3) +
              '）。已将音乐分析任务送入 DSH，并保存为待审核长期记忆。';
          } else if (recognition.status === 'ambiguous') {
            musicState.textContent =
              '检测到多个相近版本，暂不自动记忆，请检查候选结果：' +
              recognition.alternatives
                .map((item) => item.title + ' — ' + item.artist + ' (' + item.score.toFixed(2) + ')')
                .join('；');
          } else {
            musicState.textContent =
              '暂未可靠识别：' + recognition.reason + '。不会猜测歌名；可换取更清晰、较完整的片段再试。';
          }
          await refreshMemory();
        } catch (error) {
          musicState.textContent = '音乐指纹识别失败：' + String((error && error.message) || error);
        } finally {
          recognizeMusicFile.disabled = !musicToggle.checked || !musicFileInput.files?.length;
        }
      });
      identifyMusicClues.addEventListener('click', async () => {
        if (!audioSourceSelect.value) {
          musicState.textContent = '请先在“系统听觉”区域刷新并选择一个音频源。';
          return;
        }
        identifyMusicClues.disabled = true;
        musicState.textContent = '正在采集 5 秒音频并调用已配置的 DSH 语音识别服务…';
        try {
          const transcript = await this.captureBigFishSystemAudio(audioSourceSelect.value);
          musicTranscript.value = transcript;
          if (!transcript.trim()) {
            musicState.textContent = '没有识别到清晰人声或歌词；可换一段更清楚的片段再试。';
            return;
          }
          const prompt =
            '请根据以下从我主动采集的音乐片段中识别出的文字线索，分析可能的歌曲主题、语言、关键词与风格。' +
            '如果证据不足，请明确说明无法确认歌名或歌手，不要猜测。\\n\\n识别文本：\\n' +
            transcript;
          await sendToNativeDsh(prompt);
          musicState.textContent = '歌词线索已送入 DSH 原生会话，由当前模型分析；仅凭转写文本不能保证确认歌名或歌手。';
        } catch (error) {
          musicState.textContent = '音乐片段处理失败：' + String((error && error.message) || error);
        } finally {
          identifyMusicClues.disabled = false;
        }
      });
      composeSong.addEventListener('click', async () => {
        const prompt =
          '请为我和大肥鱼创作一首完全原创的歌曲。请输出歌曲名、主题、完整原创歌词（含主歌/副歌标签）、建议速度(BPM)、曲风和配器说明。歌词必须原创，不得引用或改写现有歌曲歌词，也不要模仿真实歌手的声音。请把完整歌词放在回答最前面，方便自动填入歌词框。';
        const cursorBeforeRequest = nativeChatCursor;
        composeSong.disabled = true;
        musicState.textContent = '正在请当前 DSH 模型创作原创歌词；收到回复后会自动填入歌词框…';
        try {
          await sendToNativeDsh(prompt);
          const deadline = Date.now() + 120_000;
          let cursor = cursorBeforeRequest;
          while (Date.now() < deadline) {
            const response = await fetch(BASE + '/bigfish/events?after=' + cursor, { cache: 'no-store' });
            const payload = await response.json();
            if (!response.ok || payload.ok !== true) throw new Error(payload.message || '歌词回复读取失败');
            const reply = (payload.events || []).find((event) => event.role === 'assistant');
            if (reply?.text?.trim()) {
              musicLyrics.value = reply.text.trim();
              musicState.textContent = '原创歌词草案已自动填入。你可以编辑歌词和曲风，再点击“生成歌曲并播放”。';
              return;
            }
            for (const event of payload.events || []) cursor = Math.max(cursor, Number(event.id) || 0);
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
          musicState.textContent = '已发送作词请求，但暂未收到 DSH 回复。请检查当前会话是否正常运行，再试一次。';
        } catch (error) {
          musicState.textContent = '歌曲创作任务失败：' + String((error && error.message) || error);
        } finally {
          composeSong.disabled = !musicToggle.checked;
        }
      });
      const refreshMemory = async () => {
        try {
          const response = await fetch(BASE + '/neural-memory?includeCandidates=true', { cache: 'no-store' });
          const payload = await response.json();
          if (!response.ok || payload.ok === false) throw new Error(payload.message || 'memory-load-failed');
          memoryList.replaceChildren();
          if (!payload.memories.length) {
            memoryList.textContent = '还没有保存的记忆。';
            return;
          }
          for (const item of payload.memories) {
            const card = make('div', 'bf-memory-card');
            const status = item.status === 'verified' ? '已验证' : item.status === 'candidate' ? '待审核' : '已拒绝';
            card.appendChild(make('strong', '', status + ' · ' + item.topicId));
            card.appendChild(make('small', '', item.evidence.map((entry) => entry.summary).join(' / ')));
            if (item.status === 'candidate') {
              const actions = make('div', 'bf-actions');
              const verify = button('验证并记住');
              const reject = button('拒绝');
              verify.addEventListener('click', async () => {
                const note = memoryReviewNote.value.trim();
                if (!note) {
                  memoryList.textContent = '验证前请填写审核说明。';
                  return;
                }
                try {
                  const res = await fetch(BASE + '/neural-memory/verify', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ id: item.id, note }),
                  });
                  const data = await res.json();
                  if (!res.ok || data.ok === false) throw new Error(data.message || 'memory-verify-failed');
                  await refreshMemory();
                } catch (error) {
                  memoryList.textContent = '验证失败：' + String((error && error.message) || error);
                }
              });
              reject.addEventListener('click', async () => {
                const note = memoryReviewNote.value.trim();
                if (!note) {
                  memoryList.textContent = '拒绝前请填写审核说明。';
                  return;
                }
                try {
                  const res = await fetch(BASE + '/neural-memory/reject', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ id: item.id, note }),
                  });
                  const data = await res.json();
                  if (!res.ok || data.ok === false) throw new Error(data.message || 'memory-reject-failed');
                  await refreshMemory();
                } catch (error) {
                  memoryList.textContent = '拒绝失败：' + String((error && error.message) || error);
                }
              });
              actions.append(verify, reject);
              card.appendChild(actions);
            }
            memoryList.appendChild(card);
          }
        } catch (error) {
          memoryList.textContent = '读取记忆失败：' + String((error && error.message) || error);
        }
      };
      memoryRefresh.addEventListener('click', () => void refreshMemory());
      memoryAdd.addEventListener('click', async () => {
        const summary = memorySummary.value.trim();
        const topicId = memoryTopic.value.trim();
        if (!summary || !topicId) {
          memoryList.textContent = '请填写记忆内容和主题。';
          return;
        }
        try {
          const now = Date.now();
          const response = await fetch(BASE + '/neural-memory/candidates', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              id: 'memory-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 8),
              sessionId: 'desktop-' + now.toString(36),
              topicId,
              now,
              evidence: [
                {
                  modality: 'text',
                  sourceId: 'user-entered-note',
                  observedAt: now,
                  modelId: 'desktop-user-note',
                  confidence: 1,
                  summary,
                },
              ],
            }),
          });
          const payload = await response.json();
          if (!response.ok || payload.ok === false) throw new Error(payload.message || 'memory-save-failed');
          memorySummary.value = '';
          await refreshMemory();
        } catch (error) {
          memoryList.textContent = '保存失败：' + String((error && error.message) || error);
        }
      });
      void refreshMemory();

      stopAll.addEventListener('click', async () => {
        await stopAutonomousSkillLearning(true);
        try {
          try {
            await window.petBridge.stopGameObserver();
          } catch (_) {}
          try {
            await window.petBridge.stopBigFishInput();
          } catch (_) {}
          inputLeaseActive = false;
          syncInputControls();
          this.stopBigFishAudioCapture();
          await stopLearningHeartbeat();
          musicToggle.checked = false;
          musicModule.hidden = true;
          identifyMusicClues.disabled = true;
          composeSong.disabled = true;
          const state = await window.petBridge.stopBigFishCapabilities();
          updateStatus(state);
          gameState.textContent = '已停止所有观察与授权能力。';
          startMic.disabled = true;
          stopMic.disabled = true;
        } catch (error) {
          statusLine.textContent = '停止失败：' + String((error && error.message) || error);
        }
      });

      void window.petBridge
        .getBigFishStatus()
        .then((state) => {
          updateStatus(state);
          if (state.capabilities.backgroundLearning === true) void startLearningHeartbeat();
        })
        .catch((error) => {
          statusLine.textContent = '读取能力状态失败：' + String((error && error.message) || error);
        });
    },

    async startBigFishContinuousSystemAudio(sourceId, onTranscript, onStatus = () => {}) {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        throw new Error('当前 Electron 环境不支持桌面音频采集');
      }
      if (this.bigFishAudioCapture) this.stopBigFishAudioCapture();
      const capture = {
        stream: null,
        context: null,
        source: null,
        processor: null,
        gain: null,
        abort: new AbortController(),
        chunks: [],
        sampleCount: 0,
        carry: new Float32Array(0),
        queue: [],
        processing: false,
        droppedChunks: 0,
      };
      this.bigFishAudioCapture = capture;
      const TARGET_SECONDS = 5;
      const OVERLAP_SECONDS = 0.25;
      const MAX_QUEUE = 4;
      const MIN_RMS = 0.0025;
      try {
        const mandatory = { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId };
        capture.stream = await navigator.mediaDevices.getUserMedia({
          audio: { mandatory },
          video: { mandatory: { ...mandatory, maxWidth: 2, maxHeight: 2, maxFrameRate: 1 } },
        });
        if (!capture.stream.getAudioTracks().length) throw new Error('所选来源没有可用系统音频轨道');
        const audioStream = new window.MediaStream(capture.stream.getAudioTracks());
        const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextCtor) throw new Error('当前环境不支持 Web Audio');
        capture.context = new AudioContextCtor({ sampleRate: 16000 });
        await capture.context.resume();
        capture.source = capture.context.createMediaStreamSource(audioStream);
        capture.processor = capture.context.createScriptProcessor(4096, 1, 1);
        capture.gain = capture.context.createGain();
        capture.gain.gain.value = 0;

        const transcribe = async (samples) => {
          const pcm = resampleMono(samples, capture.context.sampleRate, 16000);
          const wav = encodePcmWav(pcm, 16000);
          let lastError;
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (capture.abort.signal.aborted) throw new Error('系统声音采集已停止');
            try {
              const response = await fetch(BASE + '/voice/hear', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ audio: toBase64(wav) }),
                signal: capture.abort.signal,
              });
              const payload = await response.json();
              if (!response.ok || payload.ok === false) {
                const error = new Error(payload.message || payload.reason || '语音识别服务失败');
                error.retryable = response.status === 408 || response.status === 429 || response.status >= 500;
                throw error;
              }
              if (typeof payload.text !== 'string') throw new Error('语音识别服务返回格式无效');
              return payload.text;
            } catch (error) {
              lastError = error;
              if (capture.abort.signal.aborted || error?.name === 'AbortError' || error?.retryable === false) {
                throw error;
              }
              if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
            }
          }
          throw lastError || new Error('语音识别连续重试失败');
        };

        const drainQueue = async () => {
          if (capture.processing) return;
          capture.processing = true;
          try {
            while (capture.queue.length && !capture.abort.signal.aborted) {
              const samples = capture.queue.shift();
              try {
                const transcript = await transcribe(samples);
                if (transcript.trim()) await onTranscript(transcript.trim());
                else onStatus('持续听觉运行中 · 当前片段未识别出清晰语音，继续采集。');
              } catch (error) {
                if (!capture.abort.signal.aborted) {
                  onStatus('单个音频片段识别失败，已继续监听：' + String((error && error.message) || error));
                }
              }
              if (capture.droppedChunks) {
                onStatus('识别队列繁忙，已丢弃 ' + capture.droppedChunks + ' 个过期片段；采集仍在继续。');
                capture.droppedChunks = 0;
              }
            }
          } finally {
            capture.processing = false;
            if (capture.queue.length && !capture.abort.signal.aborted) void drainQueue();
          }
        };

        const targetSamples = Math.floor(capture.context.sampleRate * TARGET_SECONDS);
        const overlapSamples = Math.floor(capture.context.sampleRate * OVERLAP_SECONDS);
        capture.processor.onaudioprocess = (event) => {
          if (capture.abort.signal.aborted) return;
          const frame = new Float32Array(event.inputBuffer.getChannelData(0));
          capture.chunks.push(frame);
          capture.sampleCount += frame.length;
          if (capture.sampleCount < targetSamples) return;
          const combined = new Float32Array(capture.sampleCount);
          let offset = 0;
          for (const chunk of capture.chunks) {
            combined.set(chunk, offset);
            offset += chunk.length;
          }
          let energy = 0;
          for (let i = 0; i < combined.length; i += 1) energy += combined[i] * combined[i];
          const rms = Math.sqrt(energy / Math.max(1, combined.length));
          const segment = new Float32Array(capture.carry.length + combined.length);
          segment.set(capture.carry);
          segment.set(combined, capture.carry.length);
          capture.carry = combined.slice(Math.max(0, combined.length - overlapSamples));
          capture.chunks = [];
          capture.sampleCount = 0;
          if (rms < MIN_RMS) {
            onStatus('持续采集中 · 当前片段接近静音，已跳过无效识别请求。');
            return;
          }
          if (capture.queue.length >= MAX_QUEUE) {
            capture.queue.shift();
            capture.droppedChunks += 1;
          }
          capture.queue.push(segment);
          void drainQueue();
        };
        capture.source.connect(capture.processor);
        capture.processor.connect(capture.gain);
        capture.gain.connect(capture.context.destination);
        onStatus('持续音频采集已连接，正在实时分段识别。');
        return capture;
      } catch (error) {
        this.stopBigFishAudioCapture();
        throw error;
      }
    },

    async captureBigFishSystemAudio(sourceId) {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        throw new Error('当前 Electron 环境不支持桌面音频采集');
      }
      const capture = {
        stream: null,
        context: null,
        source: null,
        processor: null,
        gain: null,
        abort: new AbortController(),
      };
      this.bigFishAudioCapture = capture;
      try {
        const mandatory = { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId };
        capture.stream = await navigator.mediaDevices.getUserMedia({
          audio: { mandatory },
          video: { mandatory: { ...mandatory, maxWidth: 2, maxHeight: 2, maxFrameRate: 1 } },
        });
        if (!capture.stream.getAudioTracks().length) throw new Error('所选来源没有可用系统音频轨道');
        const audioStream = new window.MediaStream(capture.stream.getAudioTracks());
        const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextCtor) throw new Error('当前环境不支持 Web Audio');
        capture.context = new AudioContextCtor({ sampleRate: 16000 });
        capture.source = capture.context.createMediaStreamSource(audioStream);
        capture.processor = capture.context.createScriptProcessor(4096, 1, 1);
        capture.gain = capture.context.createGain();
        capture.gain.gain.value = 0;
        const chunks = [];
        capture.processor.onaudioprocess = (event) => {
          chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
        };
        capture.source.connect(capture.processor);
        capture.processor.connect(capture.gain);
        capture.gain.connect(capture.context.destination);
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 5000);
          capture.abort.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(new Error('系统声音采集已停止'));
            },
            { once: true },
          );
        });
        const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
        if (!total) throw new Error('没有采集到音频样本');
        const combined = new Float32Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          combined.set(chunk, offset);
          offset += chunk.length;
        }
        const pcm = resampleMono(combined, capture.context.sampleRate, 16000);
        const wav = encodePcmWav(pcm, 16000);
        const response = await fetch(BASE + '/voice/hear', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ audio: toBase64(wav) }),
        });
        const payload = await response.json();
        if (!response.ok || payload.ok === false)
          throw new Error(payload.message || payload.reason || '语音识别服务失败');
        return typeof payload.text === 'string' ? payload.text : '';
      } finally {
        this.stopBigFishAudioCapture();
      }
    },

    stopBigFishAudioCapture() {
      const capture = this.bigFishAudioCapture;
      if (!capture) return;
      this.bigFishAudioCapture = null;
      capture.abort.abort();
      capture.queue?.splice(0, capture.queue.length);
      if (capture.processor) capture.processor.onaudioprocess = null;
      try {
        capture.processor?.disconnect();
      } catch (_) {}
      try {
        capture.source?.disconnect();
      } catch (_) {}
      try {
        capture.gain?.disconnect();
      } catch (_) {}
      for (const track of capture.stream?.getTracks?.() || []) track.stop();
      if (capture.context && capture.context.state !== 'closed') void capture.context.close().catch(() => {});
    },

    closeBigFishPanel() {
      if (!this.bigFishPanel) return;
      if (this.bigFishNativeChatTimer) clearInterval(this.bigFishNativeChatTimer);
      if (this.bigFishMusicAudioObjectUrl) {
        URL.revokeObjectURL(this.bigFishMusicAudioObjectUrl);
        this.bigFishMusicAudioObjectUrl = null;
      }
      this.bigFishStopLiveVision?.();
      this.bigFishStopLiveAudio?.();
      if (this.bigFishLiveVisionTimer) clearInterval(this.bigFishLiveVisionTimer);
      if (this.bigFishLiveAudioTimer) clearInterval(this.bigFishLiveAudioTimer);
      this.bigFishLiveVisionTimer = undefined;
      this.bigFishLiveAudioTimer = undefined;
      this.bigFishNativeChatTimer = null;
      this.stopBigFishAudioCapture();
      void window.petBridge?.stopBigFishInput?.().catch(() => {});
      this.bigFishPanel.remove();
      this.bigFishPanel = null;
      this.bigFishPanelOpen = false;
      this.bigFishStatusUnsubscribe?.();
      this.bigFishFrameUnsubscribe?.();
      this.bigFishObserverUnsubscribe?.();
      this.bigFishStatusUnsubscribe = null;
      this.bigFishFrameUnsubscribe = null;
      this.bigFishObserverUnsubscribe = null;
      this.bigFishPanelElements = null;
      this.bigFishMemoryElements = null;
      this.syncInputBusy();
      if (!this.inputBusy()) this.setInteractive(false);
    },
  });
})();
