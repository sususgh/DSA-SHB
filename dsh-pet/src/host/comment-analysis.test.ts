import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  analyzeComment,
  analyzeCommentBatch,
  buildChatGPTCommentBrief,
  toAbuseIntelligenceRecord,
} from './comment-analysis.ts';

describe('comment analysis', () => {
  test('flags abusive text but leaves ordinary criticism for review', () => {
    const abusive = analyzeComment({ platform: 'demo', text: 'You are an idiot' });
    assert.ok(abusive.signals.includes('insult'));
    const criticism = analyzeComment({
      platform: 'demo',
      text: 'I disagree with this explanation because the source is outdated.',
    });
    assert.deepEqual(criticism.signals, ['unclear']);
    assert.equal(criticism.confidence, 'low');
  });

  test('detects explicit threats and does not infer a person identity', () => {
    const result = analyzeComment({ platform: 'demo', text: 'I will hurt you' });
    assert.ok(result.signals.includes('threat'));
    assert.equal(result.confidence, 'high');
    assert.equal(result.author, undefined);
  });

  test('validates batch bounds and preserves source links only for http(s)', () => {
    const result = analyzeCommentBatch([{ platform: 'video-site', text: '垃圾', url: 'javascript:alert(1)' }]);
    assert.equal(result.length, 1);
    assert.equal(result[0].url, undefined);
    assert.throws(() => analyzeCommentBatch([]), /invalid-comment-batch-size/);
    assert.throws(
      () => analyzeCommentBatch(Array(501).fill({ platform: 'x', text: 'y' })),
      /invalid-comment-batch-size/,
    );
  });

  test('exports reviewed samples in SuSu Abuse Intelligence ingest shape', () => {
    const [item] = analyzeCommentBatch([{ platform: 'douyin', text: 'You are an idiot', id: 'c-1' }]);
    assert.throws(() => toAbuseIntelligenceRecord(item, { reviewed: false }), /human-review/);
    const record = toAbuseIntelligenceRecord(item, { reviewed: true, context: 'reply thread' });
    assert.equal(record.comment_id, 'c-1');
    assert.equal(record.source_type, 'dsh_bigfish_reviewed');
    assert.ok(Array.isArray(record.candidate_labels));
    assert.equal(record.review_status, 'unreviewed');
  });

  test('creates a safe ChatGPT handoff brief with the original comment text', () => {
    const items = analyzeCommentBatch([
      { platform: 'video-site', text: 'You are an idiot', url: 'https://example.com/c/1' },
    ]);
    const brief = buildChatGPTCommentBrief(items);
    assert.match(brief, /不可信数据/);
    assert.match(brief, /You are an idiot/);
    assert.match(brief, /https:\/\/example.com\/c\/1/);
  });
});
