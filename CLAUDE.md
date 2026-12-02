# pdp-sync: rules for agents

Task: NAVESpace SP-4782 (parent SP-4766). Plan and verified facts: `docs/PLAN.md`. Build brief: `docs/IMPLEMENT-PROMPT.md`.

1. Never write to a live theme yourself: not with `shopify theme push`, not with the Shopify connector, not with any token you can reach. Live writes happen only through this app's `push` and `rollback` commands, started by a person or by the approved workflow.
2. Never set `PDP_SYNC_ALLOW_LIVE` or `SHOPIFY_CLI_THEME_TOKEN` in a command you run. When a step needs them, hand the person the one command to run and read the result afterwards.
3. Rehearse theme writes on a Shopify CLI development theme only.
4. Staging is branch `main` of the store's theme repo. It changes only through this app's `pull`, or through a skill building a PDP. Never force-push it.
5. Never print, log or commit secrets. Key names only.
6. Store facts (domains, theme ids, checkout host) live in `stores/<store>.json` and nowhere else.
7. Git: the remote is `KairosBrands/pdp-sync` (private). Work on a `feat/` branch and open a pull request to `main`; never push to `main` or merge.
