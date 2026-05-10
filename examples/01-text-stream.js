// Example 1: Text stream with the default research-agent classifier.
// This is the canonical use case — what most people will start with.
//
// Run: node examples/01-text-stream.js

import { createBucketer } from '../src/index.js';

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

// Default config: research-agent rules, 3-second dwell.
// We override defaultMinDwellMs to 1s so the demo finishes quickly.
const bucketer = createBucketer({ defaultMinDwellMs: 1000 });

// Push API: subscribe to transitions and update your UI when they fire.
bucketer.onTransition((t) => {
  const dwell = t.dwellMs > 0 ? ` (after ${t.dwellMs}ms)` : '';
  console.log(`→ ${t.to}${dwell}`);
});

console.log('--- streaming ---');
for (const message of stream) {
  bucketer.parse(message);
  await new Promise((r) => setTimeout(r, 600));
}
console.log(`--- done. final: ${bucketer.current()} ---`);
