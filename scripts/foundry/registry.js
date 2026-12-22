/** One supply-route registry per client. Later modules (stock, shops, markets, generated economies) add providers. */
import { baselineRegistry } from '../core/routes.js';
export const registry = baselineRegistry();
