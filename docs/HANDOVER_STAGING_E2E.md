# Tumbass Staging & CI Handover Report

Last verified: 17 December 2026 (~16:28 WIB).

## 1. Staging Infrastructure (Live & Isolated)

- **Supabase Staging (`ap-southeast-1`)**: Project `tumbass-staging`, ref `oucgqhnvrwduuqvdvkbn` (production project `AskaraJuara` / `ardffoqsmtepowpjbwsm` untouched).
- **Backend Cloud Run (`asia-southeast3`)**: Service `tumbass-api-staging` at `https://tumbass-api-staging-ypkvbyuzga-eu.a.run.app`, revision `tumbass-api-staging-00006-s7n`, source SHA `cba95bf1d2f059033287afe7341e8507b2b3e477` (PR #17: host-scoped CSRF HMAC session identifier across rotating Vercel NAT IPs).
- **Frontend Vercel (`prj_RBen55GK3r2VUxgbgCNKYQxDQbkx`)**: Project `tumbass-staging-frontend`, source SHA `f4883a2828eee66ea1a9751ac37a227a54a8524e` (PR #17: aligned cashier status labels, viewport-contained `DropdownField`, and single-retry on `403 CSRF_INVALID`), serving one Vite/React build across:
  - Public: `https://staging.tumbass.my.id` (`200`)
  - Tenant: `https://banyubening-staging.tumbass.my.id` (`200`)
  - Platform Admin: `https://admin-staging.tumbass.my.id` (`200`)
  - Unknown-host fixture: `https://unknown-staging.tumbass.my.id` (`404 UNKNOWN_FRONTEND_HOST`)
- **Unconfigured External Prerequisites (`23` of `214` total scenarios)**: Live AI service (`tumbass-ai`), staging S3 storage, and manual-QRIS sandbox config are intentionally disabled on staging; therefore the 23 E2E scenarios depending on them are excluded from `staging-non-ai` and never claimed as passing.

## 2. CI & GitHub Pages Status

| Repository | Latest Verified CI Run | Public GitHub Pages | Verified Outcome |
| --- | --- | --- | --- |
| `d-arsya/dicoding-capstone-backend` (main) | [49991916648](https://github.com/d-arsya/dicoding-capstone-backend/actions/runs/49991916648) (`1f0fbe9`) | https://d-arsya.github.io/dicoding-capstone-backend/ | `PASSED`: `68/68` files, `303/303` tests |
| `d-arsya/dicoding-capstone-backend` (PR #17) | [50014600692](https://github.com/d-arsya/dicoding-capstone-backend/actions/runs/50014600692) (`cba95bf`) | — *(PR branch deployed to staging)* | `PASSED`: lint, format, typecheck, build, full PG17 Vitest |
| `d-arsya/dicoding-capstone-frontend` (main) | [49991792226](https://github.com/d-arsya/dicoding-capstone-frontend/actions/runs/49991792226) (`ec8c9b9`) | https://d-arsya.github.io/dicoding-capstone-frontend/ | `PASSED`: `29/29` files, `140/140` tests |
| `d-arsya/dicoding-capstone-frontend` (PR #17) | [50015048639](https://github.com/d-arsya/dicoding-capstone-frontend/actions/runs/50015048639) (`f4883a2`) | — *(PR branch deployed to staging)* | `PASSED`: `32/32` files, `145/145` tests |
| `d-arsya/dicoding-capstone-testing` (`auth`) | [50000377437](https://github.com/d-arsya/dicoding-capstone-testing/actions/runs/50000377437) (`95f0749`) | https://d-arsya.github.io/dicoding-capstone-testing/ | `PASSED`: `3/3` features, `41/41` scenarios (`0` failed/flaky/skipped) |
| `d-arsya/dicoding-capstone-testing` (`staging-non-ai`) | [50016015554](https://github.com/d-arsya/dicoding-capstone-testing/actions/runs/50016015554) (`ae12790`) | https://d-arsya.github.io/dicoding-capstone-testing/ | `PASSED`: `28/28` features, `191/191` scenarios (`0` failed/flaky/skipped; `23` external AI/S3/QRIS excluded) |
| `luthfiabdllh/dicoding-capstone-testing` (`auth`) | [50003912060](https://github.com/luthfiabdllh/dicoding-capstone-testing/actions/runs/50003912060) (`8e95fcf`) | `gh-pages` `d230145` untouched | `PASSED`: `3/3` features, `41/41` scenarios (Pages deploy `skipped`) |
| `luthfiabdllh/dicoding-capstone-testing` (`staging-non-ai`) | [50018604765](https://github.com/luthfiabdllh/dicoding-capstone-testing/actions/runs/50018604765) (`ae12790`) | `gh-pages` `d230145` untouched | `PASSED`: `28/28` features, `191/191` scenarios (Pages deploy `skipped`) |

## 3. Root Causes Resolved Since Initial Staging Run (`50000871812`)

1. **Cashier status transition labels**: `frontend/src/features/cashier/cashier-format.ts` had shifted status labels by one stage (`paid: 'diproses'`, `processing: 'siap disajikan'`, `ready: 'selesai'`), causing `paid` orders to render `Tandai siap disajikan` instead of `Tandai diproses`. Fixed + covered in `cashier-format.test.ts`.
2. **Inventory ingredient dropdown viewport clipping**: `frontend/src/components/ui/dropdown.tsx` lacked `alignItemWithTrigger={false}`, `collisionPadding={12}`, and `--available-height`/`--available-width` constraints on `Select.Positioner`/`Popup`/`List`, pushing lower items past the 720px viewport bottom. Fixed + covered in `dropdown.test.ts`.
3. **CSRF token invalidation across rotating Vercel egress NAT IPs**: Vercel rewrites hit Cloud Run from varying AWS NAT IPs within a single browser session (`54.234.108.71` -> `13.217.61.162`), triggering `403 CSRF_INVALID` when `CsrfService` bound `getSessionIdentifier` to `request.ip`. Bound `CsrfService` to the verified `x-tumbass-host`/`host` identifier (`backend` PR #17) and added single-retry on `403 CSRF_INVALID` in `apiMutation` (`frontend` PR #17).
4. **Assistant report RBAC scenario requiring disabled AI service**: Excluded `Admin is forbidden from owner financial reports but allowed on assistant report` from `staging-non-ai` in `.github/workflows/e2e-report.yml` because `GET /api/v1/reports/assistant` requires external `tumbass-ai` (`503` on staging), bringing explicit excluded prerequisites to `23` of `214`.

## 4. Verification Rules & Upstream Alignment

- Upstream `luthfiabdllh/dicoding-capstone-testing` `refs/heads/gh-pages` (`d230145`, https://luthfiabdllh.github.io/dicoding-capstone-testing/) remains untouched; `.github/workflows/e2e-report.yml` gates Pages deployment behind `github.repository == 'd-arsya/dicoding-capstone-testing' || vars.ENABLE_PAGES_DEPLOY == 'true'`.
- Open PRs awaiting merge to `main` by repo owner/reviewer:
  - `d-arsya/dicoding-capstone-backend` PR #17 (`cba95bf`)
  - `d-arsya/dicoding-capstone-frontend` PR #17 (`f4883a2`)
- Public test reports (`scripts/build-test-report.cjs`) strip ANSI codes and scrub credentials/tokens before publishing `index.html`, `summary.json`, and `history.json` to GitHub Pages.
