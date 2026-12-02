# Revella-base-theme: the staging theme

This repository is the **staging** copy of the store's theme. Branch `main` is connected to the unpublished theme "Revella-base-theme/main" on the Ripping store (wellnessplanned.com). It is not the live theme, and nothing here reaches shoppers by itself.

```
Claude skills  ->  this repo (main)  ->  staging theme (draft)  ->  pdp-sync  ->  live theme
                          ^                                            |
                          +------------------ pull (live wins) --------+
```

## The rules (Kyle, 2 Dec 2026)

1. **Nobody but pdp-sync writes to the live theme.** Claude skills, the theme editor and people work here, on `main`. The live theme ("NVGD_Harron_2026-12-01") is not connected to GitHub.
2. **A new product page goes live in one narrow step.** pdp-sync's `push` uploads only that page's own files to live, checks that nothing else on live changed, and logs the push so it can be undone. A person (or an approved workflow run) starts it.
3. **Live pages can be updated, but only files the builder created.** pdp-sync keeps that list in `.page-clone/owned.json`. Every other live file is never overwritten from here.
4. **Live is synced into this repo before every build** (`pdp-sync pull`). Live wins. Edits made here to shared files (layout, header, footer, cart, settings, locales, the store's own product section) are reverted by the next pull, so do not make them.
5. **One live theme and one staging theme per store.**
6. **After a push the page is checked in a real browser**: add to cart, cart, checkout (it never pays and always empties the cart).

## Building a new product page here

- Run `pdp-sync pull` first.
- Give the page its own template: `templates/product.<slug>.json` (or `templates/page.<slug>.json`). Never build into `templates/product.json`, `templates/index.json` or any template without a suffix.
- Give every new section, snippet, block and asset a name of its own (`<slug>-...`). A file that already exists on live and is not in `.page-clone/owned.json` cannot be pushed.
- Do not edit shared files. What the page needs from them goes into its own sections.
- Preview it on the staging theme. When it is ready, ask for a push of that template.

## What pdp-sync keeps here

| File | Holds |
|---|---|
| `.page-clone/live.lock.json` | The live theme at the last pull: a content hash per file. A push is refused when live has changed since. |
| `.page-clone/owned.json` | Files on live that the builder created, and the push that added each. |
| `.page-clone/pushes/<id>.json` | One record per push: who, the staging commit, files added and updated, the product before and after, the checkout test. A rollback reads it. |

Only pdp-sync writes these files. Do not edit them by hand or from a skill: when the last commit that changed them is not one of pdp-sync's, every pdp-sync command stops until a person reviews it and undoes it in a commit whose message starts with `pdp-sync fix:`. (`.page-clone/images.json` belongs to page-clone and is not checked.)

## A push is refused when

1. live changed since the last pull;
2. some other file differs between this repo and live;
3. a file on live is missing here;
4. one of the page's files is already on live and not owned;
5. one of the page's files is protected (layout, config, locales, templates without a suffix, and the store's list);
6. the template needs a file that is neither on live nor in the push.
