# Tumbass Staging & CI Handover Report

Last verified: 17 December 2026 (~14:43 WIB).

## 1. Staging Infrastructure (Live & Isolated)

- **Supabase Staging (`ap-southeast-1`)**: Project `tumbass-staging`, ref `oucgqhnvrwduuqvdvkbn` (production project `AskaraJuara` / `ardffoqsmtepowpjbwsm` untouched).
- **Backend Cloud Run (`asia-southeast3`)**: Service `tumbass-api-staging` at `https://tumbass-api-staging-ypkvbyuzga-eu.a.run.app`, revision `tumbass-api-staging-00004-csx`, source SHA `2274647277bd03146adb5f7a51f07db7e6a2877c`.
- **Frontend Vercel (`prj_RBen55GK3r2VUxgbgCNKYQxDQbkx`)**: Project `tumbass-staging-frontend`, source SHA `e81262a3ce5129b59999e21c92d057f07d2b602b`, serving one Vite/React build across:
  - Public: `https://staging.tumbass.my.id`
  - Tenant: `https://banyubening-staging.tumbass.my.id`
  - Platform Admin: `https://admin-staging.tumbass.my.id`
  - Unknown-host fixture: `https://unknown-staging.tumbass.my.id` (`404 UNKNOWN_FRONTEND_HOST`)
- **Unconfigured External Prerequisites**: Live AI service (`tumbass-ai`), staging S3 storage, and manual-QRIS sandbox config are intentionally disabled on staging; therefore the 22 E2E cases depending on them are excluded from `staging-non-ai` and never claimed as passing.

## 2. CI & GitHub Pages Status

| Repository | Latest `main` CI Run | Public GitHub Pages | Verified Outcome |
| --- | --- | --- | --- |
| `d-arsya/dicoding-capstone-backend` | Run `49991916648` (`1f0fbe9`) | https://d-arsya.github.io/dicoding-capstone-backend/ | `PASSED`: `68/68` files, `303/303` tests |
| `d-arsya/dicoding-capstone-frontend` | Run `49991792226` (`ec8c9b9`) | https://d-arsya.github.io/dicoding-capstone-frontend/ | `PASSED`: `29/29` files, `140/140` tests |
| `d-arsya/dicoding-capstone-testing` (`auth`) | Run `50000377437` (`95f0749`) | https://d-arsya.github.io/dicoding-capstone-testing/ | `PASSED`: `3/3` features, `41/41` scenarios (`0` failed/flaky/skipped) |
| `d-arsya/dicoding-capstone-testing` (`staging-non-ai`) | Run `50000871812` (`95f0749`) | https://d-arsya.github.io/dicoding-capstone-testing/ | `FAILED`: `25/28` features passed, `189/192` scenarios passed, `3` failed (`0` flaky, `0` skipped); `22` external AI/S3/QRIS scenarios excluded |

### Deferred `staging-non-ai` Failures (Run `50000871812`, per user instruction to postpone fixes)

1. `features/cashier/cashier-pos.feature:12` — `Cashier opens shift, confirms a pending cash order, and transitions to delivered` (`getByRole('button', { name: /^tandai diproses$/i })` timeout after `confirm`).
2. `features/inventory/inventory.feature:87` — `Admin creates a purchase draft for a new ingredient, receives stock, and sees updated warehouse stock` (select option click timeout).
3. `features/reporting/reporting-security.feature:44` — `Admin is forbidden from owner financial reports but allowed on assistant report` (assistant report returned HTTP `503` instead of `200`, requires `tumbass-ai`).

## 3. Upstream `luthfiabdllh/dicoding-capstone-testing` Alignment

- Upstream permissions check (`gh api repos/luthfiabdllh/dicoding-capstone-testing`): `pull: true`, `push: false`, `admin: false` for `d-arsya`.
- Upstream `gh-pages` branch (`d230145`, live at https://luthfiabdllh.github.io/dicoding-capstone-testing/) is served via GitHub's `pages build and deployment` (`gh-pages`).
- `.github/workflows/e2e-report.yml` (updated in commit `b11fe6e`) gates `Upload GitHub Pages artifact` and `deploy_pages` behind `github.repository == 'd-arsya/dicoding-capstone-testing' || vars.ENABLE_PAGES_DEPLOY == 'true'`. Running CI on `luthfiabdllh/dicoding-capstone-testing` executes tests, strict result verification, Markdown job summary, and Actions artifacts without touching or overwriting `gh-pages`.

## 4. Verification Rules & Security Hygiene

- Do **not** commit `.env`, `.auth/`, `playwright-report/`, `test-results/`, `.test-report/`, or credentials in `/home/arsyadkamaluddin/.codex/worktrees/tumbass-staging-private/`.
- Public test reports (`scripts/build-test-report.cjs`) strip ANSI codes and scrub tokens, emails, Postgres URLs, Bearer headers, and test credential literals before publishing `index.html`, `summary.json`, and `history.json` to GitHub Pages.
- Never relax `Verify executed results` or mask failed/flaky/skipped tests as green.
