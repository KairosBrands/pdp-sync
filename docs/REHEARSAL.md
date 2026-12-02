# Rehearsal, 2 Dec 2026

Everything here ran against a Shopify CLI development theme, never the live theme: `pdp-sync-rehearsal`, id `169442279670`, role `development`, created with `shopify theme push --development --development-context pdp-sync-rehearsal` from a copy of live. Staging was a local bare copy of `KairosBrands/Revella-base-theme` at `a65532a` (`work/rehearsal-origin.git`), so no commit reached GitHub. The rehearsal store file is `work/rehearsal.json` (not committed: it names a throwaway theme).

## What the CLI does (verify_before_relying)

| Question | Answer, as observed |
|---|---|
| Does `theme push` take a folder holding only a few files? | No. Without the standard folders CLI 4.9.4 aborts: "This command must run from a theme directory when user input is unavailable." With the eight standard folders present and empty it pushes only the `--only` files. The app always creates them. |
| How is one remote file deleted? | `theme push --only <file>` without `--nodelete`, from a folder of empty standard folders. Proven: a full read before and after showed exactly that one file removed, the other 520 unchanged. |
| What does a template look like read back? | Shopify adds its "IMPORTANT: The contents of this file are auto-generated" comment header and re-indents. Compact JSON pushed, header plus 2-space JSON read back: byte-different, equal under the app's JSON comparison. |
| Does a whole theme survive a push and read back? | Yes: live pushed to the development theme and read back, 520 files, 0 differences under the app's comparison. |
| Admin API version and shapes | 2026-10 is the latest stable (shopify.dev versioning page). `productByIdentifier(identifier: { handle })` and `productUpdate(product: ProductUpdateInput!)` with `templateSuffix` and `status`. Not run: no app credentials yet. |
| Headless Chromium and the bot check | Passed on this machine: `checkout-test` on `https://wellnessplanned.com/products/tredix` clicked add to cart and the cart's checkout button, landed on `wellnessplanned.com/checkouts/cn/<token>/en-us` (Shopify checkout), cart cleared. Not yet tried from a CI runner. |
| Kaching block type | Not found on this store. No theme file (staging or live) holds a Kaching app block; `product.omnicreatine.json` and three older templates only link to one (`#shopify-block-..._kaching_bundles_app_block_...`). The app flags any template value naming Kaching. |

## Push and rollback, end to end (development theme, local staging copy)

Logs: `work/rehearsal-1.log` to `work/rehearsal-6.log` (not committed).

| Step | Result |
|---|---|
| `pull` (first, no lock) into the staging copy | 20 files from live (18 + 2 fonts), 60 staging-only kept, lock = 520 files. `status` after: 520 identical, 0 differ |
| `push` `product.knee-support` (before the schema check existed) | 16 of 17 files landed; Shopify refused the template: "Invalid value for type in block 'person_20'. Type must be defined in schema." Reported **NOT VERIFIED**, lock not moved, the next push blocked on rule 1. Rollback removed the 16, live equal to the pre-push snapshot |
| Cause | The template uses 17 block types (`person`, `check`, `trust`, ...) that exist only in staging's edited `sections/oc-featured-product.liquid`; live's copy does not define them. The pull (live wins) reverts that shared section, so the PDP cannot go live without it, and the rules forbid pushing it. `product.knee-sleeve-daily` has the same problem (7 blocks). `plan` now blocks this under rule 6 before any upload |
| `plan` `page.knee-sleeve-reasons` | READY: 14 new files, nothing needed from live |
| `push` `page.knee-sleeve-reasons` | 14 uploaded, live 520 -> 534, **VERIFIED** (differs from the pre-push snapshot only in the 14) |
| A skill commit edits one owned file (`sections/oc-closing-offer.liquid`), `push` again | 1 update, **VERIFIED**; restore point found in staging history |
| `rollback` of the first push while a later push changed one of its files | **BLOCKED**: "changed on live after this push (roll back the later push first)" |
| A forged record committed to staging naming `layout/theme.liquid` | **BLOCKED**: not in owned.json as added by that push; protected path |
| `rollback --dry-run`, then `rollback` of the update push | restored 1, **VERIFIED**, live equals that push's pre-push snapshot |
| `rollback` of the first push | removed 14, **VERIFIED**, live equals the pre-push snapshot (the seed): 520 files, 0 differ, owned 0 |
| A skill commit edits a shared file (`sections/header.liquid`) | `plan` **BLOCKED** rule 2; `pull --dry-run` lists it as "REVERTING a staging edit to a shared file"; `pull` reverts it |
| `push --store ripping` without `PDP_SYNC_ALLOW_LIVE` | refused before any work: "theme 169402269942 "NVGD_Harron_2026-12-01" is the live theme. Writing to it needs PDP_SYNC_ALLOW_LIVE=1 ..." |

### After the independent review (log `work/rehearsal-6.log`)

| Step | Result |
|---|---|
| `push` `page.knee-sleeve-reasons` | staging got `pdp-sync push <id>: started` (record and owned entries) before the upload, then the final record; 14 files, **VERIFIED** |
| A skill commit deletes an owned snippet (`snippets/oc-lucide-icon.liquid`), `pull` | "take live, RESTORING a builder file deleted in staging"; it comes back, so pushes are not blocked by rule 3 |
| A skill commit lists `assets/base.css` in `owned.json` | every command stops: ".page-clone/ state was last changed by commit ... skill: list base.css as owned, not by pdp-sync". After a `pdp-sync fix:` revert commit, `status` runs again |
| `push --at <a commit that is not staging's HEAD>` | refused: "staging moved since the reviewed plan" |
| A second PDP (`page.rehearsal-b`) reuses a section of the first, `push` | 1 new file, 2 owned and identical (not uploaded), **VERIFIED** |
| `rollback --dry-run` of the first push | **BLOCKED**: "sections/oc-closing-offer.liquid: named by templates/page.rehearsal-b.json on live, which would break" |
| `rollback` of the second, then of the first | removed 1, then 14, both **VERIFIED**; the development theme back at the seed (520 files, owned 0, equal to the lock) |

Not rehearsed: `publish` and the product step of `rollback` (no app credentials), anything on the live theme, the GitHub Actions workflow.

The development theme `pdp-sync-rehearsal` is left in place, back at the seed, for later rehearsals; Shopify removes development themes after a period without use.

## Counts against docs/PLAN.md section 2 (real store, read-only)

`status --store ripping`: live 520 files, staging 578; compared as plain text with line endings normalised (the plan's method) **88 differ, 60 staging-only, 2 live-only**, as in the plan. Compared the app's way (JSON parsed) only **18** differ: the other 70 (51 locales, 18 templates, `bio-footer-group.json`) differ only by Shopify's comment header and whitespace, checked also without the empty-key rule. So the first pull changes 20 staging files (18 + the 2 fonts), not 88.
