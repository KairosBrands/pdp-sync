// What the Studio's API sends the page. The API (server/) builds these; the page only reads them.

export type Role = 'admin' | 'member';
export type Kind = 'product' | 'page';

export type StoreSummary = {
  key: string;
  name: string;
  domain: string;
  brand: string;
  checkout: string;
  bundles: string;
  liveThemeName: string;
  stagingThemeId: number;
  stagingRepo: string;
  /** Product handles a product page can be shown on; the first is the default. */
  products: string[];
};

export type Me = { email: string; name: string; role: Role; stores: StoreSummary[] };

export type SkeletonInfo = { id: string; name: string; for: string; template: string; example: string; kind: Kind; sections: string[] };

export type RunWhat = 'build' | 'push' | 'publish' | 'rollback' | 'pull' | 'status' | 'skeleton';
export type RunState = 'queued' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'cancelled';
/** A GitHub Actions run of pdp-build.yml or pdp-sync.yml, read from its title: "<what> · <store> · <target>". */
export type RunInfo = { id: number; store: string; what: RunWhat; target: string; state: RunState; url: string; at: string };
export type StepState = 'pending' | 'running' | 'done' | 'failed' | 'skipped';
export type RunDetail = RunInfo & { steps: { name: string; state: StepState }[] };

export type Status = 'building' | 'build-failed' | 'ready' | 'publishing' | 'on-live-theme' | 'live' | 'push-unverified';
export type Checkout = 'pass' | 'fail' | 'unconfirmed' | null;

/** One page (one template) in the library. */
export type Row = {
  template: string;
  kind: Kind;
  suffix: string;
  market: string;
  angle: string;
  /** Made in the Studio (has notes), or found in the theme. */
  source: 'studio' | 'theme';
  by: string;
  at: string;
  status: Status;
  /** The newest run for this page, when it is still going or ended after the page last changed. */
  run: RunInfo | null;
  preview: string | null;
  onLiveTheme: string | null;
  live: string | null;
  checkout: Checkout;
  checkoutWhy: string;
  pushId: string | null;
  /** Where Turn on points by default: the request's handle, or the store's first product. */
  handle: string;
  problems: string[];
  report: string;
};

export type Library = { store: string; liveCopiedAt: string | null; pull: RunInfo | null; rows: Row[]; problems: string[] };

/** Skeletons › Upload: a live page's link, or a template file (its text) and whether it is a product page or a page. */
export type SkeletonInput = { name: string; for: string } & ({ url: string } | { file: string; kind: Kind });
export type BuildInput = { skeleton: string; market: string; angle: string; who: string; point: string; offer: string; briefUrl: string; handle: string };
export type Started = { run: RunInfo | null; template: string | null };

export type Member = { email: string; name: string; role: Role; stores: string[] };

/** pdp-build.yml's numbered steps, in order. The run page shows these. */
export const BUILD_STEPS = ['Bring live into staging', 'Research and write the page with Claude', 'Collect the new files', 'Save the page to staging', 'Check it can go live'] as const;
