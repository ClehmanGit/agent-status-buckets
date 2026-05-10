/**
 * Build a classifier that maps structured events to buckets by reading a field
 * from each event object.
 *
 * Use this when your agent emits structured events like
 * `{ type: 'tool_use', name: 'web_search' }` instead of prose. It's faster,
 * more reliable, and avoids the polysemy problems of keyword matching.
 *
 * @param {Object} options
 * @param {string|((event: any) => string|undefined)} options.field - Either a
 *   field name to read from the event, or a function that extracts the
 *   classification key.
 * @param {Record<string, string>} options.mapping - Map from extracted values
 *   to bucket names. Values not in the mapping return null.
 * @returns {(event: any) => string | null}
 *
 * @example
 *   const classify = schemaClassifier({
 *     field: 'type',
 *     mapping: {
 *       'tool_use:web_search': 'Researching sources',
 *       'tool_use:fetch_url':  'Reviewing documents',
 *       'reasoning':           'Analyzing',
 *       'text_generation':     'Composing',
 *     },
 *   });
 *
 * @example  // With an extractor function
 *   const classify = schemaClassifier({
 *     field: (e) => `${e.type}:${e.tool}`,
 *     mapping: { ... },
 *   });
 */
export function schemaClassifier(options) {
  const { field, mapping } = options;

  if (!field) throw new Error('schemaClassifier: field is required');
  if (!mapping || typeof mapping !== 'object') {
    throw new Error('schemaClassifier: mapping is required');
  }

  const extract =
    typeof field === 'function'
      ? field
      : (event) => (event && typeof event === 'object' ? event[field] : undefined);

  return function classify(event) {
    if (event === null || event === undefined) return null;
    const key = extract(event);
    if (key === undefined || key === null) return null;
    return mapping[key] ?? null;
  };
}
