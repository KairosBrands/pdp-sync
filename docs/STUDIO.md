# PDP Studio

Kyle's PDP Studio front end (brand-brain `tools/pdp-builder/mock-app.html`), wired to pdp-sync. NAVESpace: SP-4766 (Studio), SP-4782 (sync app). The app is in `studio/`: a Cloudflare Worker (Hono API) that serves a React page (Vite, Tailwind CSS v4, shadcn/ui on Radix).

```
Studio page ── /api ──> Worker ──> GitHub API
                                     ├─ reads: staging theme repo (templates, .page-clone/ records, .pdp-studio/ notes), workflow runs
                                     └─ starts: pdp-build.yml (Generate PDP), pdp-sync.yml (Publish, Turn on, Undo, Bring live into staging)
```

The Worker never writes to Shopify or to a repo itself. Every write is a GitHub Actions run, and every live write still waits for a reviewer of the `pdp-sync-live` environment in GitHub.

## What works and what is switched off

| In Kyle's mock | In the Studio |
| --- | --- |
| Sign in with Google | Cloudflare Access (company Google accounts) in front of the Worker; the Worker checks Access's signature itself. Sign out = `/cdn-cgi/access/logout`. |
| PDP library by market | Real: one row per page (Studio notes, push records, the theme's alternate templates once live is copied into staging, builds in progress). |
| Status | Chips as in the mock: Draft / building, Build failed, Ready to review, Publishing / Waiting for approval, On live theme, Live, Check needed. |
| URL | Staging preview (`?view=<suffix>&preview_theme_id=<staging>`), then the live theme URL, then the live product or page once turned on. |
| Checkout | The add to cart → checkout test pdp-sync runs at Turn on (Firing / Broken / Unconfirmed). |
| Ads running, "Sync now", 24h sync | Off: Meta ads are not connected, so the sync bar says "– ads running (not connected)" and the Ads running column shows a dimmed "–". "Sync now" became "Bring live into staging" (admin). |
| New PDP wizard | Real: skeleton → market + angle (warns when a page like it exists) → brief → Generate (starts `pdp-build.yml`) → live progress → staging URL. |
| Docs upload | Off (put links in the brief). |
| "Your PDP is live" + email | "Ready to review": the build lands in staging only. No email; the page shows up in the library. |
| Stores: Add store / Connect with Shopify | Off: a store is `stores/<key>.json` with a `studio` part (below). |
| Skeletons: Upload skeleton | Off: skeletons are listed in `stores/<key>.json`; the preview lists the template's sections from staging. |
| Team: Invite by email, store checkboxes | Read-only: the team is the Worker's `TEAM` secret. |
| (not in the mock) | Admin buttons per row: Publish (push to the live theme), Turn on (publish to a product or page), Undo (rollback). |

## How a page moves

1. **Generate PDP** (anyone on the team) starts `pdp-build.yml` with the form as JSON. The Worker picks the new template name from market + angle (`templates/product.<slug>.json` or `templates/page.<slug>.json`, never one that exists or is building) and refuses a 4th build in progress per store.
2. **pull job**: checks the request (`build-check`), then brings live into staging (rule 4).
3. **build job** (environment `pdp-build`): Claude Code runs Kyle's `pdp-angle-builder` skill on a read-only checkout of staging at the pulled commit. This job holds no Shopify credential and no token that can push. Claude may only add `<slug>-*` files and the one template; it writes a report.
4. **land job**: `land` copies only what the rules allow (`src/studio.ts` `checkLanding`: added files only, named for the page, no shared or protected paths, a valid template of at most 25 sections with defined block types), commits it to staging with notes in `.pdp-studio/<kind>.<slug>.json`, then runs `plan` to say whether it can go live. Anything else refuses the whole build.
5. **Publish** (admin) runs `pdp-sync.yml push`. **Turn on** runs `publish` with a product (from the store's list) or an existing page handle; the checkout test runs there. **Undo** runs `rollback`. Each waits for a `pdp-sync-live` reviewer.

## Set up (one time, by a repo admin)

### GitHub (KairosBrands/pdp-sync)

- Environment **`pdp-build`**, deployment branches limited to `main`:
  - Secrets: `ANTHROPIC_API_KEY` (or `CLAUDE_CODE_OAUTH_TOKEN`), `BUILD_READ_TOKEN` (fine-grained, read-only: Contents on the staging repo and on `KairosBrands/brand-brain`), optional `CLAUDE_MCP_CONFIG` (MCP servers as JSON, e.g. Firecrawl; their tools are allowed by name).
  - Variables: `PDP_BUILD_MODEL` (optional), `PDP_BUILD_BUDGET_USD` (default 40, per build).
- `pdp-sync-read` and `pdp-sync-live` as already set for `pdp-sync.yml`. The build's pull and land jobs use `pdp-sync-read`.

### The Worker's GitHub token (`GITHUB_TOKEN` secret)

Fine-grained token, resource owner KairosBrands:

- `KairosBrands/pdp-sync`: Actions read and write (start workflows, read runs).
- Each store's staging repo (Ripping: `KairosBrands/Revella-base-theme`): Contents read.

Nothing else. It cannot push, and it never reaches the page.

### Cloudflare

1. Deploy (ask first): `cd studio && npm install && npm run deploy`. Worker name `pdp-studio`.
2. Zero Trust > Access > Applications > Self-hosted: the Worker's hostname (its workers.dev name or a custom domain), Google as the login method, a policy allowing the company's Google accounts. Copy the application's AUD tag.
3. In `studio/wrangler.jsonc` set `ACCESS_TEAM_DOMAIN` (`https://<team>.cloudflareaccess.com`) and `ACCESS_AUD`, then deploy again. Until both are set, every request is refused.
4. Secrets: `npx wrangler secret put GITHUB_TOKEN`, `npx wrangler secret put TEAM`.

`TEAM` is a JSON list: `[{"email":"kyle@…","name":"Kyle","role":"admin","stores":["ripping"]},{"email":"…","name":"…","role":"member","stores":["ripping"]}]`. Admins see every store and get the Publish / Turn on / Undo / Bring live into staging buttons; members see their stores and can Generate. Anyone signed in but not on the list gets "Ask Kyle for access".

Never set `DEV_USER` on the deployed Worker. It only works on localhost anyway.

### A store in the Studio

`stores/<key>.json` gets a `studio` part (Ripping's is the example): `brand`, `checkout`, `bundles`, `products` (handles a product page can be shown on, first = default), `previewPage` (a live page that previews page templates through `?view=`), `brandBrain` (`brands/<name>` or `null`) and `skeletons` (`id`, `name`, `for`, `template`, `example`). The Worker bundles `stores/*.json` at build time, so a store change needs a deploy.

## Run it locally

```
cd studio
npm install
cp .dev.vars.example .dev.vars   # GITHUB_TOKEN, TEAM, DEV_USER (your email, on TEAM)
npm run dev                      # http://localhost:5173 (light or dark follows the system setting)
npm test && npm run check && npm run build
```

Local runs talk to the real GitHub repos with your token: Generate and the admin buttons start real workflow runs.

## Known limits

- Images: the build writes a shot list in its report; it cannot make photos or upload to Files (no Higgsfield or store access in CI). Pages keep the skeleton's images or reuse `shopify://shop_images/` files the theme already uses.
- The build is copy and reviews on the skeleton's sections, as the skill does it; a new section is allowed only as a `<slug>-*` file.
- `product.knee-support` and `product.knee-sleeve-daily` (staging) cannot be published: they need blocks that only exist in staging's edited `oc-featured-product`, a protected shared section the pull reverts.
- Live has not been copied into staging yet (no `live.lock.json`), so the library shows only Studio pages until the first pull (any first build runs it).
- At most 3 builds in progress per store (`MAX_ACTIVE_BUILDS` in `studio/worker/index.ts`), each up to `PDP_BUILD_BUDGET_USD`.
- The library reads the newest 50 runs of each workflow; older runs only matter as history and are not shown.

## Files

- `studio/worker/index.ts`: the API routes. `auth.ts`: Access check and TEAM. `github.ts`: GitHub reads and workflow starts. `library.ts`: library rows, run steps, slugs, store files (pure, tested in `library.test.ts`). `stores.ts`: bundles `stores/*.json`.
- `studio/src/`: the page (React), in the look of Kyle's mock. `App.tsx`: shell and navy sidebar. `Library.tsx`, `NewPdp.tsx` (wizard and run page), `Admin.tsx`. `ui.tsx`: page header, the step pills, the status chips, skeleton tiles. `components/ui/`: shadcn/ui components resized to the mock (44px buttons, 10px corners, 14px cards; add more with `npx shadcn add <name>`); `button.tsx` has an extra `make` variant, the orange used only for New PDP, Generate PDP, Publish and Copy URL. `styles.css`: the theme, the mock's colours (its orange and green one step deeper where text sits on them, for AA contrast), Poppins titles and Inter body (bundled, no font requests), light and dark.
- `src/studio-form.ts`: the form and store checks the CLI and the Worker share. `src/studio.ts`: `build-check`, `build-prompt`, `land`. `.github/workflows/pdp-build.yml`: the build.
