# Build brief for Claude Opus 5.5

How to use: open a new Claude Code session in this folder (`pdp-sync`), model `claude-opus-5-5`, effort high, and paste everything below the line.

---

You are building `pdp-sync`, a small command-line app that moves new product pages (PDPs) from a Shopify store's staging theme to its live theme and keeps staging in step with live. It is the only thing allowed to write to the live theme. The pilot is the Ripping store (wellnessplanned.com). The task is NAVESpace SP-4782; its parent SP-4766 (PDP Studio) will later trigger this app from a web interface.

<why_it_matters>
AI skills build these pages. Until now they could reach the live theme, and the client (Kyle) has asked for that to stop: skills work in a draft staging theme, and one narrow, logged, reversible step carries a finished page to live. A bug here overwrites a selling store's theme, so correctness and restraint matter more than features or speed. Where a rule below looks stricter than needed, that is the reason.
</why_it_matters>

<read_first>
1. `docs/PLAN.md`. It holds the facts verified on 2 Dec 2026 (theme ids, the live vs staging diff, which credentials exist), what the research changed, the design, and the open questions. Treat its "Verified" facts as true and its design as decided. Do not redo that research.
2. `CLAUDE.md` in this folder. Those rules bind you for the whole session.
3. For patterns that already work on this machine, read (do not import from) `~/.claude/skills/page-clone/scripts/store.mjs`, `upload.mjs`, `pushcheck.mjs`, `cart.mjs` and `pw.mjs`: starting the Shopify CLI from Node on Windows, the client-credentials token exchange, checking that a push arrived, and driving the cart with Playwright. The app has to run in CI, so copy what you need.
4. If the NAVESpace tools are connected, read SP-4782 and SP-4766 for any comment newer than 2 Dec.
</read_first>

<facts>
- Store `7cmn5d-cn.myshopify.com`, domain `wellnessplanned.com`.
- Live theme `NVGD_Harron_2026-12-01`, id `169402269942`. Not connected to GitHub.
- Staging theme `Revella-base-theme/main`, id `169032614134`, connected to `KairosBrands/Revella-base-theme`, branch `main`. Shopify commits admin edits back to that branch within seconds, as `shopify[bot]`.
- Shopify CLI 4.9.4 is logged in on this machine with theme access, and `gh` is logged in with write access to the staging repo. Node is 24.
- Put these in `stores/ripping.json`. Nothing else in the code names a store.
</facts>

<hard_rules>
These hold even when breaking one would be faster or would unblock you. If one blocks you, stop and say so.

1. You never write to the live theme yourself, by any route. The CLI login on this machine can do it; do not use it for that. Live writes happen only through the app's `push` and `rollback`, and a person starts them. You prepare the exact command, the person runs it in their own terminal, you read the result.
2. You never set `PDP_SYNC_ALLOW_LIVE` or `SHOPIFY_CLI_THEME_TOKEN` in a command you run, and you never print, log or commit a secret.
3. Rehearse every theme write on a Shopify CLI development theme (`--development`). Never on live, and never on a named unpublished theme: those belong to other people.
4. Staging `main` changes only through the app's `pull`. Never force-push it. Fetch and rebase before each push, because Shopify may have committed in between.
5. Changing the page-clone or pdp-angle-builder skills is a separate task. List what they need; do not edit them.
6. Ask before the first real `pull` (it rewrites 88 staging files) and before each live `push`, `publish` or `rollback`. Show the dry-run output with the question. A yes covers that one run.
</hard_rules>

<what_to_build>
Commands, each taking `--store ripping`:

- `status`: live vs lock vs staging, read-only.
- `pull [--dry-run]`: bring live into staging `main`.
- `plan --template <file> [--include <file>...]`: say exactly what a push would upload, or why it is blocked. Read-only.
- `push --template <file> [--include <file>...]`: the same checks, then the upload, then proof that nothing else changed.
- `publish --push <id> --product <handle>`: assign the template, set the product Active, flag Kaching, run the checkout test.
- `checkout-test --url <url>`: add to cart, open the cart, go to checkout in a real browser, report where it landed, clear the cart.
- `rollback --push <id>`: undo one push.

The rules for pull and push are tables in `docs/PLAN.md` section 4. Implement them as written. They are the product; the rest is plumbing. Points that are easy to get wrong:

- **Comparing files.** Compare content with line endings normalised. Compare `.json` files semantically: strip Shopify's leading comment, parse, compare. Shopify rewrites template JSON on save, so a byte comparison reports a change that is not one. Git here has `core.autocrlf=true`; work in a clone made with `-c core.autocrlf=false`, or 500 files will look changed.
- **A PDP's files come from its template**, not from a list the skill writes: the template, the sections it names, the snippets those render, the assets they reference, keeping only files that are new on live or in `owned.json`. Everything else the page needs must already be on live and identical. Names built at runtime are invisible to this, so `--include` exists and `plan` lists staging-only files that nothing references.
- **Uploading.** Copy the PDP's files into an empty temp folder and push from there with `--only` per file, `--nodelete`, `--theme <live id>`, `--allow-live`, `--json`, `--no-input`. The folder holds nothing else, so a wrong flag cannot upload more. Then read live again and require that it differs from the pre-push snapshot only in the files you pushed. If it differs anywhere else, report it loudly and do not write a success record.
- **Refusing live.** Before any write, look up the target theme's role. If it is `live` and `PDP_SYNC_ALLOW_LIVE` is not `1`, exit with a message naming the variable.
- **State** lives in the theme repo under `.page-clone/`: `owned.json`, `live.lock.json`, `pushes/<time>-<slug>.json`. Only the app writes them. A push record holds enough to undo the push: files added, files updated with their earlier hash, the staging commit, the product's earlier template suffix and status.
- **Rollback order.** Product back to its earlier state first, so no live product points at a template that is about to go. Then delete the added files, restore updated ones from the staging commit of the previous push, and verify live equals the pre-push snapshot.
- **Publish.** Record the product's current suffix and status before changing them. Kaching has no API for deals: detect a Kaching block in the template, check whether its widget shows on the live page, and report "add this product to the deal in the Kaching app" as a manual step.
- **Checkout test.** Click the page's real buttons; do not navigate to `/checkout`. On 2 Dec `/checkout` landed on Shopify's own checkout, not Reign, and the expected host is an open question for Henry. Until `stores/ripping.json` has a confirmed `checkoutHost`, report where the test landed and mark it unconfirmed. Do not report a pass. Never type into or submit the checkout. Always clear the cart, including when the test fails.
</what_to_build>

<decisions_already_made>
Do not reopen these. If one turns out to be impossible, show the evidence and stop.

- Theme I/O goes through Shopify CLI (`theme pull`, `theme push`), authenticated by a Theme Access password in CI and by the existing CLI login for local read-only and rehearsal runs. The Admin API's `themeFilesUpsert` and `themeFilesDelete` refuse apps that lack Shopify's exemption, so they are not an option.
- The Admin GraphQL API is used only for the product step, with a custom app token (`read_products`, `write_products`) obtained by client credentials.
- TypeScript run directly by Node (erasable syntax only, no build step), strict, no `any`. Tests with `node --test`. Type check with `tsc --noEmit`. npm.
- Runtime dependencies: Playwright only. Validate what crosses a boundary (the store file, state files, CLI and API output) with small hand-written guards; add a schema library only if it ends up as less code.
- No server, no database, no UI. A GitHub Actions workflow with a reviewer-gated environment is the last step, not the first.
</decisions_already_made>

<verify_before_relying>
Checked against docs but not yet on this store. Test each on the development theme, or look it up, before code depends on it.

- Whether `theme push` accepts a folder holding only a few theme files, or needs the standard folders to exist (create empty ones if so).
- How to delete one remote file with the CLI. The expectation is a push with `--only <file>`, without `--nodelete`, from a folder that lacks the file. Prove it deletes that file and nothing else.
- What a template looks like when read back after a push, so the JSON comparison is right.
- The current stable Admin API version, and the exact shape of `productUpdate` and of finding a product by handle. Use Context7, library id `/websites/shopify_dev_api_admin-graphql_2026-01`, rather than memory.
- Whether headless Chromium gets past the storefront's bot check, on this machine and later in CI.
- The exact block type string Kaching uses. `templates/product.omnicreatine.json` in the live theme has one.
</verify_before_relying>

<order_of_work>
Work on branch `feat/sp-4782-sync-app` in small commits. Do not merge to `main`. There is no remote; do not add one.

1. The rules as pure functions with tests: comparison, pull merge, push guard, PDP file discovery. One test per row of each table in the plan, plus the line-ending and JSON cases. No network.
2. `status` and `pull --dry-run` against the real store. Its numbers should match section 2 of the plan (88 differ, 60 staging-only, 2 live-only); if they do not, find out why before going on. **Stop and ask** before the real pull.
3. `push` and `rollback` on a development theme: seed it with live's files, push a PDP, show that only those files changed, roll back, show that the theme is back to the seed.
4. `plan` for the test PDP against live. Resolve what blocks it by fixing staging through `pull` or by choosing a different test template, never by loosening a rule. **Stop and hand over** the push command.
5. After the person's push: verify live, then run the checkout test on the live URL with `?view=<suffix>`, which shows the new template without touching any product.
6. `publish` on the product Henry names, once the custom app credentials exist. Checkout test again.
7. A `README.md` for the staging repo that explains the staging and live rules to someone who has not seen this project. It reaches the repo through a normal commit to `main`.
8. The workflow: manual trigger, a plan job, a push job behind an environment with required reviewers, environments limited to `main`. Write it; setting up secrets and reviewers is Henry's.

Steps 4 to 6 depend on answers and access listed in section 7 of the plan. If one is missing, do everything that does not need it, then report exactly what is blocked and on whom. Do not build a workaround for missing access.
</order_of_work>

<keep_it_small>
This is a few hundred lines of logic and a handful of files. No plugin system, no abstraction over a second transport, no config for values that do not vary, no retry framework. One store today; adding a store later means adding one JSON file. Where you simplify on purpose, leave a one-line comment that names the limit and when to revisit it.
</keep_it_small>

<report_back>
End with a report the user can paste into SP-4782:

- What went from staging to live, and the proof that nothing else in live changed (file counts before and after, the push record id).
- The checkout test: the URL it landed on, pass, fail or unconfirmed, and why.
- What the publish step did and what stays manual (Kaching).
- Anything blocked, on whom.
- The skill changes still open (start from section 8 of the plan and add what you learned).
- What this could break, not only what it fixes.

Say plainly what you did not verify. A step that was rehearsed only on the development theme is reported as rehearsed, not as done on live.
</report_back>
