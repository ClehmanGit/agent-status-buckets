import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import {
  createBucketer,
  keywordClassifier,
  schemaClassifier,
} from '../src/index.js';

describe('createBucketer — convenience entry', () => {
  test('default config works for research agents out of the box', () => {
    const b = createBucketer({ defaultMinDwellMs: 0 });
    const t = b.parse('searching for documents');
    assert.equal(t.to, 'Researching sources');
  });

  test('parse returns Transition objects, not strings', () => {
    const b = createBucketer({ defaultMinDwellMs: 0 });
    const t = b.parse('searching');
    assert.equal(typeof t, 'object');
    assert.equal(t.to, 'Researching sources');
    assert.equal(t.from, null);
    assert.equal(typeof t.at, 'number');
    assert.equal(typeof t.dwellMs, 'number');
    assert.equal(t.triggeredBy, 'searching');
  });

  test('returns null when nothing changes', () => {
    const b = createBucketer({ defaultMinDwellMs: 10000 });
    b.parse('searching');
    assert.equal(b.parse('searching for more'), null); // same bucket
    assert.equal(b.parse('analyzing'), null); // dwell blocks
  });

  test('onTransition fires for each transition', async () => {
    const b = createBucketer({ defaultMinDwellMs: 0 });
    const seen = [];
    b.onTransition((t) => seen.push(t.to));
    b.parse('searching');
    await new Promise((r) => setTimeout(r, 1));
    b.parse('analyzing');
    assert.deepEqual(seen, ['Researching sources', 'Analyzing']);
  });

  test('custom classifier integrates cleanly', () => {
    const b = createBucketer({
      classifier: keywordClassifier({
        rules: [
          { bucket: 'Building', keywords: ['compil', 'build'] },
          { bucket: 'Testing', keywords: ['test', 'verif'] },
        ],
      }),
      defaultMinDwellMs: 0,
    });
    assert.equal(b.parse('compiling sources').to, 'Building');
  });

  test('schema classifier handles structured events', () => {
    const b = createBucketer({
      classifier: schemaClassifier({
        field: 'type',
        mapping: {
          tool_call: 'Researching sources',
          reasoning: 'Analyzing',
          generation: 'Composing',
        },
      }),
      defaultMinDwellMs: 0,
    });

    const t1 = b.parse({ type: 'tool_call', name: 'web_search' });
    assert.equal(t1.to, 'Researching sources');

    const t2 = b.parse({ type: 'reasoning' });
    assert.equal(t2.to, 'Analyzing');
  });

  test('custom buckets enforce timing rules', () => {
    const b = createBucketer({
      classifier: keywordClassifier({
        rules: [
          { bucket: 'Working', keywords: ['work'] },
          { bucket: 'Done', keywords: ['done', 'finish'] },
        ],
      }),
      buckets: [
        { name: 'Working', minDwellMs: 5000 },
        { name: 'Done', terminal: true },
      ],
    });
    b.parse('working hard');
    // Done is terminal; should fire even though Working hasn't dwelled
    const t = b.parse('finished');
    assert.ok(t);
    assert.equal(t.to, 'Done');
  });

  test('reset works through the convenience API', () => {
    const b = createBucketer({ defaultMinDwellMs: 10000 });
    b.parse('searching');
    b.reset();
    // Should be able to enter the same bucket immediately
    const t = b.parse('searching again');
    assert.ok(t);
    assert.equal(t.to, 'Researching sources');
  });

  test('tracing works through the convenience API', () => {
    const b = createBucketer({ defaultMinDwellMs: 0 });
    b.enableTrace();
    b.parse('searching');
    b.parse('reading the doc');
    b.parse('xyzzy nothing matches'); // classifier returns null
    const trace = b.trace();
    assert.equal(trace.length, 3);
    assert.equal(trace[0].outcome, 'transition');
    assert.equal(trace[1].outcome, 'transition');
    // When the classifier returns null (no rule matched, or skip pattern hit),
    // the state machine logs it as 'skipped'.
    assert.equal(trace[2].outcome, 'skipped');
  });

  test('parse handles non-string events for keyword classifier gracefully', () => {
    const b = createBucketer({ defaultMinDwellMs: 0 });
    // Keyword classifier expects strings; non-strings should be ignored.
    assert.equal(b.parse(null), null);
    assert.equal(b.parse({}), null);
    assert.equal(b.parse(42), null);
  });
});

describe('Real-world scenario — research agent stream', () => {
  test('17-message research stream produces 6 stable transitions', () => {
    const b = createBucketer({ defaultMinDwellMs: 0 });
    const transitions = [];
    b.onTransition((t) => transitions.push(t.to));

    const stream = [
      'Tools enabled: web_search, fetch_url, read_pdf',
      'Starting work on the request',
      'Searching for "TSMC supply chain dependencies"',
      'Searching for "semiconductor foundry market share 2025"',
      'Calling web_search...',
      'Reading first result page',
      'Reviewing section on advanced node production',
      'Reading the next document',
      'Analyzing the customer concentration data',
      'Comparing TSMC and Samsung capacity',
      'Evaluating geopolitical risk factors',
      'Synthesizing the supplier dependency analysis',
      'Connecting results across sources',
      'Composing the final report',
      'Drafting the executive summary',
      'Formatting tables',
      'Uploading to the library',
    ];

    for (const msg of stream) b.parse(msg);

    assert.deepEqual(transitions, [
      'Researching sources',
      'Reviewing documents',
      'Analyzing',
      'Synthesizing',
      'Composing',
      'Finalizing',
    ]);
  });
});
