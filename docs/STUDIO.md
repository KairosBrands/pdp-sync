# PDP Studio

Kyle's PDP Studio front end (brand-brain `tools/pdp-builder/mock-app.html`), wired to pdp-sync. NAVESpace: SP-4766 (Studio), SP-4782 (sync app). The app is in `studio/`: a Next.js app on Vercel. The pages are React (Tailwind CSS v4, shadcn/ui on Radix); the API under `/api` is a Hono app (`studio/server/`); sign-in is Google through Auth.js.

```
Studio page ── /api ──> API (server/) ──> GitHub API
                                          ├─ reads: staging theme repo (templates, .page-clone/ records, .pdp-studio/ notes), workflow runs
                                          └─ starts: pdp-build.yml (Generate PDP), pdp-sync.yml (Publish, Turn on, Undo, Bring live into staging)
```

The API never writes to Shopify or to a repo itself. Every write is a GitHub Actions run, and every live write runs in the `pdp-sync-live` environment, which only `main` may use. An admin's click (and the confirm box) is the approval: the environment has no required reviewers.

## What works and what is switched off

| In Kyle's mock | In the Studio |
| --- | --- |
| Sign in with Google | Real: Google through Auth.js. Only emails on `TEAM` get a session (anyone else sees "not on the Studio team"); every API request checks the session and `TEAM` again. Sign out in the sidebar. |
| PDP library by market | Real: one row per page (Studio notes, push records, the theme's alternate templates once live is copied into staging, builds in progress). |
| Status | Chips as in the mock: Draft / building, Build failed, Ready to review, Publishing / Waiting for approval, On live theme, Live, Check needed. |
| URL | Staging preview (`?view=<suffix>&preview_theme_id=<staging>`), then the live theme URL, then the live product or page once turned on. |
| Checkout | The add to cart → checkout test pdp-sync runs at Turn on (Firing / Broken / Unconfirmed). |
| Ads running, "Sync now", 24h sync | Off: Meta ads are not connected, so the sync bar says "– ads running (not connected)" and the Ads running column shows a dimmed "–". "Sync now" became "Bring live into staging" (admin). Left out for now. To connect it: an admin of the store's Meta Business account gives read-only access (View performance) to the ad account; the Studio then counts, per page, the active ads whose link goes to it. |
| New PDP wizard | Real: skeleton → market + angle (warns when a page like it exists) → brief → Generate (starts `pdp-build.yml`) → live progress → staging URL. |
| Docs upload | Off (put links in the brief). |
| "Your PDP is live" + email | "Ready to review": the build lands in staging only. No email; the page shows up in the library. |
| Stores: Add store / Connect with Shopify | Off: a store is `stores/<key>.json` with a `studio` part (below). |
| Skeletons: Upload skeleton | Real (admins): from a live page link of the store (its template is found from the sections the page shows; `?view=<name>` picks one when several fit) or a template `.json` file whose sections are all in the theme. Starts `pdp-sync.yml` `skeleton`, which checks it again and commits `.pdp-studio/skeletons/<id>.json` (and, for a file, `templates/<kind>.skeleton-<id>.json`) to staging. Nothing goes to live; no deploy needed. Removing an uploaded skeleton: delete its file in staging. |
| Team: Invite by email, store checkboxes | Read-only: the team is the `TEAM` environment variable on Vercel. |
| (not in the mock) | Admin buttons per row: Publish (push to the live theme), Turn on (publish to a product or page), Undo (rollback). |

## How a page moves

1. **Generate PDP** (anyone on the team) starts `pdp-build.yml` with the form as JSON. The API picks the new template name from market + angle (`templates/product.<slug>.json` or `templates/page.<slug>.json`, never one that exists or is building) and refuses a 4th build in progress per store.
2. **pull job**: checks the request (`build-check`), then brings live into staging (rule 4).
3. **build job** (environment `pdp-build`): Claude Code runs Kyle's `pdp-angle-builder` skill on a read-only checkout of staging at the pulled commit. This job holds no Shopify credential and no token that can push. Claude may only add `<slug>-*` files and the one template; it writes a report.
4. **land job**: `land` copies only what the rules allow (`src/studio.ts` `checkLanding`: added files only, named for the page, no shared or protected paths, a valid template of at most 25 sections with defined block types), commits it to staging with notes in `.pdp-studio/<kind>.<slug>.json`, then runs `plan` to say whether it can go live. Anything else refuses the whole build.
5. **Publish** (admin) runs `pdp-sync.yml push`. **Turn on** runs `publish` with a product (from the store's list) or an existing page handle; the checkout test runs there. **Undo** runs `rollback`; it finds the product or page by its id, so one hidden, renamed or deleted by hand still undoes (a status changed by hand stays).

## Set up (one time, by a repo admin)

### GitHub (KairosBrands/pdp-sync)

- Environment **`pdp-build`**, deployment branches limited to `main`:
  - Secrets: `ANTHROPIC_API_KEY` (or `CLAUDE_CODE_OAUTH_TOKEN`), `BUILD_READ_TOKEN` (fine-grained, read-only: Contents on every store's staging repo and on `KairosBrands/brand-brain`), optional `CLAUDE_MCP_CONFIG` (MCP servers as JSON, e.g. Firecrawl; their tools are allowed by name).
  - Variables: `PDP_BUILD_MODEL` (optional), `PDP_BUILD_BUDGET_USD` (default 40, per build).
- Environment **`pdp-sync-read`** (`pdp-sync.yml` plan job, the build's pull and land jobs), deployment branches limited to `main`: secrets `SHOPIFY_CLI_THEME_TOKEN_<STORE>` (that store's Theme Access password, one per store) and `STAGING_REPO_TOKEN` (fine-grained, Contents read and write on every store's staging repo: pull and land commit there).
- Environment **`pdp-sync-live`** (Publish, Turn on, Undo), deployment branches limited to `main`, no required reviewers (PDP Studio's admin buttons are the approval; add reviewers here to get a GitHub approval step back): secrets `SHOPIFY_CLI_THEME_TOKEN_<STORE>`, `STAGING_REPO_TOKEN`, `PDP_SYNC_CLIENT_ID_<STORE>`, `PDP_SYNC_CLIENT_SECRET_<STORE>` (`docs/CONNECTOR-APP.md`).
- `<STORE>` is the store file's name in capitals: `stores/aloriaco.json` → `SHOPIFY_CLI_THEME_TOKEN_ALORIACO`, `PDP_SYNC_CLIENT_ID_ALORIACO`, `PDP_SYNC_CLIENT_SECRET_ALORIACO`. Store file names are lowercase letters, digits and `_` so they make valid secret names. A store's run never borrows another store's secret: a missing one stops the run and names the secret to add. The one exception is `ripping`, set up before there was a second store: it may keep the unsuffixed `SHOPIFY_CLI_THEME_TOKEN`, `PDP_SYNC_CLIENT_ID` and `PDP_SYNC_CLIENT_SECRET` (the `_RIPPING` names win when both exist).

### The Studio's GitHub token (`GITHUB_TOKEN`)

Fine-grained token, resource owner KairosBrands:

- `KairosBrands/pdp-sync`: Actions read and write (start workflows, read runs).
- Each store's staging repo (Ripping: `KairosBrands/Revella-base-theme`; Aloriaco: `KairosBrands/aloria-theme`): Contents read.

Nothing else. It cannot push, and it never reaches the page.

### Google sign-in (OAuth client)

In Google Cloud Console, in a project of the company's Google Workspace:

1. APIs & Services > OAuth consent screen, app name "PDP Studio". User type **Internal** if everyone on `TEAM` is in that Workspace. If the team spans Google domains (e.g. Kairos and NAVEGaid accounts), choose **External** and publish the app (it asks only for name and email, so Google needs no review); `TEAM` still decides who gets in.
2. Credentials > Create credentials > OAuth client ID > Web application. Authorized redirect URIs: `https://<studio domain>/api/auth/callback/google` (the Vercel domain, and a custom domain if there is one) and `http://localhost:3000/api/auth/callback/google` for local runs.
3. Copy the client ID and secret into `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` (below).

### Vercel

1. New project from `KairosBrands/pdp-sync`, **Root Directory `studio`** (framework Next.js is detected). Keep "Include files outside the root directory" on: the API reads `../src/studio-form.ts` and `../stores/*.json`.
2. Settings > Environment Variables, for Production (preview URLs change per deploy, so Google sign-in only works on the production domain):

| Name | Value |
| --- | --- |
| `AUTH_SECRET` | A random secret: `npx auth secret` prints one. |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | The OAuth client above. |
| `GITHUB_TOKEN` | The token above. |
| `TEAM` | The team, as JSON (below). |
| `PDP_SYNC_REPO` | Optional, default `KairosBrands/pdp-sync`. |

3. Deploy (ask first). Every push to `main` then deploys again; a store change in `stores/` needs that too, since the stores are bundled at build time.
4. Settings > Deployment Protection: keep Standard Protection (the default). It covers preview URLs only; the production domain is guarded by Google sign-in.

`TEAM` is a JSON list: `[{"email":"kyle@…","name":"Kyle","role":"admin","stores":["ripping"]},{"email":"…","name":"…","role":"member","stores":["ripping"]}]`. Admins see every store and get the Publish / Turn on / Undo / Bring live into staging buttons; members see their stores and can Generate. A Google account not on the list cannot sign in. A change to `TEAM` takes effect after a redeploy (Vercel reads variables at deploy time).

### Add someone to the login list

1. Vercel > the Studio project > Settings > Environment Variables > `TEAM` > Edit. Before the last `]`, add a comma and one entry: `{"email":"name@company.com","name":"Name","role":"member","stores":["ripping"]}` (`"admin"` for someone who may publish). Save.
2. Deployments > the latest production deployment > ⋯ > Redeploy.
3. While the Google sign-in app is in Testing mode, Google lets in only its test users: Google Cloud Console > the PDP Studio project > Google Auth Platform > Audience > Test users > Add users, and add the same email.

To remove someone, take their entry out of `TEAM` and redeploy.

Never set `DEV_USER` on Vercel. It only works under `npm run dev` on localhost anyway.

### A store in the Studio

`stores/<key>.json` gets a `studio` part (Ripping's is the example): `brand`, `checkout`, `bundles`, `products` (handles a product page can be shown on, first = default), `previewPage` (a live page that previews page templates through `?view=`), `brandBrain` (`brands/<name>` or `null`) and `skeletons` (`id`, `name`, `for`, `template`, `example`). Skeletons uploaded in the Studio live in staging (`.pdp-studio/skeletons/`) and come after these; an upload never replaces one with the same id. The Studio bundles `stores/*.json` at build time (one import per store in `studio/server/stores.ts`), so a store change needs a deploy.

Adding a store: its staging repo connected to a draft theme with Shopify's GitHub integration; a Theme Access password and a "PDP Sync" app made from that store's own admin (`docs/CONNECTOR-APP.md`); `stores/<key>.json` and its import in `studio/server/stores.ts`; the three tokens (`STAGING_REPO_TOKEN`, `BUILD_READ_TOKEN`, the Studio's `GITHUB_TOKEN`) extended to its staging repo; its `_<STORE>` secrets in `pdp-sync-read` and `pdp-sync-live`; its key in people's `stores` in `TEAM`; then a deploy.

## Run it locally

```
cd studio
npm install
cp .env.example .env.local   # GITHUB_TOKEN, TEAM, AUTH_SECRET; DEV_USER (your email, on TEAM) skips Google sign-in
npm run dev                  # http://localhost:3000 (light or dark follows the system setting)
npm test && npm run check && npm run build
```

Local runs talk to the real GitHub repos with your token: Generate and the admin buttons start real workflow runs.

## Known limits

- Images: the build writes a shot list in its report; it cannot make photos or upload to Files (no Higgsfield or store access in CI). Pages keep the skeleton's images or reuse `shopify://shop_images/` files the theme already uses.
- The build is copy and reviews on the skeleton's sections, as the skill does it; a new section is allowed only as a `<slug>-*` file.
- `product.knee-support` and `product.knee-sleeve-daily` (staging) cannot be published: they need blocks that only exist in staging's edited `oc-featured-product`, a protected shared section the pull reverts.
- Live has not been copied into staging yet (no `live.lock.json`), so the library shows only Studio pages until the first pull (any first build runs it).
- At most 3 builds in progress per store (`MAX_ACTIVE_BUILDS` in `studio/server/index.ts`), each up to `PDP_BUILD_BUDGET_USD`.
- The library reads the newest 50 runs of each workflow; older runs only matter as history and are not shown.

## Files

- `studio/server/index.ts`: the API routes (Hono), served by `studio/src/app/api/[[...route]]/route.ts`. `auth.ts`: who is asking (the Auth.js session) and the settings. `team.ts`: the `TEAM` list. `github.ts`: GitHub reads and workflow starts. `library.ts`: library rows, run steps, slugs, store files (pure, tested in `library.test.ts`). `stores.ts`: bundles `stores/*.json` (one import per store).
- `studio/src/auth.ts`: Google sign-in (Auth.js), only for `TEAM`. `src/proxy.ts`: pages without a session go to `/signin`. `src/app/`: the routes (`/`, `/new`, `/run/<id>`, `/stores`, `/skeletons`, `/team`, `/signin`).
- `studio/src/`: the pages (React), in the look of Kyle's mock. `App.tsx`: shell and navy sidebar. `Library.tsx`, `NewPdp.tsx` (wizard and run page), `Admin.tsx`. `ui.tsx`: page header, the step pills, the status chips, skeleton tiles. `components/ui/`: shadcn/ui components resized to the mock (44px buttons, 10px corners, 14px cards; add more with `npx shadcn add <name>`); `button.tsx` has an extra `make` variant, the orange used only for New PDP, Generate PDP, Publish and Copy URL. `styles.css`: the theme, the mock's colours (its orange and green one step deeper where text sits on them, for AA contrast), Poppins titles and Inter body (next/font, served by the Studio), light and dark.
- `src/studio-form.ts`: the form and store checks the CLI and the Studio's API share. `src/studio.ts`: `build-check`, `build-prompt`, `land`. `.github/workflows/pdp-build.yml`: the build.
