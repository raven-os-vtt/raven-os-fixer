/**
 * core/delivery.js (pure). What a Fixer charges an NPC client for bringing the goods to them (0.16.0; Lawless, 2026-12-25).
 *
 * Every Fixer sets a rate of their own on the desk: nothing, a flat amount, or a percentage of what the client pays for the
 * goods. It comes on top when he delivers, never when they collect and never between crew. The fulfil record carries the rate
 * and the amount, so what was agreed stays what it was. A GM can change or refuse it on the deal until the client pays.
 */
export const RATE_KINDS = Object.freeze(['none', 'flat', 'pct']);
export const FLAT_MAX = 100000;
const NONE = Object.freeze({ kind: 'none', n: 0 });
/** A rate made safe to use: { kind, n }. Whatever makes no sense is no rate. */
export function readRate(r) {
  if (!r || !Number.isSafeInteger(r.n) || r.n < 1) return NONE;
  return (r.kind === 'flat' && r.n <= FLAT_MAX) || (r.kind === 'pct' && r.n <= 100) ? { kind: r.kind, n: r.n } : NONE;
}
/** In eurobucks, for goods the client pays `goods` for. */
export const rateFee = (rate, goods) => { const r = readRate(rate); return r.kind === 'flat' ? r.n : r.kind === 'pct' ? Math.round((goods * r.n) / 100) : 0; };
export const rateText = (rate, eb) => { const r = readRate(rate); return r.kind === 'flat' ? eb(r.n) : r.kind === 'pct' ? `${r.n}% of the payment` : 'nothing extra'; };
