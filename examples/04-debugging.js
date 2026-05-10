// Example 4: Debugging with trace mode.
// When transitions don't fire as expected, enable tracing to see why.
//
// Run: node examples/04-debugging.js

import { createBucketer } from '../src/index.js';

const bucketer = createBucketer({ defaultMinDwellMs: 1000 });

// Turn on the ring buffer. Every event the bucketer sees is recorded
// with its outcome and reason.
bucketer.enableTrace();

const stream = [
  'Tools enabled: web_search',         // skipped by default skip pattern
  'searching for sources',             // → Researching sources
  'finding more sources',              // suppressed-same
  'analyzing data',                    // suppressed-dwell (too soon)
  'this message contains nothing',     // skipped (no rule matched)
];

for (const m of stream) bucketer.parse(m);

console.log('--- trace ---');
for (const entry of bucketer.trace()) {
  const event = entry.event.length > 35 ? entry.event.slice(0, 35) + '…' : entry.event;
  console.log(`[${entry.outcome.padEnd(17)}] ${event.padEnd(36)} ${entry.reason ?? ''}`);
}
