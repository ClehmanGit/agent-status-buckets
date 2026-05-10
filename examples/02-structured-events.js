// Example 2: Structured event stream from an agent that emits typed events.
// Demonstrates the schemaClassifier — no keyword guessing, no polysemy.
//
// Run: node examples/02-structured-events.js

import { createBucketer, schemaClassifier } from '../src/index.js';

// Imagine these come from your agent's SSE stream as JSON events.
const stream = [
  { type: 'lifecycle', phase: 'start' },              // ignored
  { type: 'tool_use', name: 'web_search' },
  { type: 'tool_use', name: 'web_search' },           // suppressed (same bucket)
  { type: 'tool_use', name: 'fetch_url' },
  { type: 'tool_use', name: 'read_pdf' },             // suppressed (same bucket)
  { type: 'reasoning' },
  { type: 'reasoning' },                               // suppressed
  { type: 'text_generation' },
  { type: 'text_generation' },                         // suppressed
  { type: 'lifecycle', phase: 'complete' },
];

const bucketer = createBucketer({
  classifier: schemaClassifier({
    // An extractor function lets you compose multiple fields into one key.
    field: (event) => {
      if (event.type === 'tool_use') {
        return event.name === 'web_search' ? 'search' : 'read';
      }
      return event.type;
    },
    mapping: {
      search: 'Researching sources',
      read: 'Reviewing documents',
      reasoning: 'Analyzing',
      text_generation: 'Composing',
      'lifecycle': null, // returns null from extractor, handled gracefully
    },
  }),
  buckets: [
    { name: 'Researching sources' },
    { name: 'Reviewing documents' },
    { name: 'Analyzing' },
    { name: 'Composing' },
  ],
  defaultMinDwellMs: 500,
});

bucketer.onTransition((t) => {
  console.log(`→ ${t.to}  (from ${t.from ?? 'start'})`);
});

console.log('--- structured stream ---');
for (const event of stream) {
  bucketer.parse(event);
  await new Promise((r) => setTimeout(r, 300));
}
console.log(`--- done. final: ${bucketer.current()} ---`);
