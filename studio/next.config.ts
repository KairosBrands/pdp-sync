import path from 'node:path';
import type { NextConfig } from 'next';

const config: NextConfig = {
  // The API imports pdp-sync's own src/studio-form.ts and stores/*.json, one folder up.
  turbopack: { root: path.join(import.meta.dirname, '..') },
  poweredByHeader: false,
};

export default config;
