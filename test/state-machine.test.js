import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { BucketStateMachine } from '../src/state-machine.js';

// Controllable clock for deterministic tests
function makeClock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    advance: (ms) => {
      t += ms;
    },
  };
}

describe('BucketStateMachine — basic feed/transition', () => {
  test('first non-null candidate produces a transition', () => {
    const sm = new BucketStateMachine();
    const result = sm.feed('Researching', 'event-1');
    assert.equal(result.from, null);
    assert.equal(result.to, 'Researching');
    assert.equal(result.dwellMs, 0);
    assert.equal(result.triggeredBy, 'event-1');
  });

  test('null candidate returns null', () => {
    const sm = new BucketStateMachine();
    assert.equal(sm.feed(null, 'event'), null);
    assert.equal(sm.feed(undefined, 'event'), null);
  });

  test('same candidate as current is suppressed', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({ now: clock.now, defaultMinDwellMs: 0 });
    sm.feed('A', 'first');
    clock.advance(100);
    assert.equal(sm.feed('A', 'second'), null);
  });

  test('current() reflects state without mutation', () => {
    const sm = new BucketStateMachine();
    assert.equal(sm.current(), null);
    sm.feed('A', 'event');
    assert.equal(sm.current(), 'A');
    assert.equal(sm.current(), 'A'); // idempotent
  });
});

describe('BucketStateMachine — dwell timing', () => {
  test('default dwell time blocks rapid transitions', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({ now: clock.now, defaultMinDwellMs: 1000 });
    sm.feed('A', 'first');
    clock.advance(500);
    assert.equal(sm.feed('B', 'second'), null);
  });

  test('transition allowed after dwell time elapses', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({ now: clock.now, defaultMinDwellMs: 1000 });
    sm.feed('A', 'first');
    clock.advance(1500);
    const t = sm.feed('B', 'second');
    assert.equal(t.from, 'A');
    assert.equal(t.to, 'B');
    assert.equal(t.dwellMs, 1500);
  });

  test('per-bucket minDwellMs overrides default', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({
      now: clock.now,
      defaultMinDwellMs: 5000,
      buckets: [{ name: 'A', minDwellMs: 100 }, { name: 'B' }],
    });
    sm.feed('A', 'first');
    clock.advance(200); // less than default, more than A's override
    const t = sm.feed('B', 'second');
    assert.ok(t, 'should transition because A has short dwell');
  });

  test('dwell of zero allows immediate transitions', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({
      now: clock.now,
      buckets: [{ name: 'A', minDwellMs: 0 }, { name: 'B' }],
    });
    sm.feed('A', 'first');
    const t = sm.feed('B', 'second');
    assert.ok(t);
  });
});

describe('BucketStateMachine — terminal buckets', () => {
  test('terminal bucket fires even during dwell', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({
      now: clock.now,
      defaultMinDwellMs: 10000,
      buckets: [{ name: 'A' }, { name: 'Done', terminal: true }],
    });
    sm.feed('A', 'first');
    clock.advance(50); // way less than dwell
    const t = sm.feed('Done', 'second');
    assert.ok(t, 'terminal bucket should bypass dwell');
    assert.equal(t.to, 'Done');
  });

  test('non-terminal bucket still respects dwell', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({
      now: clock.now,
      defaultMinDwellMs: 10000,
      buckets: [{ name: 'A' }, { name: 'B' }],
    });
    sm.feed('A', 'first');
    clock.advance(50);
    assert.equal(sm.feed('B', 'second'), null);
  });
});

describe('BucketStateMachine — declared buckets', () => {
  test('candidates outside declared buckets are rejected', () => {
    const sm = new BucketStateMachine({ buckets: [{ name: 'A' }, { name: 'B' }] });
    assert.equal(sm.feed('Unknown', 'event'), null);
  });

  test('with no buckets declared, any candidate is accepted', () => {
    const sm = new BucketStateMachine({ defaultMinDwellMs: 0 });
    assert.ok(sm.feed('Anything', 'event'));
  });
});

describe('BucketStateMachine — subscriptions', () => {
  test('onTransition fires for each transition', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({ now: clock.now, defaultMinDwellMs: 0 });
    const seen = [];
    sm.onTransition((t) => seen.push(t.to));
    sm.feed('A', 'e1');
    sm.feed('B', 'e2');
    sm.feed('C', 'e3');
    assert.deepEqual(seen, ['A', 'B', 'C']);
  });

  test('unsubscribe stops further notifications', () => {
    const sm = new BucketStateMachine({ defaultMinDwellMs: 0 });
    const seen = [];
    const unsub = sm.onTransition((t) => seen.push(t.to));
    sm.feed('A', 'e1');
    unsub();
    sm.feed('B', 'e2');
    assert.deepEqual(seen, ['A']);
  });

  test('subscriber error does not break the machine', () => {
    const sm = new BucketStateMachine({ defaultMinDwellMs: 0 });
    sm.onTransition(() => {
      throw new Error('boom');
    });
    const seen = [];
    sm.onTransition((t) => seen.push(t.to));
    // Silence expected console.error from the throwing subscriber.
    const orig = console.error;
    console.error = () => {};
    try {
      sm.feed('A', 'e1');
    } finally {
      console.error = orig;
    }
    assert.deepEqual(seen, ['A']); // second subscriber still got it
  });

  test('multiple subscribers all receive transitions', () => {
    const sm = new BucketStateMachine({ defaultMinDwellMs: 0 });
    const a = [];
    const b = [];
    sm.onTransition((t) => a.push(t.to));
    sm.onTransition((t) => b.push(t.to));
    sm.feed('X', 'e1');
    assert.deepEqual(a, ['X']);
    assert.deepEqual(b, ['X']);
  });
});

describe('BucketStateMachine — reset', () => {
  test('reset clears current bucket and dwell timer', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({ now: clock.now, defaultMinDwellMs: 10000 });
    sm.feed('A', 'first');
    sm.reset();
    assert.equal(sm.current(), null);
    // Should be able to enter A again immediately
    const t = sm.feed('A', 'second');
    assert.ok(t);
    assert.equal(t.from, null);
  });

  test('reset preserves subscribers', () => {
    const sm = new BucketStateMachine({ defaultMinDwellMs: 0 });
    const seen = [];
    sm.onTransition((t) => seen.push(t.to));
    sm.feed('A', 'e1');
    sm.reset();
    sm.feed('A', 'e2');
    assert.deepEqual(seen, ['A', 'A']);
  });
});

describe('BucketStateMachine — tracing', () => {
  test('tracing off by default; trace() returns empty array', () => {
    const sm = new BucketStateMachine();
    sm.feed('A', 'e1');
    assert.deepEqual(sm.trace(), []);
  });

  test('enableTrace records every event with outcome', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({ now: clock.now, defaultMinDwellMs: 1000 });
    sm.enableTrace();
    sm.feed('A', 'first');
    sm.feed('A', 'duplicate');
    sm.feed('B', 'too-soon');
    sm.feed(null, 'skipped');
    const trace = sm.trace();
    assert.equal(trace.length, 4);
    assert.equal(trace[0].outcome, 'transition');
    assert.equal(trace[1].outcome, 'suppressed-same');
    assert.equal(trace[2].outcome, 'suppressed-dwell');
    assert.equal(trace[3].outcome, 'skipped');
  });

  test('trace ring buffer drops oldest entries', () => {
    const sm = new BucketStateMachine({ defaultMinDwellMs: 0 });
    sm.enableTrace(3);
    for (let i = 0; i < 5; i++) sm.feed('A', `event-${i}`);
    const trace = sm.trace();
    assert.equal(trace.length, 3);
    // First two should have been dropped
    assert.equal(trace[0].event, 'event-2');
  });

  test('disableTrace clears the buffer', () => {
    const sm = new BucketStateMachine({ defaultMinDwellMs: 0 });
    sm.enableTrace();
    sm.feed('A', 'e1');
    sm.disableTrace();
    assert.deepEqual(sm.trace(), []);
  });
});

describe('BucketStateMachine — edge cases', () => {
  test('handles many rapid transitions without state corruption', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({ now: clock.now, defaultMinDwellMs: 0 });
    const seen = [];
    sm.onTransition((t) => seen.push(t.to));
    const sequence = ['A', 'B', 'A', 'C', 'B', 'A', 'D'];
    for (const s of sequence) {
      sm.feed(s, `e-${s}`);
      clock.advance(1);
    }
    assert.deepEqual(seen, sequence);
  });

  test('dwellMs is computed against the previous transition, not the previous event', () => {
    const clock = makeClock();
    const sm = new BucketStateMachine({ now: clock.now, defaultMinDwellMs: 0 });
    sm.feed('A', 'enter-A');
    clock.advance(100);
    sm.feed('A', 'still-A'); // suppressed, doesn't reset timer
    clock.advance(200);
    const t = sm.feed('B', 'enter-B');
    assert.equal(t.dwellMs, 300); // 100 + 200, not just 200
  });
});
