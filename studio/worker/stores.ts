// The stores the Studio serves: pdp-sync's stores/*.json, bundled into the Worker at build time. A store with no
// "studio" part is left out (pdp-sync can still sync it by hand).
import { parseStore, type StoreFacts } from './library.ts';

const files = import.meta.glob<unknown>('../../stores/*.json', { eager: true, import: 'default' });

export const STORES: ReadonlyMap<string, StoreFacts> = new Map(
  Object.entries(files)
    .map(([file, raw]) => [/([\w-]+)\.json$/.exec(file)?.[1] ?? '', raw] as const)
    .filter(([key, raw]) => key && raw && typeof raw === 'object' && 'studio' in raw)
    .map(([key, raw]) => [key, parseStore(key, raw)]),
);
