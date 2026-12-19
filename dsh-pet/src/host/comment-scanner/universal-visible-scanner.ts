/**
 * Universal visible-comment collector.
 *
 * Runs only after an explicit user scan action on the current page. It reads
 * rendered comment-like elements, never fetches hidden endpoints or bypasses
 * login/CAPTCHA/access controls. Site-specific selectors can be supplied by
 * adapters; generic semantic selectors provide a best-effort fallback.
 */
export interface VisibleComment {
  id: string;
  platform: string;
  text: string;
  author?: string;
  url?: string;
  timestamp?: string;
}

export interface CommentSiteAdapter {
  id: string;
  matches(hostname: string): boolean;
  selectors: readonly string[];
}

export const BUILTIN_COMMENT_ADAPTERS: readonly CommentSiteAdapter[] = [
  {
    id: 'douyin',
    matches: (h) => h === 'douyin.com' || h.endsWith('.douyin.com'),
    selectors: ['[data-e2e*="comment"]', '[class*="CommentItem"]'],
  },
  {
    id: 'bilibili',
    matches: (h) => h === 'bilibili.com' || h.endsWith('.bilibili.com'),
    selectors: ['.reply-item', '.root-reply-container'],
  },
  {
    id: 'kuaishou',
    matches: (h) => h === 'kuaishou.com' || h.endsWith('.kuaishou.com'),
    selectors: ['[class*="comment-item"]', '[data-testid*="comment"]'],
  },
  {
    id: 'youtube',
    matches: (h) => h === 'youtube.com' || h.endsWith('.youtube.com'),
    selectors: ['ytd-comment-thread-renderer'],
  },
  {
    id: 'reddit',
    matches: (h) => h === 'reddit.com' || h.endsWith('.reddit.com'),
    selectors: ['shreddit-comment', '[data-testid="comment"]'],
  },
  {
    id: 'x',
    matches: (h) => h === 'x.com' || h === 'twitter.com' || h.endsWith('.x.com'),
    selectors: ['[data-testid="tweet"]'],
  },
  {
    id: 'generic',
    matches: () => true,
    selectors: [
      '[role="comment"]',
      '[itemprop="comment"]',
      '[data-comment-id]',
      '[data-testid*="comment" i]',
      '[class*="comment" i]',
    ],
  },
];

const MAX_PER_SCAN = 500;
const MAX_TEXT = 4000;

function textOf(el: Element): string {
  return (el.getAttribute('aria-label') ? '' : (el.textContent ?? '')).replace(/\\s+/g, ' ').trim().slice(0, MAX_TEXT);
}
function nearestLink(el: Element): string | undefined {
  const anchor = el.querySelector('a[href]') ?? el.closest('a[href]');
  if (!anchor) return undefined;
  try {
    const u = new URL(anchor.getAttribute('href')!, el.ownerDocument.location.href);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : undefined;
  } catch {
    return undefined;
  }
}
function attr(el: Element, names: string[]): string | undefined {
  for (const name of names) {
    const value = el.getAttribute(name)?.trim();
    if (value) return value.slice(0, 200);
  }
  return undefined;
}

/** Collect visible, rendered comment candidates from the current document. */
export function scanVisibleComments(doc: Document, now = Date.now()): VisibleComment[] {
  const host = doc.location.hostname.toLowerCase();
  const adapter = BUILTIN_COMMENT_ADAPTERS.find((a) => a.id !== 'generic' && a.matches(host));
  const selectors = [
    ...(adapter?.selectors ?? []),
    ...BUILTIN_COMMENT_ADAPTERS[BUILTIN_COMMENT_ADAPTERS.length - 1]!.selectors,
  ];
  const found = new Map<string, VisibleComment>();
  for (const selector of selectors) {
    let nodes: NodeListOf<Element>;
    try {
      nodes = doc.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const el of nodes) {
      if (found.size >= MAX_PER_SCAN) break;
      const style = doc.defaultView?.getComputedStyle(el);
      if (style?.display === 'none' || style?.visibility === 'hidden' || el.getAttribute('aria-hidden') === 'true')
        continue;
      const text = textOf(el);
      if (text.length < 2) continue;
      // Avoid treating an entire article or page container as one comment.
      if (el.querySelector('article, main, [role="main"]')) continue;
      const id = attr(el, ['data-comment-id', 'data-id', 'id']) ?? `visible-${simpleHash(text)}`;
      const authorEl = el.querySelector(
        '[itemprop="author"], [class*="author" i], [class*="user-name" i], [data-testid*="author" i]',
      );
      const timeEl = el.querySelector('time[datetime]');
      const item: VisibleComment = {
        id,
        platform: adapter?.id ?? host,
        text,
        author: authorEl ? textOf(authorEl).slice(0, 120) || undefined : undefined,
        url: nearestLink(el),
        timestamp: timeEl?.getAttribute('datetime') ?? undefined,
      };
      found.set(`${item.platform}:${item.id}`, item);
    }
    if (found.size >= MAX_PER_SCAN) break;
  }
  void now;
  return [...found.values()].slice(0, MAX_PER_SCAN);
}

function simpleHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
}

export function mergeCommentScans(...batches: readonly VisibleComment[][]): VisibleComment[] {
  const merged = new Map<string, VisibleComment>();
  for (const batch of batches)
    for (const item of batch) {
      const key = `${item.platform}:${item.id}`;
      if (!merged.has(key)) merged.set(key, item);
    }
  return [...merged.values()].slice(0, MAX_PER_SCAN);
}
