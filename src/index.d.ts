// ──────────────────────────────────────────────────────────────────────
// Core types
// ──────────────────────────────────────────────────────────────────────

export interface BucketConfig {
  /** Display name of the bucket (e.g., "Researching sources"). */
  name: string;
  /**
   * Minimum time this bucket must be active before another bucket can
   * take over. Falls back to the state machine's default. Set to 0 to
   * allow immediate transition out.
   */
  minDwellMs?: number;
  /**
   * If true, this bucket fires immediately when matched, bypassing the
   * dwell timer of the previous bucket. Use for end states the user
   * must see (e.g., "Finalizing", "Done", "Failed").
   */
  terminal?: boolean;
}

export interface Transition {
  /** Previous bucket name, or null if this is the first transition. */
  from: string | null;
  /** New bucket name. */
  to: string;
  /** Timestamp (ms since epoch) when the transition occurred. */
  at: number;
  /** The raw event that caused the transition. */
  triggeredBy: string;
  /** How long the previous bucket was active (ms). 0 for first transition. */
  dwellMs: number;
}

export type TraceOutcome =
  | 'transition'
  | 'suppressed-same'
  | 'suppressed-dwell'
  | 'no-match'
  | 'skipped';

export interface TraceEntry {
  event: string;
  outcome: TraceOutcome;
  reason?: string;
  bucket?: string | null;
}

// ──────────────────────────────────────────────────────────────────────
// State machine
// ──────────────────────────────────────────────────────────────────────

export interface BucketStateMachineOptions {
  buckets?: BucketConfig[];
  defaultMinDwellMs?: number;
  now?: () => number;
}

export class BucketStateMachine {
  constructor(options?: BucketStateMachineOptions);
  feed(candidate: string | null, rawEvent: string): Transition | null;
  onTransition(handler: (t: Transition) => void): () => void;
  current(): string | null;
  reset(): void;
  enableTrace(maxEntries?: number): void;
  disableTrace(): void;
  trace(): TraceEntry[];
}

// ──────────────────────────────────────────────────────────────────────
// Classifiers
// ──────────────────────────────────────────────────────────────────────

export type Classifier<TEvent = any> = (event: TEvent) => string | null;

export interface KeywordRule {
  bucket: string;
  keywords: string[];
}

export interface KeywordClassifierOptions {
  rules: KeywordRule[];
  skipPatterns?: RegExp[];
  /** If true, keywords match at word boundaries. Default false (substring). */
  wordBoundary?: boolean;
}

export function keywordClassifier(options: KeywordClassifierOptions): Classifier<string>;

export const RESEARCH_AGENT_RULES: KeywordRule[];
export const COMMON_SKIP_PATTERNS: RegExp[];

export interface SchemaClassifierOptions<TEvent = any> {
  field: string | ((event: TEvent) => string | undefined);
  mapping: Record<string, string>;
}

export function schemaClassifier<TEvent = any>(
  options: SchemaClassifierOptions<TEvent>
): Classifier<TEvent>;

// ──────────────────────────────────────────────────────────────────────
// Convenience entry
// ──────────────────────────────────────────────────────────────────────

export interface BucketerOptions {
  classifier?: Classifier;
  buckets?: BucketConfig[];
  defaultMinDwellMs?: number;
}

export interface Bucketer {
  parse(event: any): Transition | null;
  onTransition(handler: (t: Transition) => void): () => void;
  current(): string | null;
  reset(): void;
  enableTrace(max?: number): void;
  disableTrace(): void;
  trace(): TraceEntry[];
}

export function createBucketer(options?: BucketerOptions): Bucketer;
