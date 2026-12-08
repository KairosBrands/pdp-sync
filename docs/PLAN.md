# PDP sync app: plan

NAVESpace SP-4782 (due 3 Dec 2026, assignees Auzan + Sofi), parent SP-4766 (PDP Studio, Henry). Pilot: Ripping store. Rollout after the pilot: Softer Step, Nativia, Revella last.

Everything under "Verified" was checked on 2 Dec 2026 from Auzan's machine. Anything not checked is marked so.

## 1. Done when

One test PDP goes from staging to live through the app, nothing else in live changed, and the checkout test passes. The result is posted in SP-4782 with what is still open for the skill changes.

## 2. Verified: what exists

| Thing | Value |
|---|---|
| Store | TREDIX, `7cmn5d-cn.myshopify.com`, primary domain `wellnessplanned.com`, plan "Shopify" (not Plus) |
| Live theme | `NVGD_Harron_2026-12-01`, id `169402269942`, role live, not connected to GitHub |
| Staging theme | `Revella-base-theme/main`, id `169032614134`, unpublished, connected to GitHub |
| Staging repo | `KairosBrands/Revella-base-theme`, private, default branch `main`. Auzan (`AuZanPs`) has ADMIN. Shopify writes admin edits back as `shopify[bot]` commits |
| Other themes on the store | 6 more unpublished themes and one CLI development theme. Not part of this app |
| Staging-only PDP work | `templates/product.knee-support.json`, `templates/product.knee-sleeve-daily.json`, `templates/page.knee-sleeve-reasons.json` (SP-4765), 51 `sections/oc-*.liquid`, 4 snippets, `assets/pc-motion.css/js` |
| Live storefront | PDP `https://wellnessplanned.com/products/tredix` (28 variants). Upcart is on the page. No Kaching element on the page |
| Tools on Auzan's machine | Node 24.21, git 2.51, Shopify CLI 4.9.4 (logged in, theme access on the store), `gh` 2.100 (scopes `repo`, `workflow`) |
| Skills | `~/.claude/skills/page-clone` (Auzan's, v5.x, not yet in the KairosBrands org). `pdp-angle-builder` in `KairosBrands/brand-brain/.claude/skills` (Kyle's, Auzan has READ) |
| Handoff for PDP Studio | `KairosBrands/brand-brain/tools/pdp-builder/DEV-HANDOFF.md` |

### Live vs staging today (line endings normalised)

- 520 files in live, 578 in staging, 430 identical.
- 60 files only in staging: the unpushed PDP work listed above.
- 2 files only in live: `assets/oc-montserrat-400.woff2`, `assets/oc-montserrat-700.woff2`.
- 88 files differ: 51 locales, 21 templates (`index.json`, `product.json`, `cart.json`, `page.json`, `page.contact.json`, `page.track-order.json`, `collection.json`, `search.json`, `404.json`, `article.json`, `blog.json`, `list-collections.json`, `password.json`, `gift_card.liquid`, 7 under `customers/`), 8 sections (`oc-featured-product.liquid` with 2,248 changed lines, `header.liquid`, `footer.liquid`, `header-group.json`, `bio-footer-group.json`, `main-cart-items.liquid`, `main-cart-footer.liquid`, `main-password-header.liquid`), 3 snippets (`cart-drawer.liquid`, `meta-tags.liquid`, `oc-ref-icon.liquid`), `layout/theme.liquid`, `layout/password.liquid`, `assets/oc.js`, `config/settings_data.json`, `config/settings_schema.json`.

The first pull replaces those 88 staging files with live's and adds the 2 fonts. The staging versions stay in git history.

## 3. What the research changed

1. **Apps cannot write theme files through the Admin API without an exemption from Shopify.** `themeFilesUpsert` and `themeFilesDelete` answer ACCESS_DENIED for an app with `write_themes` unless Shopify approved an exemption for it. This is in Shopify's docs and holds on a developer's own store too. Reading theme files is not restricted the same way. The supported route that needs no exemption is Shopify CLI (`shopify theme push`) with a Theme Access password, which talks to the same Admin API. The app uses that. An exemption can be requested later if PDP Studio needs a pure server-side path; approval is not guaranteed and takes time.
2. **Reign checkout was not seen on the pilot store.** With one item in the cart, `https://wellnessplanned.com/checkout` landed on Shopify's own checkout (`wellnessplanned.com/checkouts/cn/...`). The PDP loads no Reign or Phoenix script. SP-4676 connected Reign to `wellness-planned.com`, a different shop. Either Reign routes through the Upcart checkout button, or it is not connected here. The checkout test cannot be called a pass until Henry names the host it must land on.
   Update 2 Dec: SP-4760 branded this store's checkout in Settings > Checkout, so it is Shopify's own checkout; Reign (SP-4676) is on `wellness-planned.com`. `stores/ripping.json` now has `checkoutHost: wellnessplanned.com`, and a pass needs Shopify's `/checkouts/` path on that host (a cart or product page on the same host fails). Confirmed by Henry, 8 Dec 2026.
3. **Kaching has no API for adding a product to a deal.** Its developer docs cover showing the widget only (Liquid and React). On the pilot's live theme Kaching is not in the app embeds; only four older Revella templates name a Kaching block. So "flag the Kaching deal" can only mean: detect whether the PDP uses a Kaching block, check whether the widget shows on the live page, and report "add this product to deal X in the Kaching app" as a manual step.
4. **The skills edit shared theme files today.** Of the 88 differing files, several are skill edits in staging: the shared product section, `layout/theme.liquid`, the header, the cart drawer, `assets/oc.js`, the settings schema, the English locale, and `index.json` / `product.json` (page-clone builds there and mirrors by default). The first pull reverts them, and the push rule would block them anyway. Section 8 lists what the skills must change.
5. **Line endings.** Git on this machine has `core.autocrlf=true`. A plain clone compared with a CLI pull showed 513 of 520 files as different; with line endings normalised it is 88. The app must compare normalised content and work in a clone that does not convert line endings.
6. **JSON templates come back rewritten.** Shopify adds a comment header to template JSON and may reserialise it. A byte comparison of a pushed template with the same file read back from live is expected to differ. JSON files need a semantic comparison (strip the header, parse, compare). Not yet tested on this store.
7. **The storefront has a bot check.** A plain HTTP request to the store got a "Verifying your connection" page. A real browser passes. The checkout test must run in a real browser (Playwright), and may be challenged from a datacentre IP.

## 4. Design

### Shape

A small Node command-line app in its own repo (this one). No server. Node 22.18+ runs TypeScript directly, so there is no build step; the only runtime dependency is Playwright, for the checkout test.

It runs in two places:

- **Locally**, for read-only commands and for rehearsals against a CLI development theme.
- **In GitHub Actions**, for anything that writes to live, behind a GitHub Environment that needs a named reviewer. The live credential exists only as that environment's secret, so no Claude session ever holds it. PDP Studio's "Publish" button (SP-4766) later triggers the same workflow. This is what makes rule 1 true rather than a promise.

For the pilot, if the workflow is not set up in time, a person runs the one push command in their own terminal with the token in their own shell. The app refuses to write to a live-role theme unless `PDP_SYNC_ALLOW_LIVE=1` is set for that command.

### Credentials the app needs (its own, not Claude's)

| Credential | For | Who creates it |
|---|---|---|
| Theme Access password (`SHOPIFY_CLI_THEME_TOKEN`) | Reading and writing theme files through Shopify CLI. It covers every theme on the store; Shopify has no per-theme scope | Henry, in the Theme Access app on the store |
| Connector app "PDP Sync" with `read_products`, `write_products`, `read_online_store_pages`, `write_online_store_pages`, `read_files`, `write_files`, no theme scopes | Assign the template, set the product Active or the page published; images in Files for PDP Studio | A new app (Sofi, 2 Dec), made in the Dev Dashboard opened from the store's own admin so client credentials work: `docs/CONNECTOR-APP.md` |
| A way for the workflow to push to the staging repo's `main` | `pull` commits | Henry (repo or org setting) |

### State, kept in the theme repo under `.page-clone/`

| File | Written by | Holds |
|---|---|---|
| `owned.json` | the app only | Files on live that the builder created: path, the push that added it, date |
| `live.lock.json` | the app only | Snapshot of live at the last pull: theme id, time, a content hash per file |
| `pushes/<time>-<slug>.json` | the app only | One record per push: who, staging commit, files added and updated with hashes, product state before and after, checkout result. Rollback reads it |

Store facts (domains, theme ids, expected checkout host, paths that may never be pushed) live in this repo at `stores/<store>.json`, where skills cannot change them.

### Commands

| Command | Writes to | What it does |
|---|---|---|
| `status` | nothing | Live vs lock vs staging, in three lines |
| `pull [--dry-run]` | staging `main` | Rule below. Commits "Sync live into staging", never force-pushes |
| `plan --template <file>` | nothing | Works out the PDP's files and says exactly what a push would do, or why it is blocked |
| `push --template <file>` | live | Same checks, then uploads. Verifies live afterwards. Writes the push record and `owned.json` |
| `publish --push <id> --handle <handle>` | product or page | Template suffix, product Active or page published, Kaching flag, checkout test |
| `checkout-test --url <url>` | nothing | Add to cart > cart > checkout in a real browser, then clears the cart |
| `rollback --push <id>` | live, product or page | Product or page back to its earlier state, added files deleted, updated files restored |

The files of a PDP are worked out from its template rather than declared by the skill: the template, the section files it names, the snippets those render and the assets they reference, limited to files that are new or owned. Anything else it needs must already be on live, unchanged. This keeps the skill change small (unique names, no shared edits) and removes a manifest the skill could get wrong. Ceiling: names built at runtime are not seen, so `--include <file>` adds a file by hand and `plan` lists staging-only files nothing references.

### Pull rule (three-way, the lock is the base)

| Live vs base | Staging vs base | Result |
|---|---|---|
| changed | same | take live |
| changed | changed | take live, report the staging change that was dropped |
| same | changed, file is owned | keep staging (an edit to a builder file, not pushed yet) |
| same | changed, file is not owned | take live, report it as a shared-file edit that was reverted |
| deleted on live | any | delete in staging, drop from `owned.json`, report |
| not on live, never in base | exists | keep (a new PDP file, not pushed yet) |

First run, no lock: every file on both sides takes live's version, staging-only files stay.

### Push rule

Upload only the PDP's files, and only if each is new on live or listed in `owned.json`. Block the whole push, with the list of files, when:

1. Live differs from the lock (live changed since the last pull).
2. A file that is not owned and not new differs between staging and live (some other file would change).
3. A file on live is missing in staging (it would read as a delete).
4. One of the PDP's files exists on live and is not owned.
5. One of the PDP's files matches a protected path (`layout/`, `config/`, `locales/`, templates without a suffix, and whatever `stores/<store>.json` adds).
6. The template needs a section, snippet or asset that is neither on live nor in the push.

How it uploads: the PDP's files are copied into an empty temp folder and pushed from there with `--only` per file, `--nodelete`, the live theme id and `--allow-live`. The temp folder holds nothing else, so nothing else can be uploaded even if a flag were wrong. Afterwards the app reads live again and requires that the only differences from the pre-push snapshot are the files it pushed.

### Publish, test, rollback

- Publish: `productUpdate` with the template suffix and status ACTIVE (product template), or `pageUpdate` with the suffix and published (page template; the page must exist, made hidden in admin), after recording the earlier suffix and status. If the product is not on the Online Store channel, report it. Kaching: flag as in 3.3.
- Checkout test: on the live URL, click the page's add to cart (a page without one, such as an advertorial: follow its own first link to a product first), open the cart, click checkout, read where it lands, compare with the store's expected host, clear the cart. It never types into or submits the checkout.
- Rollback order: product back first (so no live product points at a template about to disappear), then delete the added files, then restore updated files from the staging commit of the previous push, then verify live equals the pre-push snapshot.
- Added after review (2 Dec): rollback refuses while another live file still names a file it would delete (a later PDP that reused it); push refuses to add a file a live file already names; the push record is committed before the upload and records what landed with the hash it landed with; the product step is safe to run again.

## 5. Which Claude connections can write themes today (item 7)

| Connection | Can it write to the live theme? | Evidence | Suggested action |
|---|---|---|---|
| Shopify CLI login on Auzan's machine (staff account, made admin by Henry on 1 Dec) | **Yes, every theme including live.** Any Claude Code session on that machine can run `shopify theme push --live` | `shopify theme list` answers for the store; a CLI development theme exists | Remove the Themes permission from that account, or keep it and rely on the rule. Without it page-clone's `devcheck` and `shopify theme dev` stop and it falls back to its GitHub-sync checks |
| claude.ai Shopify connector (`theme_bash`, `theme_commit`, `theme_publish`, `graphql_mutation`) | **Yes wherever it is signed in to the store, including publishing a theme.** Not signed in in Auzan's session. `pdp-angle-builder` is written around it, so Kyle's sessions have used it | The tools exist in the session; the skill text | Henry checks the connector on each account that uses it (Kyle, Henry) and removes it from the store or drops its theme access. It cannot be limited to one theme |
| Custom app "Claude Image Uploader" (client id and secret in Auzan's environment) | No. Scopes are `read_files`, `write_files` only | `currentAppInstallation.accessScopes` | Keep |
| GitHub, Auzan's `gh` token, ADMIN on the staging repo | Staging only. Live is not connected to GitHub | `gh repo view` | This is the intended path. Lower to Write once workflow secrets exist |
| Theme Access passwords already issued | Not visible from here | none | Henry: Theme Access app > Passwords. Delete any issued to developer machines; issue one for the sync app only |
| Other custom apps with `write_themes` | Not visible from here | none | Henry: Settings > Apps > Develop apps and the Dev Dashboard |

## 6. Order of work

1. Core rules as pure functions with tests: comparison (line endings, JSON), pull merge, push guard, PDP file discovery.
2. `status` and `pull --dry-run` against the real store. Review the output, then the first real pull.
3. `push` and `rollback` rehearsed end to end on a CLI development theme, including the delete.
4. Pilot: `plan`, then `push` of the test PDP to live with a person starting it. Verify live. Checkout test on the live URL with `?view=<suffix>`, which shows the new template without touching any product.
5. `publish` on the product Henry names, checkout test again, record.
6. README in the staging repo, the workflow, the result post for SP-4782.

Status, 2 Dec end of day: 1 and 3 done (3 on CLI 4.9.4), 2 done as dry runs only. The rest waits for Henry's answers (section 7) on 3 Dec.

Status, 4 Dec: Henry OK'd copying live into staging (question 3). PDP Studio added on top (`docs/STUDIO.md`): Kyle's front end in `studio/`, Generate PDP through `pdp-build.yml` (Claude builds on a read-only checkout, `land` keeps only new files named for the page), Publish / Turn on / Undo through `pdp-sync.yml`. Not yet run for real: the first pull, the first build, the Worker deploy (Access, TEAM, token).

Versions checked on 2 Dec (Context7, npm, GitHub): Admin API `2026-10` is the latest stable; Playwright `1.65.2`; `actions/checkout` and `actions/setup-node` `v7`; TypeScript `7.0.2`; Node 24 with `@types/node` 24. Shopify CLI is at `5.1.0`, and 5.x changed its `--json` output (`theme list` gives `{"themes": [...]}` with ids as strings; `theme push` gives `status` and `issues` with absolute paths, and exits non-zero when every file fails). The app reads both 4.x and 5.x output; the workflow stays on the rehearsed 4.9.4 until a development-theme rehearsal on 5.1.0 passes.

## 7. Open questions for Henry

1. Checkout: which host must the test land on for wellnessplanned.com, and is Reign connected to this store at all? (3.2) Answered from SP-4760 and SP-4676 on 2 Dec: Shopify's checkout on wellnessplanned.com. Confirmed by Henry, 8 Dec 2026.
2. Access: a Theme Access password for the sync app, and a custom app with `write_products`. Who creates them?
3. First pull: it replaces 88 staging files with live's, including `index.json`, `product.json` and the shared product section. OK to run?
4. Test PDP: which template and which product? `product.knee-support` and `product.knee-sleeve-daily` cannot go live: their blocks exist only in staging's edited `sections/oc-featured-product.liquid`, a shared section the pull reverts (rule 6). Suggested pilot: `page.knee-sleeve-reasons` (READY, 14 new files), checked through any live page with `?view=knee-sleeve-reasons`, then published to a hidden page `knee-sleeve-reasons` made in admin (none exists on live on 2 Dec).
5. Kaching: is "flag" report-only, as in 3.3?
6. Who approves live pushes? (The repo now lives at `KairosBrands/pdp-sync`, private, created 2 Dec.)
7. Which theme-write connections in section 5 get removed, given the effect on page-clone's local checks?
8. Should we request Shopify's theme-file exemption now for PDP Studio later?
9. A product (or page) already assigned to a template suffix switches to that template the moment the push lands it, before publish and the checkout test. `plan` could refuse when an Active product or a published page has the suffix, through the connector app (`read_products`, `read_online_store_pages`). Not built yet: the app does not exist.

## 8. Still open for the skill changes

Both skills:

- Commit to `main` of the staging repo only. Run `pull` before every build.
- Every PDP gets its own template (`product.<slug>.json` or `page.<slug>.json`) and its own file names. Never build into `index.json`, `product.json` or any file that exists on live.
- No edits to shared files: layout, config, locales, header, footer, cart, the store's product section. What a PDP needs from them goes into its own sections.

page-clone:

- Default mode builds in `index.json` and mirrors to `product.json`. That has to become "always a new alternate template".
- It edits the store's product section for the buy box. It needs a per-PDP copy instead.
- Shared helpers (`pc-motion.*`, `<prefix>-icon-set`, `<prefix>-lucide-icon`, `cart-look`) are shared between PDPs. Once one PDP is live, a later build that changes them changes that live page on its next push. They need versioned or per-PDP names.
- The cart restyle, `theme.mjs locale`, the checkout look and `restyle the store` all touch shared files or store settings. Off for builder runs.
- "Push to the live branch" in its text means the published GitHub theme. With live disconnected from GitHub it now always means staging; the wording and the checks around it need updating.
- Move the skill into the KairosBrands org (SP-4766 item 3).

pdp-angle-builder:

- It edits a draft theme through the Shopify connector (`theme_bash`, `theme_commit`). It has to commit to the staging repo instead, so the connector's theme access can go.
- Its hand-off ("Kyle pastes the JSON into live, sets the product Active") is replaced by `push` and `publish`.
- It keeps the product in Draft until the template is live. `publish` now does that step, in that order.
- Image names in Files are already per PDP (`<slug>-<slot>`). Keep that.

Learned 2 Dec:

- `page.knee-sleeve-reasons` links its 3 buttons to `/products/tredix?view=knee-sleeve-daily`, a template that is not on live. Live then shows tredix's default template (checked read-only on 2 Dec), so the buttons work but not as designed. An advertorial should link to a template that is already live, or its product PDP goes first.
- A product PDP must not need blocks that only exist in an edited shared section (`oc-featured-product`): it needs its own product section.
