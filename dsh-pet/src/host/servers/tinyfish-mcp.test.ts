import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TinyFishMcpClient } from './tinyfish-mcp.ts';

describe('TinyFish MCP client configuration', () => {
  test('rejects unsupported endpoint protocols', () => {
    assert.throws(() => new TinyFishMcpClient({ endpoint: 'file:///tmp/mcp' }), /invalid-endpoint-protocol/);
  });
  test('rejects unreasonable timeouts', () => {
    assert.throws(
      () => new TinyFishMcpClient({ endpoint: 'http://127.0.0.1:8766/mcp', timeoutMs: 10 }),
      /invalid-timeout/,
    );
  });
  test('accepts a self-hosted HTTP endpoint', () => {
    assert.doesNotThrow(() => new TinyFishMcpClient({ endpoint: 'http://127.0.0.1:8766/mcp' }));
  });
});
