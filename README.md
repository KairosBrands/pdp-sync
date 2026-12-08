# pdp-sync

Moves new product pages (PDPs) from a store's staging theme to its live theme, and keeps staging in step with live. It is the only thing allowed to write to a live theme. Pilot: the Ripping store (wellnessplanned.com). NAVESpace: SP-4782, parent SP-4766 (PDP Studio).

```
Claude skills  ->  GitHub (main)  ->  staging theme (draft)  ->  pdp-sync  ->  live theme
                         ^                                           |
                         +----------------- pull (live wins) --------+
```

## Use

Node 22.18+ (runs the TypeScript directly), Shopify CLI installed globally, git with push access to the staging repo. Rehearsed with CLI 4.9.4, which the workflow pins. The app also reads CLI 5.x's JSON (theme ids as strings, push issues under absolute paths), but 5.x has not been rehearsed yet: rehearse on a development theme before moving the pin.

```
npm install
node src/cli.ts status        --store ripping
node src/cli.ts pull          --store ripping [--dry-run]
node src/cli.ts plan          --store ripping --template templates/<product|page>.<slug>.json [--include <file>...]
node src/cli.ts push          --store ripping --template templates/<product|page>.<slug>.json [--include <file>...]
node src/cli.ts publish       --store ripping --push <push id> --handle <product or page handle>
node src/cli.ts checkout-test --store ripping --url https://wellnessplanned.com/<products|pages>/<handle>
node src/cli.ts rollback      --store ripping --push <push id> [--dry-run]
node src/cli.ts access        --store ripping
node src/cli.ts build-check   --store ripping --template <new template> --skeleton <id> --request '<form JSON>'
node src/cli.ts build-prompt  --store ripping --template <new template> --skeleton <id> --request '<form JSON>' --brand-brain <dir> --out <dir>
node src/cli.ts land          --store ripping --template <new template> --skeleton <id> --request '<form JSON>' --from <build folder> --run <run id>
npm test && npm run check
```

- Store facts live in `stores/<store>.json`; nothing else names a store.
- The state under `.page-clone/` is in a repo skills also commit to. Every command stops when the last commit that changed it is not pdp-sync's (a mistake, not forgery: a GitHub push ruleset that lets only the app's token change `.page-clone/owned.json`, `live.lock.json` and `pushes/` is the real lock). A push commits its record before uploading, so a run that dies still leaves something rollback can use. `--at <commit>` makes push, publish and rollback refuse unless staging is still at the commit a reviewer saw; the workflow passes it from the plan job.
- The app keeps its own clone of the staging repo under `work/<store>/staging` (no line ending conversion) and its state in that repo under `.page-clone/` (`live.lock.json`, `owned.json`, `pushes/<id>.json`).
- Theme I/O goes through Shopify CLI: the CLI login locally, `SHOPIFY_CLI_THEME_TOKEN` (Theme Access) in CI. Any `SHOPIFY_FLAG_*` variable is dropped before the CLI runs.
- `publish` points a product (product template) or a page (page template) at the pushed template and shows it: product Active, page published. A page must exist first (admin > Online Store > Pages, hidden). The checkout test on a page with no buy box (an advertorial) follows the page's own link to a product.
- Writing to a live-role theme, and changing a product or page (`publish`, the first step of `rollback`), needs `PDP_SYNC_ALLOW_LIVE=1` set by a person for that one command. Named unpublished themes are refused; CLI development themes are allowed, for rehearsals.
- `publish` and `access` need `PDP_SYNC_CLIENT_ID` and `PDP_SYNC_CLIENT_SECRET`: the store's connector app "PDP Sync" (products, pages and Files, no theme scopes), made from the store's own admin. Steps in `docs/CONNECTOR-APP.md`.

## PDP Studio

Kyle's Studio front end runs on top of this app: `studio/` (Next.js on Vercel: React pages with shadcn/ui, a Hono API, Google sign-in), `.github/workflows/pdp-build.yml` (Generate PDP: pull, Claude builds on a read-only staging checkout, `land` checks and commits), and `pdp-sync.yml` for Publish, Turn on, Undo and Bring live into staging. Set up, what is switched off, and limits: `docs/STUDIO.md`. `build-check`, `build-prompt` and `land` above are the build workflow's steps; people use the Studio.

## Files

- `src/rules.ts`: the rules of `docs/PLAN.md` section 4 as pure functions (comparison, pull merge, push guard, PDP file discovery, proofs). Tests in `src/rules.test.ts`.
- `src/shopify.ts`, `src/staging.ts`: Shopify CLI and git. `src/publish.ts`: Admin GraphQL product and page step. `src/checkout.ts`: Playwright checkout test. `src/cli.ts`: the commands.
- `src/studio-form.ts`, `src/studio.ts`: the Studio's form and store checks (shared with the Studio's API), the build prompt and what a build may land. Tests in `src/studio.test.ts`.
- `studio/`: PDP Studio. `docs/STUDIO.md`.
- `docs/PLAN.md`: what exists, what the research changed, the design, open questions for Henry. `docs/REHEARSAL.md`: what was proven on a development theme.
- `CLAUDE.md`: rules every agent working here follows.

## The staging / live rules (Kyle, 2 Dec 2026)

1. Claude is locked out of live. Skills commit to `main` of the store's theme repo, which is the draft staging theme.
2. A PDP is more than theme files. The product, its images in Files and the Kaching deal get their own publish step, last.
3. A page that is already live can be updated, but only files the builder created (`.page-clone/owned.json` in the theme repo). Nothing else is ever overwritten.
4. Live is synced into staging before every build.
5. One live theme and one staging theme per store.
6. After each push, an add-to-cart > checkout test runs on the live URL: it must land on the store's checkout, clear the cart and place no order. For wellnessplanned.com that is Shopify's own checkout (`/checkouts/...` on the store domain): Reign belongs to wellness-planned.com, a different store (SP-4676, SP-4760). Confirmed by Henry, 8 Dec 2026.
