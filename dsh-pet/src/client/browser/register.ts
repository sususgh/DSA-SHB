/**
 * DSH-native browser/search workspace.
 *
 * Search is delegated to the active DSH Agent and its configured tools. This UI
 * does not call an independent search provider or create a second model session.
 */
import { ROUTE_PATH } from '../../shared/constants.ts';

interface BrowserRuntime {
  readonly h: (type: unknown, props?: Record<string, unknown>) => unknown;
  readonly useState: <T>(initial: T) => [T, (next: T | ((previous: T) => T)) => void];
  readonly useEffect: (effect: () => void | (() => void), deps: readonly unknown[]) => void;
}

interface BrowserHost {
  get?(name: string): unknown;
  slots: {
    inject(name: string, generator: () => Generator<unknown, void, unknown>): void;
    register(registration: { name: string; key: string; order: number }, component: () => unknown): () => void;
  };
}

interface BrowserEvent {
  readonly id: number;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly time: number;
}

const TAB_ID = 'dsh-native-browser';
const TAB_KIND = 'dsh-native-browser';

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok || !value || typeof value !== 'object') {
    const message = (value as { message?: unknown } | null)?.message;
    throw new Error(typeof message === 'string' ? message : 'DSH 请求失败（HTTP ' + response.status + '）');
  }
  const body = value as Record<string, unknown>;
  if (body.ok !== true) throw new Error(typeof body.message === 'string' ? body.message : 'DSH 会话请求失败');
  return body;
}

function makeBrowserPanel(rt: BrowserRuntime): () => unknown {
  const { h, useState, useEffect } = rt;
  return function DshNativeBrowserPanel(): unknown {
    const [query, setQuery] = useState('');
    const [events, setEvents] = useState<BrowserEvent[]>([]);
    const [status, setStatus] = useState('已连接 DSH 浏览器客户端；搜索将交给当前 DSH 会话处理。');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
      let stopped = false;
      let cursor = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const poll = async (): Promise<void> => {
        try {
          const response = await fetch(ROUTE_PATH + '/bigfish/events?after=' + cursor, { cache: 'no-store' });
          const body = await readJson(response);
          if (stopped) return;
          const rows = Array.isArray(body.events) ? body.events : [];
          const next: BrowserEvent[] = [];
          for (const raw of rows) {
            if (!raw || typeof raw !== 'object') continue;
            const item = raw as Partial<BrowserEvent>;
            if (typeof item.id !== 'number' || typeof item.text !== 'string') continue;
            cursor = Math.max(cursor, item.id);
            if (item.role === 'user' || item.role === 'assistant') next.push({
              id: item.id, role: item.role, text: item.text, time: typeof item.time === 'number' ? item.time : Date.now(),
            });
          }
          if (next.length) setEvents((previous) => [...previous, ...next].slice(-80));
        } catch (error) {
          if (!stopped) setStatus(error instanceof Error ? error.message : String(error));
        } finally {
          if (!stopped) timer = setTimeout(() => void poll(), 850);
        }
      };
      void poll();
      return () => { stopped = true; if (timer !== undefined) clearTimeout(timer); };
    }, []);

    const search = async (): Promise<void> => {
      const text = query.trim();
      if (!text || busy) return;
      setBusy(true);
      setStatus('正在把搜索任务发送到 DSH 当前会话……');
      const instruction =
        '【DSH 浏览器搜索任务】请直接使用当前 DSH Agent 已配置并可用的网页搜索、网页读取和图片搜索工具完成下面的请求。' +
        '所有搜索、网页内容和图片结果必须在当前 DSH 原生会话中产生并保留，让用户能在 DSH 对话框实时查看；不要调用独立搜索服务，不要创建第二个模型/API 会话。' +
        '如果图片搜索工具可用，请把相关图片结果及来源链接直接呈现在本次 DSH 对话中；如果工具不可用，明确说明，不要伪造图片或搜索结果。' +
        '对网页资料标明来源链接，并区分事实与推断。用户请求：' + text;
      try {
        const response = await fetch(ROUTE_PATH + '/bigfish/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: instruction }),
        });
        await readJson(response);
        setQuery('');
        setStatus('任务已提交到 DSH。搜索进度、网页资料和图片结果请同时在 DSH 原生对话框中查看。');
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error));
      } finally {
        setBusy(false);
      }
    };

    return h('section', {
      style: { display: 'flex', flexDirection: 'column', gap: 12, padding: 14, height: '100%', minHeight: 420, color: 'var(--fg, inherit)' },
      children: [
        h('header', { style: { display: 'flex', flexDirection: 'column', gap: 5 }, children: [
          h('strong', { children: 'DSH 浏览器客户端' }),
          h('span', { style: { fontSize: 12, opacity: 0.72 }, children: '搜索与图片检索由 DSH 当前会话执行；不另接搜索 API。' }),
        ] }),
        h('form', { style: { display: 'flex', gap: 8 }, onSubmit: (event: { preventDefault(): void }) => { event.preventDefault(); void search(); }, children: [
          h('input', {
            value: query,
            onChange: (event: { target?: { value?: string } }) => setQuery(event.target?.value ?? ''),
            placeholder: '搜索网页、资料或图片……',
            'aria-label': '搜索 DSH',
            style: { flex: 1, minWidth: 0, border: '1px solid var(--border, #8886)', borderRadius: 9, padding: '10px 12px', background: 'var(--bg, transparent)', color: 'inherit' },
          }),
          h('button', { type: 'submit', disabled: busy || !query.trim(), children: busy ? '发送中…' : '交给 DSH 搜索', style: { border: 0, borderRadius: 9, padding: '9px 13px', cursor: 'pointer' } }),
        ] }),
        h('div', { role: 'status', 'aria-live': 'polite', style: { fontSize: 12, opacity: 0.8 }, children: status }),
        h('div', { style: { fontSize: 12, fontWeight: 600 }, children: '当前 DSH 会话动态' }),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 9, overflowY: 'auto', flex: 1, minHeight: 180 }, children:
          events.length ? events.map((item) => h('article', {
            key: item.id,
            style: { padding: 10, borderRadius: 9, background: 'var(--fill, rgba(128,128,128,.10))', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
            children: [
              h('div', { style: { fontSize: 11, opacity: 0.65, marginBottom: 5 }, children: item.role === 'assistant' ? 'DSH 助手' : '用户 / 浏览器任务' }),
              h('div', { style: { fontSize: 13 }, children: item.text }),
            ],
          })) : h('div', { style: { fontSize: 12, opacity: 0.6 }, children: '等待当前 DSH 会话产生新消息。请先在 DSH 中打开一个聊天会话。' }),
        }),
        h('footer', { style: { fontSize: 11, opacity: 0.65 }, children: '提示：本面板显示会话文字动态；图片和完整工具结果由 DSH 原生聊天界面呈现。' }),
      ],
    });
  };
}

/** Register a browser/search workspace in DSH's existing right sidebar. */
export function registerDshBrowserTab(host: BrowserHost, rt: BrowserRuntime): () => void {
  const tabs = host.get?.('sidebarRightTabs') as {
    register(definition: { id: string; kind: string; priority: 'extension'; title: () => string; guide: readonly { id: string; order: number; title: () => string; description: () => string }[] }): () => void;
  } | undefined;
  if (!tabs || typeof tabs.register !== 'function') return () => {};
  const Panel = makeBrowserPanel(rt);
  const disposeType = tabs.register({
    id: TAB_ID,
    kind: TAB_KIND,
    priority: 'extension',
    title: () => 'DSH 浏览器',
    guide: [{ id: TAB_KIND, order: 390, title: () => 'DSH 浏览器', description: () => '使用 DSH 原生搜索与图片检索工具，并同步查看会话动态。' }],
  });
  host.slots.inject('sidebar.right.pane.tab', function* () {
    yield host.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID, order: 90 }, () => rt.h(Panel, {}));
  });
  return disposeType;
}
