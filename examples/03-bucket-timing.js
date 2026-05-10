// Example 3: Per-bucket timing rules.
// Shows minDwellMs per bucket and terminal buckets that fire instantly.
//
// Run: node examples/03-bucket-timing.js

import { createBucketer, keywordClassifier } from '../src/index.js';

const stream = [
  'planning the approach',
  'planning sub-steps',
  'building the index',          // wants to transition fast
  'building the search',
  'compiling the result',
  'verifying outputs',           // want this transition to fire
  'done with everything',        // terminal — must always show
];

const bucketer = createBucketer({
  classifier: keywordClassifier({
    rules: [
      { bucket: 'Planning', keywords: ['plan'] },
      { bucket: 'Building', keywords: ['build', 'compil'] },
      { bucket: 'Verifying', keywords: ['verif', 'check'] },
      { bucket: 'Done', keywords: ['done', 'finish'] },
    ],
  }),
  buckets: [
    // Planning is brief — let users see "Building" quickly
    { name: 'Planning', minDwellMs: 100 },
    // Building is the long phase — don't flicker
    { name: 'Building', minDwellMs: 2000 },
    // Verifying is short — let it through
    { name: 'Verifying', minDwellMs: 100 },
    // Done MUST be visible. Even if Building just started, show Done.
    { name: 'Done', terminal: true },
  ],
});

bucketer.onTransition((t) => console.log(`→ ${t.to}`));

console.log('--- per-bucket timing ---');
for (const message of stream) {
  bucketer.parse(message);
  await new Promise((r) => setTimeout(r, 400));
}
console.log(`--- final: ${bucketer.current()} ---`);
