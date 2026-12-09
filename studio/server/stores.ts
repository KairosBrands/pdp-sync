// The stores the Studio serves: pdp-sync's stores/*.json, bundled in at build time. A store with no "studio" part is
// left out (pdp-sync can still sync it by hand).
// ponytail: one import per store; add a line here when a store joins the Studio (a store change needs a deploy anyway).
import aloriaco from '../../stores/aloriaco.json';
import ripping from '../../stores/ripping.json';
import { parseStore, type StoreFacts } from './library.ts';

const files: Record<string, unknown> = { ripping, aloriaco };

export const STORES: ReadonlyMap<string, StoreFacts> = new Map(
  Object.entries(files)
    .filter(([, raw]) => raw && typeof raw === 'object' && 'studio' in raw)
    .map(([key, raw]) => [key, parseStore(key, raw)]),
);
