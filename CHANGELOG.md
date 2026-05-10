# Changelog

## 1.0.0

Initial release.

Architecturally, the library is three pieces composed cleanly:

- **`BucketStateMachine`** — pure state machine. Per-bucket dwell, terminal buckets, transitions as rich objects, push subscriptions, ring-buffer trace mode. Decoupled from any classification strategy.
- **Classifiers** — `keywordClassifier` (substring or word-boundary matching) and `schemaClassifier` (field lookup for structured events). Both ship; both are simple `(event) => string | null` functions; you can write your own.
- **`createBucketer`** — convenience constructor for the common case (research-style text agent with default rules).

### Key design decisions

- Transitions are objects (`{from, to, at, triggeredBy, dwellMs}`), not strings. Strings throw away too much information for production use.
- Per-bucket `minDwellMs` and `terminal: true` on `BucketConfig`. The single global cooldown of earlier sketches couldn't model real agent behavior.
- `onTransition` push API alongside the pull-style `parse()` return value. Push is what most consumers want.
- Trace mode (`enableTrace()`) is first-class. Production debugging needs structured outcomes, not console logs.
- Classifiers are synchronous. Async would force every consumer to deal with promises for what's currently free.
