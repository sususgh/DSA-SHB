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
      detail: 'Windows 用户主动选择显示器音频源后，可采集 5 秒样本并转写；不会持续监听。',
      active: true,
    },
    {
      name: 'backgroundLearning',
      label: '后台学习',
      detail: '在你明确开启后，将实时视觉分析摘要按频率限制写入待审核记忆候选；不保存原始画面内容到记忆。',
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
                stopVisionAnalysis();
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
      const refreshWindows = button('刷新桌面 / 窗口来源');
      screenActions.append(captureButton, refreshWindows);
      panel.appendChild(screenActions);
      const gameSelect = make('select');
      gameSelect.setAttribute('aria-label', '选择要观察的游戏窗口');
      gameSelect.appendChild(makeOption('刷新后选择游戏窗口或整个桌面', ''));
      panel.appendChild(gameSelect);
      const gameActions = make('div', 'bf-actions');
      const startGame = button('开始观察');
      const stopGame = button('停止观察');
      const analyzeGame = button('让 AI 分析当前画面', 'bf-primary');
      gameActions.append(startGame, stopGame, analyzeGame);
      panel.appendChild(gameActions);
      const preview = make('img', 'bf-preview');
      preview.alt = '最近一帧游戏画面预览';
      preview.hidden = true;
      panel.appendChild(preview);
      const gameState = make('div', 'bf-muted', '桌面观察尚未启动。');
      panel.appendChild(gameState);
      const visionOutput = make('div', 'bf-memory-card', 'AI 视觉分析结果将在这里显示。');
      visionOutput.setAttribute('aria-live', 'polite');
      panel.appendChild(visionOutput);
      let visionTimer = null;
      let visionInFlight = false;
      let visionAbort = null;
      let lastVisionFrameAt = 0;
      const stopVisionAnalysis = () => {
        if (visionTimer !== null) clearInterval(visionTimer);
        visionTimer = null;
        if (visionAbort) visionAbort.abort();
        visionAbort = null;
        visionInFlight = false;
      };
      const analyzeVisionFrame = async (frame, source = 'live') => {
        if (!frame || typeof frame.dataUrl !== 'string' || visionInFlight) return;
        const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/.exec(frame.dataUrl);
        if (!match) { visionOutput.textContent = '视觉分析失败：画面不是受支持的图片格式。'; return; }
        visionInFlight = true;
        visionAbort = new AbortController();
        const capturedAt = Number(frame.capturedAt) || Date.now();
        lastVisionFrameAt = capturedAt;
        gameState.textContent = '画面已采集，正在通过 DSH 当前 API 请求视觉分析…';
        try {
          const response = await fetch(BASE + '/vision/analyze?pet=' + encodeURIComponent(this.pet.id) + '&surface=desktop', {
            method: 'POST', headers: { 'content-type': 'application/json' }, signal: visionAbort.signal,
            body: JSON.stringify({
              text: '你正在进行桌面实时视觉观察。请只分析这张最新画面，简洁描述可见内容、界面/游戏状态、重要文字和值得注意的变化。不要猜测看不清的内容；浏览器或视频网站画面也按普通桌面内容理解。此次请求来自 ' + source + '。',
              attachment: { mediaType: match[1], data: match[2] },
            }),
          });
          const payload = await response.json();
          if (!response.ok || payload.ok === false) throw new Error(payload.message || payload.reason || ('DSH API HTTP ' + response.status));
          const resultText = typeof payload.text === 'string' ? payload.text : '';
          if (!resultText) throw new Error('DSH API 已响应但没有视觉分析文本；请检查当前模型是否支持图片输入。');
          visionOutput.textContent = resultText;
          gameState.textContent = 'AI 已分析画面 · ' + new Date(capturedAt).toLocaleTimeString() + ' · DSH API 正常';
          const learningEnabled = capabilityButtons.get('backgroundLearning')?.getAttribute('aria-pressed') === 'true';
          const now = Date.now();
          if (learningEnabled && now - (this.bigFishLastLearningAt || 0) >= 60_000 && resultText !== this.bigFishLastLearningSummary) {
            const learningResponse = await fetch(BASE + '/neural-memory/candidates', {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                id: 'vision-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 8),
                sessionId: 'desktop-vision-' + now.toString(36), topicId: 'desktop-observation', now,
                evidence: [{ modality: 'text', sourceId: 'bigfish-live-vision', observedAt: capturedAt,
                  modelId: 'dsh-active-model', confidence: 0.65, summary: resultText }],
              }),
            });
            const learningPayload = await learningResponse.json();
            if (!learningResponse.ok || learningPayload.ok === false) throw new Error(learningPayload.message || '视觉学习候选保存失败');
            this.bigFishLastLearningAt = now;
            this.bigFishLastLearningSummary = resultText;
            gameState.textContent += ' · 已加入待审核学习记忆';
          }
        } catch (error) {
          if (error && error.name === 'AbortError') return;
          const message = String((error && error.message) || error);
          visionOutput.textContent = '视觉分析失败：' + message;
          gameState.textContent = /image|vision|图片|图像|视觉|unsupported|不支持/i.test(message)
            ? '当前 DSH API / 模型可能不支持图片输入：' + message : 'DSH API 请求失败：' + message;
        } finally { visionInFlight = false; visionAbort = null; }
      };
      const startVisionAnalysis = () => {
        stopVisionAnalysis();
        visionOutput.textContent = '实时视觉分析已启动，正在等待第一帧…';
        visionTimer = setInterval(() => {
          const frame = this.bigFishLastFrame;
          if (!frame || visionInFlight || Number(frame.capturedAt) <= lastVisionFrameAt) return;
          void analyzeVisionFrame(frame, '实时桌面观察');
        }, 3500);
      };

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

      panel.appendChild(make('div', 'bf-section', '系统听觉 · 5 秒音频识别'));
      panel.appendChild(
        make(
          'p',
          'bf-muted',
          '仅支持 Windows。选择显示器音频源后，手动采集 5 秒并调用已配置的语音识别服务；不会持续监听。',
        ),
      );
      const audioActions = make('div', 'bf-actions');
      const refreshAudioSources = button('刷新音频源');
      const captureAudio = button('识别 5 秒系统声音', 'bf-primary');
      audioActions.append(refreshAudioSources, captureAudio);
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
      const audioState = make('div', 'bf-muted', '系统声音尚未采集。');
      panel.appendChild(audioState);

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
          '后台学习开启后，视觉分析摘要会经过频率限制写入待审核记忆；不会保存原始截图，也不会自动验证候选记忆。',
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
        if (state.capabilities.systemAudio !== true && this.bigFishAudioCapture) {
          this.stopBigFishAudioCapture();
          audioState.textContent = '系统声音权限已撤销，采集已停止。';
        }
        if (state.capabilities.backgroundLearning !== true && window.__bigFishLearningHeartbeat) {
          void stopLearningHeartbeat();
        }
      };

      this.bigFishStopVisionAnalysis = stopVisionAnalysis;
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
        try {
          const encoded = await this.captureEncoded();
          const dataUrl = encoded.previewUrl || ('data:' + encoded.mediaType + ';base64,' + encoded.base64);
          await analyzeVisionFrame({ dataUrl, width: encoded.width, height: encoded.height, capturedAt: Date.now() }, '单次桌面截图');
        } catch (error) {
          gameState.textContent = '截图或视觉分析失败：' + String((error && error.message) || error);
        }
      });
      refreshWindows.addEventListener('click', async () => {
        try {
          const windows = await window.petBridge.listGameWindows();
          gameSelect.replaceChildren(makeOption('选择游戏窗口 / 桌面屏幕…', ''));
          for (const item of windows) {
            if (!item.thumbnailAvailable) continue;
            const sourceLabel = item.kind === 'screen' ? '整个桌面 · ' : '应用窗口 · ';
            gameSelect.appendChild(makeOption(sourceLabel + (item.name || item.id), item.id));
          }
          gameState.textContent = windows.length
            ? '找到 ' + windows.length + ' 个可观察来源（桌面、游戏、浏览器及其他应用窗口）。请选择一个。'
            : '没有找到可观察窗口或桌面屏幕来源。';
        } catch (error) {
          gameState.textContent = '无法读取窗口列表：' + String((error && error.message) || error);
        }
      });
      startGame.addEventListener('click', async () => {
        if (!gameSelect.value) {
          gameState.textContent = '请先刷新并选择桌面屏幕或应用窗口。';
          return;
        }
        try {
          const state = await window.petBridge.startGameObserver({ sourceId: gameSelect.value, interval: 750 });
          if (state.state !== 'running') throw new Error('桌面观察未进入 running 状态');
          startVisionAnalysis();
          gameState.textContent = '桌面观察已启动 · ' + (gameSelect.selectedOptions[0]?.textContent || '') + ' · 正在连接 DSH API';
        } catch (error) {
          gameState.textContent = '启动失败：' + String((error && error.message) || error);
        }
      });
      stopGame.addEventListener('click', async () => {
        try {
          stopVisionAnalysis();
          const state = await window.petBridge.stopGameObserver();
          gameState.textContent = '桌面观察：' + state.state + ' · AI 分析已停止';
        } catch (error) {
          gameState.textContent = '停止失败：' + String((error && error.message) || error);
        }
      });
      analyzeGame.addEventListener('click', () => {
        const frame = this.bigFishLastFrame;
        if (!frame) { gameState.textContent = '尚未收到画面，请先启动桌面观察。'; return; }
        void analyzeVisionFrame(frame, '用户手动分析');
      });
      startMic.addEventListener('click', () => void this.startHearChat());
      stopMic.addEventListener('click', () => this.stopHearChat());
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
        stopVisionAnalysis();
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
      this.bigFishStopVisionAnalysis?.();
      this.bigFishStopVisionAnalysis = null;
      void window.petBridge?.stopGameObserver?.().catch(() => {});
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
