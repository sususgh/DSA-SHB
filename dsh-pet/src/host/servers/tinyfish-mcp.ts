/**
 * SuSu TinyFish Zero connector — minimal MCP Streamable HTTP client.
 *
 * The server is self-hosted (SearXNG + Crawl4AI + Playwright + local Ollama).
 * This connector never silently falls back to a paid hosted search API.
 */
export interface TinyFishConfig {
  endpoint: string;
  bearerToken?: string;
  timeoutMs?: number;
}
export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}
export interface McpResult {
  content?: Array<{ type: string; text?: string; [key: string]: unknown }>;
  structuredContent?: unknown;
  isError?: boolean;
  [key: string]: unknown;
}
interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export class TinyFishMcpClient {
  declare private requestId: number;
  declare private sessionId: string | undefined;
  declare private initialized: boolean;
  declare private readonly config: TinyFishConfig;

  constructor(config: TinyFishConfig) {
    this.config = config;
    this.requestId = 0;
    this.sessionId = undefined;
    this.initialized = false;
    const url = new URL(config.endpoint);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('tinyfish-invalid-endpoint-protocol');
    if (
      !Number.isInteger(config.timeoutMs ?? 15000) ||
      (config.timeoutMs ?? 15000) < 1000 ||
      (config.timeoutMs ?? 15000) > 120000
    )
      throw new Error('tinyfish-invalid-timeout');
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    const result = await this.rpc('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'dsh-bigfish', version: '0.1.0' },
    });
    if (!isRecord(result) || typeof result.protocolVersion !== 'string')
      throw new Error('tinyfish-invalid-initialize-response');
    await this.rpc('notifications/initialized', undefined, true);
    this.initialized = true;
  }

  async listTools(): Promise<McpTool[]> {
    await this.initialize();
    const result = await this.rpc('tools/list', {});
    if (!isRecord(result) || !Array.isArray(result.tools)) throw new Error('tinyfish-invalid-tools-list');
    const tools: McpTool[] = [];
    for (const tool of result.tools) {
      if (!isRecord(tool) || typeof tool.name !== 'string') continue;
      const item: McpTool = { name: tool.name };
      if (typeof tool.description === 'string') item.description = tool.description;
      if (isRecord(tool.inputSchema)) item.inputSchema = tool.inputSchema;
      tools.push(item);
    }
    return tools;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpResult> {
    if (!name.trim()) throw new Error('tinyfish-tool-name-required');
    await this.initialize();
    const result = await this.rpc('tools/call', { name, arguments: args });
    if (!isRecord(result)) throw new Error('tinyfish-invalid-tool-result');
    return result as McpResult;
  }

  private async rpc(method: string, params?: unknown, notification = false): Promise<unknown> {
    const id = ++this.requestId;
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    };
    if (this.config.bearerToken) headers.authorization = `Bearer ${this.config.bearerToken}`;
    if (this.sessionId) headers['mcp-session-id'] = this.sessionId;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 15000);
    try {
      const response = await fetch(this.config.endpoint, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          jsonrpc: '2.0',
          ...(notification ? {} : { id }),
          method,
          ...(params === undefined ? {} : { params }),
        }),
      });
      if (response.status === 202 && notification) return undefined;
      if (!response.ok) throw new Error(`tinyfish-http-${response.status}`);
      const session = response.headers.get('mcp-session-id');
      if (session) this.sessionId = session;
      if (notification || response.status === 204) return undefined;
      const type = response.headers.get('content-type') ?? '';
      let payload: JsonRpcResponse;
      if (type.includes('text/event-stream')) {
        const raw = await response.text();
        const dataLines = raw
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .filter(Boolean);
        const data = dataLines.length ? dataLines[dataLines.length - 1] : undefined;
        if (!data) throw new Error('tinyfish-empty-sse-response');
        payload = JSON.parse(data) as JsonRpcResponse;
      } else {
        payload = (await response.json()) as JsonRpcResponse;
      }
      if (payload.error) throw new Error(`tinyfish-mcp-${payload.error.code}: ${payload.error.message}`);
      if (payload.id !== id) throw new Error('tinyfish-jsonrpc-id-mismatch');
      return payload.result;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('tinyfish-request-timeout', { cause: error });
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
