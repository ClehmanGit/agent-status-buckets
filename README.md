# agent-status-buckets

> Project a noisy agent event stream onto a small, stable, human-meaningful state space.

When you stream output from an AI agent, you get a firehose: tool calls, reasoning chunks, framework chatter, repeated phrases, rapid context switches. Showing it raw to users is bad UX. Hiding it behind "Working..." is worse. Faking a progress bar is the worst.

This library does the fourth thing: maps the firehose onto a handful of named phases the user actually cares about — *Researching sources*, *Analyzing*, *Composing*, *Finalizing* — with timing rules that prevent flicker, terminal states that always fire, and a debug mode for when classification surprises you.

It's three pieces — a pluggable classifier, an opinionated state machine, and a rich transition event — composed cleanly so you can swap any piece without rewriting the others.

```js
import { createBucketer } from 'agent-status-buckets';

const bucketer = createBucketer();
bucketer.onTransition(t => updateUI(t.to));

for await (const event of agentStream) {
  bucketer.parse(event);
}
```

## Install

```sh
npm install agent-status-buckets
```

Zero dependencies. ESM only. Node 18+. Works in any modern bundler.

## Why this exists

When an agent is doing real work — tool calls, document reads, multi-step reasoning — the stream looks like this:

```
Tools enabled: web_search, fetch_url
Starting work
Searching for "TSMC supply chain"
Searching for "foundry market share 2025"
Calling web_search
Reading first result
Reading section on advanced nodes
Reading the next document
Analyzing customer concentration
Comparing TSMC and Samsung capacity
Evaluating geopolitical risk
Synthesizing the analysis
Drafting the executive summary
Formatting tables
Uploading to library
```

Every product I've seen does one of three bad things with this:

1. **Show none of it.** A spinner that says "Working…" for two minutes. The user has no signal about whether anything is happening.
2. **Show all of it.** Raw messages flickering past faster than anyone can read. Framework chatter (`Tools enabled`, `Calling web_search`) leaks into the UI. Cognitive load is brutal.
3. **Fake a progress bar.** Lying to users about how far along the agent is. Fine until they notice.

The fourth path is to **classify the stream**. Group dozens of low-level events into a handful of phases. Make transitions stable enough that users can read them. Surface only what matters.

That's this library. Here's the same stream, projected:

```
→ Researching sources
→ Reviewing documents
→ Analyzing
→ Synthesizing
→ Composing
→ Finalizing
```

Six transitions instead of fifteen messages. Every one of them tells the user something true.

## Quick start

The defaults are tuned for research-style agents (the kind that search, read, analyze, synthesize, compose). Drop them in and they work:

```js
import { createBucketer } from 'agent-status-buckets';

const bucketer = createBucketer();

// Push API: subscribe once, get notified when the user-visible state changes.
bucketer.onTransition((t) => {
  console.log(`→ ${t.to}`); // "Researching sources", "Analyzing", etc.
});

// Feed the bucketer every event from your stream.
for await (const event of agentStream) {
  bucketer.parse(event);
}
```

That's the whole interface for the common case. Everything below is for when you outgrow the defaults.

## Concepts

The library has three pieces. Understanding them tells you how to extend it.

### The classifier

A function that takes one raw event and returns either a bucket name or `null` (meaning "ignore this event"). Two are built-in:

- **`keywordClassifier`** — substring matching against keyword stems. Good for prose streams. The original MarketLens approach.
- **`schemaClassifier`** — field lookup against a structured event. Good for typed streams. Faster, more reliable, no polysemy.

You can write your own. The contract is `(event) => string | null`. If your agent emits a different format, build a 10-line classifier for it.

### The state machine

Takes classifier output and applies the rules that turn candidates into transitions:

- **Same as current?** Suppress.
- **Within dwell window?** Suppress (unless target is terminal).
- **Unknown bucket?** Reject.
- **Otherwise:** Fire a transition.

This is the part with opinions. It's also the part that's pure logic — no classification coupling, fully testable with a fake clock.

### The transition

The event that comes out the other side. Not a string. An object:

```ts
{
  from: string | null;       // previous bucket, or null for the first
  to: string;                // new bucket
  at: number;                // timestamp (ms since epoch)
  triggeredBy: string;       // the raw event that caused it
  dwellMs: number;           // how long the previous bucket was active
}
```

That's enough to render a status, log a metric, build a timeline, animate a transition, or feed analytics. Strings throw away too much information; objects scale.

## Examples

Four runnable examples in `examples/`:

| File | What it shows |
|------|---|
| `01-text-stream.js` | Default config + the canonical research-agent stream |
| `02-structured-events.js` | `schemaClassifier` for typed events (no keyword guessing) |
| `03-bucket-timing.js` | Per-bucket `minDwellMs` and `terminal: true` |
| `04-debugging.js` | `enableTrace()` — see why every event was handled the way it was |

Run any of them with `node examples/01-text-stream.js`.

## API

### `createBucketer(options?)`

Convenience entry. Wraps a classifier and a state machine.

```ts
createBucketer({
  classifier?: (event) => string | null;  // defaults to research-agent keyword classifier
  buckets?: BucketConfig[];               // bucket-level timing rules
  defaultMinDwellMs?: number;             // default 3000
}): Bucketer
```

Returns:

```ts
{
  parse(event): Transition | null;
  onTransition(handler): () => void;       // returns unsubscribe
  current(): string | null;
  reset(): void;
  enableTrace(maxEntries?: number): void;
  disableTrace(): void;
  trace(): TraceEntry[];
}
```

### `BucketStateMachine`

The state machine on its own, if you want to drive it with your own classification logic.

```ts
new BucketStateMachine({
  buckets?: BucketConfig[];
  defaultMinDwellMs?: number;
  now?: () => number;        // override for testing
})

// Feed candidates manually:
machine.feed(candidate: string | null, rawEvent: string): Transition | null
```

### `keywordClassifier(options)`

Build a substring-matching classifier.

```ts
keywordClassifier({
  rules: [
    { bucket: 'Researching sources', keywords: ['search', 'finding', 'fetch'] },
    { bucket: 'Analyzing',           keywords: ['analyz', 'evaluat'] },
  ],
  skipPatterns?: RegExp[];
  wordBoundary?: boolean;  // default false (substring); set true for whole-word
})
```

Rules are checked in order. First match wins. Skip patterns run first and reject the event entirely.

Two presets are exported for the default research-agent case:
- `RESEARCH_AGENT_RULES` — the bucket rules for search → review → analyze → synthesize → compose → finalize
- `COMMON_SKIP_PATTERNS` — framework chatter that leaks from agent runtimes

### `schemaClassifier(options)`

Build a field-lookup classifier for structured events.

```ts
schemaClassifier({
  field: 'type' | (event => string | undefined),
  mapping: { 'tool_use': 'Researching sources', 'reasoning': 'Analyzing' }
})
```

Use the function form when you need to compose a key from multiple fields:

```js
schemaClassifier({
  field: (e) => `${e.type}:${e.tool}`,
  mapping: {
    'tool_use:web_search': 'Researching sources',
    'tool_use:fetch_url':  'Reviewing documents',
  },
})
```

### `BucketConfig`

```ts
{
  name: string;
  minDwellMs?: number;   // override the default for this bucket
  terminal?: boolean;    // if true, fires immediately even during another bucket's dwell
}
```

### `Transition`

```ts
{
  from: string | null;
  to: string;
  at: number;
  triggeredBy: string;
  dwellMs: number;
}
```

### `TraceEntry` (debug mode)

```ts
{
  event: string;
  outcome: 'transition' | 'suppressed-same' | 'suppressed-dwell' | 'no-match' | 'skipped';
  reason?: string;
  bucket?: string | null;
}
```

## Recipes

### One bucketer per concurrent job

State is per-instance, on purpose. If you run multiple jobs in parallel, give each one its own bucketer:

```js
const bucketers = new Map();

function onAgentEvent(jobId, event) {
  let b = bucketers.get(jobId);
  if (!b) {
    b = createBucketer();
    b.onTransition(t => updateJobUI(jobId, t.to));
    bucketers.set(jobId, b);
  }
  b.parse(event);
}
```

### Persisting status across page reloads

The bucketer's state is in-memory. Persist the bucket name yourself, then prime a fresh bucketer when the page comes back:

```js
// Save on every transition
bucketer.onTransition((t) => {
  localStorage.setItem(`job:${jobId}:status`, t.to);
});

// Restore on page load
const saved = localStorage.getItem(`job:${jobId}:status`);
if (saved) updateUI(saved);
// The next matching event will produce a fresh transition naturally.
```

### Custom phases for a coding agent

```js
const bucketer = createBucketer({
  classifier: keywordClassifier({
    rules: [
      { bucket: 'Reading code',   keywords: ['read', 'open', 'inspect'] },
      { bucket: 'Editing',        keywords: ['edit', 'patch', 'rewrit'] },
      { bucket: 'Running tests',  keywords: ['test', 'spec', 'verif'] },
      { bucket: 'Committing',     keywords: ['commit', 'push', 'branch'] },
    ],
  }),
  buckets: [
    { name: 'Reading code' },
    { name: 'Editing', minDwellMs: 5000 },        // long phase, don't flicker
    { name: 'Running tests', minDwellMs: 500 },   // brief, let it through
    { name: 'Committing', terminal: true },       // user must see this
  ],
});
```

### Mixing classifiers

Sometimes your stream has both structured and text events. Compose them:

```js
const text = keywordClassifier({ rules: [...] });
const schema = schemaClassifier({ field: 'type', mapping: {...} });

const bucketer = createBucketer({
  classifier: (event) => {
    if (typeof event === 'string') return text(event);
    if (event && event.type) return schema(event);
    return null;
  }
});
```

### Debugging classification

When transitions don't fire as expected, turn on the trace:

```js
bucketer.enableTrace();
// ... run your stream ...
console.table(bucketer.trace());
```

Each entry tells you exactly what happened: was the event suppressed because the bucket was the same? Was it within a dwell window? Did the classifier return null? You'll spot stem collisions and missing rules in seconds.

## Design notes

A few opinions worth knowing if you're going to extend this.

**Substring matching uses stems, not full words.** A keyword of `'analyz'` matches *analyze*, *analyzing*, *analyzed*, *reanalyze* — but *not* *analysis* (different consonant). This is a feature, not a bug: it forces you to think about which conjugations you want and which you don't. Use `wordBoundary: true` if you want stricter matching.

**Watch for stem collisions across buckets.** `'finding'` matches both *finding sources* (search phase) and *the findings* (analysis phase). Audit your stems. The library can't catch this for you — it's a domain-knowledge problem.

**Order in the `rules` array is priority.** First match wins. Put more specific buckets before general ones. If you have a `'searching'` rule and a `'reasoning about searching'` rule, you probably want the more specific one first.

**Skip patterns run before classification.** They suppress the event completely, so the bucket matcher never sees it. This is where you put framework noise (`Calling tool X`, `Available tools: ...`).

**Default 3-second dwell is for streams emitting one meaningful message every 0.5–2 seconds.** Adjust if your agent streams faster or slower.

**The state machine is decoupled from classification.** If you want to use a totally different classification strategy — embeddings, an LLM call, regex — write a `(event) => string | null` function and pass it. The state machine doesn't care how you produced the candidate.

## What this is not

- **Not a progress bar.** The library tells the user *what kind of work is happening*, not *how much is left*. Real agents don't know how much is left.
- **Not observability.** Log the raw stream somewhere. The bucketer is for the UI; debugging needs the firehose.
- **Not opinionated about your stream format.** Take strings, take objects, take whatever. Parse SSE/JSON-RPC/etc. on the way in.
- **Not async.** Classifiers are synchronous. If you need LLM-based classification, do it outside and feed the result in. Async would force every consumer to deal with promises for what's currently free.

## License

MIT
