/**
 * agent-status-buckets
 *
 * Project a noisy agent event stream onto a small, stable, human-meaningful
 * state space. Pluggable classifier, opinionated state machine, rich
 * transitions.
 *
 * @see https://github.com/<your-org>/agent-status-buckets
 */

export { BucketStateMachine } from './state-machine.js';
export {
  keywordClassifier,
  RESEARCH_AGENT_RULES,
  COMMON_SKIP_PATTERNS,
} from './classifiers/keyword.js';
export { schemaClassifier } from './classifiers/schema.js';

import { BucketStateMachine } from './state-machine.js';
import {
  keywordClassifier,
  RESEARCH_AGENT_RULES,
  COMMON_SKIP_PATTERNS,
} from './classifiers/keyword.js';

/**
 * @typedef {import('./state-machine.js').BucketConfig} BucketConfig
 * @typedef {import('./state-machine.js').Transition} Transition
 */

/**
 * Convenience constructor for the common case: a research-style agent
 * with text events and the default keyword rules.
 *
 * For anything custom — different rules, structured events, per-bucket
 * dwell times, terminal buckets — compose `BucketStateMachine` and a
 * classifier directly. See the README.
 *
 * @param {Object} [options]
 * @param {Object} [options.classifier] - A classifier function. If omitted,
 *   uses the default keyword classifier with research-agent rules.
 * @param {BucketConfig[]} [options.buckets] - Bucket configs (timing rules).
 *   If omitted, every bucket uses default timing.
 * @param {number} [options.defaultMinDwellMs=3000]
 * @returns {{
 *   parse: (event: any) => Transition | null,
 *   onTransition: (handler: (t: Transition) => void) => () => void,
 *   current: () => string | null,
 *   reset: () => void,
 *   enableTrace: (max?: number) => void,
 *   trace: () => Array<any>,
 * }}
 */
export function createBucketer(options = {}) {
  const classifier =
    options.classifier ??
    keywordClassifier({
      rules: RESEARCH_AGENT_RULES,
      skipPatterns: COMMON_SKIP_PATTERNS,
    });

  const machine = new BucketStateMachine({
    buckets: options.buckets,
    defaultMinDwellMs: options.defaultMinDwellMs,
  });

  return {
    /**
     * Process one event. Returns a Transition if the bucket changed, otherwise null.
     */
    parse(event) {
      const candidate = classifier(event);
      return machine.feed(candidate, typeof event === 'string' ? event : JSON.stringify(event));
    },

    /** Subscribe to transitions. Returns an unsubscribe function. */
    onTransition: (handler) => machine.onTransition(handler),

    /** Read the current bucket. */
    current: () => machine.current(),

    /** Reset state. */
    reset: () => machine.reset(),

    /** Enable trace recording for debugging. */
    enableTrace: (max) => machine.enableTrace(max),

    /** Disable trace recording. */
    disableTrace: () => machine.disableTrace(),

    /** Read the current trace buffer. */
    trace: () => machine.trace(),
  };
}
