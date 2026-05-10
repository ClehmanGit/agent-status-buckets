/**
 * @typedef {Object} KeywordRule
 * @property {string} bucket - The bucket name to emit when this rule matches.
 * @property {string[]} keywords - Substrings to match against lowercased input.
 *   Use stems (e.g., 'analyz' to match analyze/analyzing/analyzed) rather than
 *   full words. Order within a rule doesn't matter; first matching keyword wins.
 */

/**
 * Build a classifier that maps text events to bucket names by substring matching.
 *
 * Rules are checked in order — put more specific rules before more general ones.
 * The first rule whose keywords appear in the lowercased event wins.
 *
 * Skip patterns are checked first; if any matches, the event is dropped entirely
 * (the classifier returns null, and the state machine treats it as ignored).
 *
 * @param {Object} options
 * @param {KeywordRule[]} options.rules - Bucket rules in priority order.
 * @param {RegExp[]} [options.skipPatterns] - Patterns that suppress the event.
 * @param {boolean} [options.wordBoundary=false] - If true, keywords must match at
 *   word boundaries (whole words). If false (default), substring matching is used,
 *   which is what you want for stem-based rules.
 * @returns {(event: string) => string | null}
 */
export function keywordClassifier(options) {
  const { rules, skipPatterns = [], wordBoundary = false } = options;

  if (!Array.isArray(rules) || rules.length === 0) {
    throw new Error('keywordClassifier: rules must be a non-empty array');
  }

  // Pre-compile word-boundary regexes once so we don't pay per-event.
  const compiledRules = rules.map(({ bucket, keywords }) => {
    if (!bucket || !Array.isArray(keywords) || keywords.length === 0) {
      throw new Error(`keywordClassifier: each rule needs a bucket and non-empty keywords array`);
    }
    if (wordBoundary) {
      // \b only matches at word↔non-word transitions, so we add boundaries
      // conditionally based on whether the keyword's edges are word chars.
      // This makes the mode work correctly for keywords like 'c++' or 'a.b'.
      const wrapped = keywords.map((k) => {
        const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const startBoundary = /\w/.test(k[0]) ? '\\b' : '';
        const endBoundary = /\w/.test(k[k.length - 1]) ? '\\b' : '';
        return `${startBoundary}${escaped}${endBoundary}`;
      });
      const pattern = new RegExp(`(?:${wrapped.join('|')})`, 'i');
      return { bucket, test: (msg) => pattern.test(msg) };
    } else {
      // Substring match, lowercased once at call time.
      return {
        bucket,
        test: (lowered) => keywords.some((k) => lowered.includes(k.toLowerCase())),
      };
    }
  });

  return function classify(event) {
    if (typeof event !== 'string' || event.length === 0) return null;

    for (const pattern of skipPatterns) {
      if (pattern.test(event)) return null;
    }

    const lowered = wordBoundary ? event : event.toLowerCase();
    for (const { bucket, test } of compiledRules) {
      if (test(lowered)) return bucket;
    }

    return null;
  };
}

/**
 * Default rules tuned for research/retrieval agents (web search, document review,
 * synthesis, composition). The order encodes a typical research workflow.
 */
export const RESEARCH_AGENT_RULES = [
  { bucket: 'Researching sources', keywords: ['search', 'finding', 'looking', 'query', 'fetch'] },
  { bucket: 'Reviewing documents', keywords: ['read', 'review', 'page', 'document', 'content', 'section'] },
  { bucket: 'Analyzing', keywords: ['analyz', 'evaluat', 'assess', 'compar'] },
  { bucket: 'Synthesizing', keywords: ['synthe', 'combin', 'merg', 'connect', 'integrat'] },
  { bucket: 'Composing', keywords: ['writ', 'compos', 'generat', 'creat', 'draft', 'format'] },
  { bucket: 'Processing', keywords: ['plan', 'next', 'step', 'task', 'moving'] },
  { bucket: 'Finalizing', keywords: ['upload', 'save', 'store', 'finish'] },
];

/**
 * Default skip patterns — framework chatter that leaks from agent runtimes
 * but isn't meaningful to end users.
 */
export const COMMON_SKIP_PATTERNS = [
  /tools enabled/i,
  /starting work/i,
  /interaction/i,
  /available tools/i,
  /^using/i,
  /^calling/i,
  /^executing/i,
  /workflow/i,
  /agent/i,
  /think/i,
];
