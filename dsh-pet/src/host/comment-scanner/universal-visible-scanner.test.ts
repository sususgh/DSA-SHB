import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BUILTIN_COMMENT_ADAPTERS, mergeCommentScans } from './universal-visible-scanner.ts';

describe('universal comment scanner registry', () => {
  test('recognizes known platform domains and falls back to generic pages', () => {
    assert.equal(BUILTIN_COMMENT_ADAPTERS.find((a) => a.id === 'douyin')!.matches('www.douyin.com'), true);
    assert.equal(BUILTIN_COMMENT_ADAPTERS.find((a) => a.id === 'bilibili')!.matches('www.bilibili.com'), true);
    assert.equal(BUILTIN_COMMENT_ADAPTERS.find((a) => a.id === 'generic')!.matches('comments.example.org'), true);
  });
  test('deduplicates repeated comments across multiple scan passes', () => {
    const first = [{ id: '1', platform: 'forum', text: 'first comment' }];
    const second = [
      { id: '1', platform: 'forum', text: 'first comment' },
      { id: '2', platform: 'forum', text: 'second comment' },
    ];
    assert.deepEqual(
      mergeCommentScans(first, second).map((x) => x.id),
      ['1', '2'],
    );
  });
});
