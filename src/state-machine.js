/**
 * @typedef {Object} BucketConfig
 * @property {string} name - The bucket's display name (e.g., "Researching sources").
 * @property {number} [minDwellMs] - Minimum time this bucket must be active before
 *   another bucket can take over. Falls back to the state machine's default.
 *   Set to 0 to allow immediate transition out.
 * @property {boolean} [terminal] - If true, this bucket fires immediately when matched,
 *   bypassing the dwell timer of the previous bucket. Use for end states the user
 *   must see (e.g., "Finalizing", "Done", "Failed").
 */

/**
 * @typedef {Object} Transition
 * @property {string|null} from - The previous bucket name, or null if this is the first.
 * @property {string} to - The new bucket name.
 * @property {number} at - The timestamp (ms since epoch) when the transition occurred.
 * @property {string} triggeredBy - The raw event that caused the transition.
 * @property {number} dwellMs - How long the previous bucket was active. 0 for first transition.
 */

/**
 * @typedef {Object} TraceEntry
 * @property {string} event - The raw input event.
 * @property {'transition'|'suppressed-same'|'suppressed-dwell'|'no-match'|'skipped'} outcome
 * @property {string} [reason] - Human-readable explanation.
 * @property {string|null} [bucket] - The candidate bucket, if one was identified.
 */

/**
 * Core state machine. Takes classifier output (a bucket name or null) and applies
 * dwell-time and terminal-bucket rules to produce transitions.
 *
 * This is decoupled from any specific classification strategy. You feed it
 * candidates; it tells you when to update the UI.
 */
export class BucketStateMachine {
  /**
   * @param {Object} [options]
   * @param {BucketConfig[]} [options.buckets] - Bucket definitions. If omitted,
   *   any bucket name from the classifier is accepted with default timing.
   * @param {number} [options.defaultMinDwellMs=3000] - Default dwell time for buckets
   *   that don't specify their own.
   * @param {() => number} [options.now=Date.now] - Time source. Override for testing.
   */
  constructor(options = {}) {
    this._buckets = new Map();
    if (options.buckets) {
      for (const b of options.buckets) {
        this._buckets.set(b.name, b);
      }
    }
    this._defaultMinDwellMs = options.defaultMinDwellMs ?? 3000;
    this._now = options.now ?? Date.now;

    this._currentBucket = null;
    this._currentSince = 0;
    this._subscribers = new Set();
    this._traceBuffer = null; // null means tracing is off
  }

  /**
   * Feed a candidate bucket into the state machine.
   *
   * @param {string|null} candidate - The bucket name the classifier produced,
   *   or null if the event should be ignored.
   * @param {string} rawEvent - The original event, attached to the transition
   *   for debugging and analytics.
   * @returns {Transition|null} A transition event if the state changed, otherwise null.
   */
  feed(candidate, rawEvent) {
    if (candidate === null || candidate === undefined) {
      this._trace(rawEvent, 'skipped', 'classifier returned null');
      return null;
    }

    // Validate the candidate is a bucket we know about (if buckets were declared).
    if (this._buckets.size > 0 && !this._buckets.has(candidate)) {
      this._trace(rawEvent, 'no-match', `unknown bucket: ${candidate}`, candidate);
      return null;
    }

    if (candidate === this._currentBucket) {
      this._trace(rawEvent, 'suppressed-same', 'already in this bucket', candidate);
      return null;
    }

    const now = this._now();
    const config = this._buckets.get(candidate);
    const isTerminal = config?.terminal === true;

    // Dwell check: has the current bucket been active long enough?
    if (this._currentBucket !== null && !isTerminal) {
      const currentConfig = this._buckets.get(this._currentBucket);
      const minDwell = currentConfig?.minDwellMs ?? this._defaultMinDwellMs;
      const dwellSoFar = now - this._currentSince;
      if (dwellSoFar < minDwell) {
        this._trace(
          rawEvent,
          'suppressed-dwell',
          `${this._currentBucket} only dwelled ${dwellSoFar}ms (need ${minDwell})`,
          candidate
        );
        return null;
      }
    }

    // Build the transition.
    const transition = {
      from: this._currentBucket,
      to: candidate,
      at: now,
      triggeredBy: rawEvent,
      dwellMs: this._currentBucket !== null ? now - this._currentSince : 0,
    };

    this._currentBucket = candidate;
    this._currentSince = now;

    this._trace(rawEvent, 'transition', `${transition.from ?? '(start)'} → ${transition.to}`, candidate);
    this._notify(transition);

    return transition;
  }

  /**
   * Subscribe to transitions. Returns an unsubscribe function.
   *
   * @param {(t: Transition) => void} handler
   * @returns {() => void}
   */
  onTransition(handler) {
    this._subscribers.add(handler);
    return () => this._subscribers.delete(handler);
  }

  /**
   * Read the current bucket without mutating state. Returns null before
   * the first transition.
   */
  current() {
    return this._currentBucket;
  }

  /**
   * Reset to initial state. Use when starting a new run with the same instance.
   * Does not remove subscribers.
   */
  reset() {
    this._currentBucket = null;
    this._currentSince = 0;
    if (this._traceBuffer !== null) this._traceBuffer = [];
  }

  /**
   * Enable trace recording. Every event the machine sees is logged with
   * its outcome and a reason. Useful for debugging classifier mistakes
   * and timing surprises in production.
   *
   * @param {number} [maxEntries=200] - Ring buffer size. Older entries are dropped.
   */
  enableTrace(maxEntries = 200) {
    this._traceBuffer = [];
    this._traceMax = maxEntries;
  }

  /**
   * Disable trace recording and discard any captured entries.
   */
  disableTrace() {
    this._traceBuffer = null;
  }

  /**
   * Read the current trace buffer. Returns an empty array if tracing is off.
   * @returns {TraceEntry[]}
   */
  trace() {
    return this._traceBuffer ? [...this._traceBuffer] : [];
  }

  // ──────────────────────────────────────────────────────────────────────
  // Internals
  // ──────────────────────────────────────────────────────────────────────

  _trace(event, outcome, reason, bucket = null) {
    if (this._traceBuffer === null) return;
    this._traceBuffer.push({ event, outcome, reason, bucket });
    if (this._traceBuffer.length > this._traceMax) {
      this._traceBuffer.shift();
    }
  }

  _notify(transition) {
    for (const handler of this._subscribers) {
      try {
        handler(transition);
      } catch (err) {
        // Subscriber errors must not break the state machine.
        // Log to console as a last resort; consumers should handle their own errors.
        // eslint-disable-next-line no-console
        console.error('[agent-status-buckets] subscriber threw:', err);
      }
    }
  }
}
