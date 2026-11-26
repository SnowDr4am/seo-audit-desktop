/**
 * Shapes only an internal identifier has: a field name, a rule or finding code, a versioned
 * model id, a hash, a ULID, a checkpoint name. One definition for the analyst guard, which keeps
 * them out of the stored prose, and for the client-report inspection, which proves none reached
 * the PDF.
 */
const LEAK_PATTERNS: { code: string; pattern: RegExp }[] = [
  { code: 'snake_case_key', pattern: /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g },
  { code: 'dotted_code', pattern: /\b[A-Z][A-Z0-9_]+(?:\.[A-Z0-9_]+){1,}\b/g },
  {
    code: 'dotted_key',
    pattern:
      /\b(?:action_group|finding|fact|search|competitors?|analyst|diff|performance|geo|signals|quality|exec|dev|serp|gap)\.[a-z_]+(?:\.[a-z_.]+)*\b/g,
  },
  { code: 'versioned_id', pattern: /\b[a-z][a-z0-9_-]*@\d+\b/g },
  { code: 'hash', pattern: /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{12,}\b/g },
  { code: 'ulid', pattern: /\b[0-9A-HJKMNP-TV-Z]{26}\b/g },
  { code: 'checkpoint', pattern: /\bCP\d+\b/g },
];

/** `code:match` for every identifier in the text. URLs, paths and shell placeholders are not. */
export function internalIdentifiersIn(text: string, allowed: string[] = []): string[] {
  let scrubbed = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/(^|[\s(«"'])\/[^\s,;)»"']*/g, ' ')
    // A shell placeholder inside a developer check (`%{time_starttransfer}`) is an instruction.
    .replace(/%\{[^}]*\}/g, ' ');
  for (const value of allowed) scrubbed = scrubbed.split(value).join(' ');

  const found: string[] = [];
  for (const { code, pattern } of LEAK_PATTERNS) {
    for (const match of scrubbed.match(pattern) ?? []) found.push(`${code}:${match}`);
  }
  return [...new Set(found)];
}

/** `state: partial` — an enum spelled as its record. */
const KEY_VALUE = /^[a-z_]+:\s*[a-z_]+$/;

/**
 * A parenthetical that holds nothing but identifiers — «(landing_overlap_risks)»,
 * «(c_e551ae52df3e)», «(код TRUST.CONTACTS.NOT_FOUND)» — is removed; the sentence around it
 * already says the thing in words. Abbreviations and domains in parentheses stay.
 */
export function stripInternalReferences(text: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  const stripped = text.replace(/\s*\(([^()]{1,120})\)/g, (whole, inner: string) => {
    const content = inner
      .trim()
      .replace(/^(код|id|code|ключ)\s+/i, '')
      .trim();
    const parts = content
      .split(/[,;]\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
    const internal =
      parts.length > 0 &&
      parts.every(
        (part) =>
          KEY_VALUE.test(part) ||
          (internalIdentifiersIn(part).length > 0 && !/[\p{Script=Cyrillic}]/u.test(part)),
      );
    if (!internal) return whole;
    removed.push(content);
    return '';
  });
  return { text: stripped, removed };
}
