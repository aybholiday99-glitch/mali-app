/**
 * Strips raw transport URLs, tokens, SQL/PostgREST codes, and bracketed
 * payloads from server or sync status messages before displaying them to users.
 */
export function sanitizeSyncMessage(msg?: string | null): string | null {
  if (!msg) return null;
  let sanitized = msg;
  sanitized = sanitized.replace(/https?:\/\/[^\s)]+/g, '');
  sanitized = sanitized.replace(/[A-Za-z0-9_-]{25,}/g, '');
  sanitized = sanitized.replace(/PGRST\w+/gi, '');
  sanitized = sanitized.replace(/error:\s*/gi, '');
  sanitized = sanitized.replace(/\{[^{}]*\}|\[[^[\]]*\]/g, '');
  sanitized = sanitized.replace(/\s+/g, ' ').trim();
  return sanitized || null;
}
