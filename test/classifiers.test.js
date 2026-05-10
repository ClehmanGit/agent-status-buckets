import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import {
  keywordClassifier,
  RESEARCH_AGENT_RULES,
  COMMON_SKIP_PATTERNS,
} from '../src/classifiers/keyword.js';
import { schemaClassifier } from '../src/classifiers/schema.js';

describe('keywordClassifier', () => {
  test('matches first rule by substring', () => {
    const c = keywordClassifier({
      rules: [
        { bucket: 'A', keywords: ['alpha'] },
        { bucket: 'B', keywords: ['beta'] },
      ],
    });
    assert.equal(c('this contains alpha'), 'A');
    assert.equal(c('this contains beta'), 'B');
  });

  test('rule order is priority — first match wins', () => {
    const c = keywordClassifier({
      rules: [
        { bucket: 'First', keywords: ['shared'] },
        { bucket: 'Second', keywords: ['shared'] },
      ],
    });
    assert.equal(c('shared keyword'), 'First');
  });

  test('case-insensitive by default', () => {
    const c = keywordClassifier({ rules: [{ bucket: 'A', keywords: ['hello'] }] });
    assert.equal(c('HELLO world'), 'A');
    assert.equal(c('Say Hello'), 'A');
  });

  test('returns null when no rule matches', () => {
    const c = keywordClassifier({ rules: [{ bucket: 'A', keywords: ['xyz'] }] });
    assert.equal(c('nothing here'), null);
  });

  test('skip patterns suppress before classification', () => {
    const c = keywordClassifier({
      rules: [{ bucket: 'A', keywords: ['hello'] }],
      skipPatterns: [/internal/i],
    });
    // Would have matched 'hello', but 'internal' triggers skip.
    assert.equal(c('internal: hello world'), null);
  });

  test('handles empty and non-string input', () => {
    const c = keywordClassifier({ rules: [{ bucket: 'A', keywords: ['hello'] }] });
    assert.equal(c(''), null);
    assert.equal(c(null), null);
    assert.equal(c(undefined), null);
    assert.equal(c(42), null);
    assert.equal(c({}), null);
  });

  test('throws on invalid configuration', () => {
    assert.throws(() => keywordClassifier({ rules: [] }), /non-empty/);
    assert.throws(() => keywordClassifier({ rules: [{ bucket: 'A' }] }), /keywords/);
    assert.throws(
      () => keywordClassifier({ rules: [{ keywords: ['x'] }] }),
      /bucket/
    );
  });

  test('substring matching uses stems correctly', () => {
    const c = keywordClassifier({
      rules: [{ bucket: 'A', keywords: ['analyz'] }],
    });
    // The whole point of stem matching: handles conjugations of the same root.
    // Note: 'analyz' catches analyze/analyzing/analyzed but NOT 'analysis'
    // (diverges at z vs s). For broader coverage use 'analy'.
    assert.equal(c('analyze the data'), 'A');
    assert.equal(c('analyzing the data'), 'A');
    assert.equal(c('analyzed yesterday'), 'A');
    assert.equal(c('reanalyze that'), 'A');
  });

  test('wordBoundary mode rejects partial matches', () => {
    const c = keywordClassifier({
      rules: [{ bucket: 'A', keywords: ['cat'] }],
      wordBoundary: true,
    });
    assert.equal(c('the cat sat'), 'A');
    assert.equal(c('catalog'), null); // partial match rejected
    assert.equal(c('concatenate'), null);
  });

  test('wordBoundary mode escapes regex metacharacters in keywords', () => {
    const c = keywordClassifier({
      rules: [{ bucket: 'A', keywords: ['c++', 'a.b'] }],
      wordBoundary: true,
    });
    // Keywords like c++ should be matched literally, not as regex
    assert.equal(c('learning c++'), 'A');
    assert.equal(c('a.b notation'), 'A');
  });

  test('default research rules cover the canonical phases', () => {
    const c = keywordClassifier({
      rules: RESEARCH_AGENT_RULES,
      skipPatterns: COMMON_SKIP_PATTERNS,
    });
    assert.equal(c('searching the web'), 'Researching sources');
    assert.equal(c('reading the document'), 'Reviewing documents');
    assert.equal(c('analyzing the data'), 'Analyzing');
    assert.equal(c('synthesizing the report'), 'Synthesizing');
    assert.equal(c('drafting the summary'), 'Composing');
    assert.equal(c('uploading to library'), 'Finalizing');
  });

  test('common skip patterns suppress framework chatter', () => {
    const c = keywordClassifier({
      rules: RESEARCH_AGENT_RULES,
      skipPatterns: COMMON_SKIP_PATTERNS,
    });
    assert.equal(c('Tools enabled: web_search'), null);
    assert.equal(c('Calling tool fetch_url'), null);
    assert.equal(c('Agent thinking...'), null);
  });
});

describe('schemaClassifier', () => {
  test('maps a field value to a bucket', () => {
    const c = schemaClassifier({
      field: 'type',
      mapping: { search: 'A', read: 'B' },
    });
    assert.equal(c({ type: 'search' }), 'A');
    assert.equal(c({ type: 'read' }), 'B');
  });

  test('returns null for unmapped values', () => {
    const c = schemaClassifier({
      field: 'type',
      mapping: { search: 'A' },
    });
    assert.equal(c({ type: 'unknown' }), null);
  });

  test('returns null for missing field', () => {
    const c = schemaClassifier({
      field: 'type',
      mapping: { search: 'A' },
    });
    assert.equal(c({ other: 'thing' }), null);
  });

  test('returns null for null / undefined / non-object input', () => {
    const c = schemaClassifier({
      field: 'type',
      mapping: { search: 'A' },
    });
    assert.equal(c(null), null);
    assert.equal(c(undefined), null);
    assert.equal(c('string'), null);
    assert.equal(c(42), null);
  });

  test('extractor function composes multiple fields', () => {
    const c = schemaClassifier({
      field: (e) => `${e.type}:${e.tool}`,
      mapping: {
        'tool_use:web_search': 'Researching sources',
        'tool_use:fetch_url': 'Reviewing documents',
      },
    });
    assert.equal(c({ type: 'tool_use', tool: 'web_search' }), 'Researching sources');
    assert.equal(c({ type: 'tool_use', tool: 'fetch_url' }), 'Reviewing documents');
    assert.equal(c({ type: 'tool_use', tool: 'unknown' }), null);
  });

  test('throws on invalid configuration', () => {
    assert.throws(() => schemaClassifier({ mapping: {} }), /field/);
    assert.throws(() => schemaClassifier({ field: 'type' }), /mapping/);
  });
});
