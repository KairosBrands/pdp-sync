# pdp-sync

Moves new product pages (PDPs) from a store's staging theme to its live theme, and keeps staging in step with live. It is the only thing allowed to write to a live theme. Pilot: the Ripping store (wellnessplanned.com). NAVESpace: SP-4782, parent SP-4766 (PDP Studio).

```
Claude skills  ->  GitHub (main)  ->  staging theme (draft)  ->  pdp-sync  ->  live theme
                         ^                                           |
                         +----------------- pull (live wins) --------+
```

## Status

Planning done, nothing built yet. Branch `feat/sp-4782-sync-app`.

- `docs/PLAN.md`: what exists today, what the research changed, the design, open questions for Henry.
- `docs/IMPLEMENT-PROMPT.md`: the brief to paste into a new Claude Opus 5.5 session opened in this folder.
- `CLAUDE.md`: rules every agent working here follows.

## The staging / live rules (Kyle, 2 Dec 2026)

1. Claude is locked out of live. Skills commit to `main` of the store's theme repo, which is the draft staging theme.
2. A PDP is more than theme files. The product, its images in Files and the Kaching deal get their own publish step, last.
3. A page that is already live can be updated, but only files the builder created (`.page-clone/owned.json` in the theme repo). Nothing else is ever overwritten.
4. Live is synced into staging before every build.
5. One live theme and one staging theme per store.
6. After each push, an add-to-cart > checkout test runs on the live URL: it must land on the Reign checkout, clear the cart and place no order.
