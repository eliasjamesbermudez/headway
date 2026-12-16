// Helpers for logging PATH alerts from the Port Authority's two alert endpoints.
// We haven't seen a real alert yet, so the log keeps whatever arrives, whole,
// and the screen shows nothing until we know the format. Spec: test/path.test.mjs

// One endpoint answers with a plain list, the other with { status, data: [...] }.
export function alertEntries(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.data)) return body.data;
  return [];
}

// A key to skip alerts already logged: the alert's id if it has one, otherwise
// its full content (so an edited alert is logged again).
export function alertKey(entry) {
  if (entry?.ebid != null) return `ebid:${entry.ebid}`;
  if (entry?.id != null) return `id:${entry.id}`;
  return `json:${JSON.stringify(entry)}`;
}
