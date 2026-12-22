/** core/ids.js (pure). Deterministic 16-character document ids, so "create" doubles as an atomic claim. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function fnv1a(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
/** Same input, same id; Foundry refuses a second document with an id that already exists in the collection. */
export function stableId(...parts) {
  const text = parts.join('\u001f');
  let out = '';
  for (let round = 0; out.length < 16; round++) {
    let h = fnv1a(text, 0x811c9dc5 ^ Math.imul(round + 1, 0x9e3779b1));
    for (let i = 0; i < 4 && out.length < 16; i++) { out += ALPHABET[h % ALPHABET.length]; h = Math.floor(h / ALPHABET.length); }
  }
  return out;
}
export const eventId = (orderId, type, rev = 0) => stableId('evt', orderId, type, String(rev));
export const outboxId = (userId) => stableId('outbox', userId);
export const LEDGER_ID = stableId('ledger');
export const FOLDER_ID = stableId('folder');
