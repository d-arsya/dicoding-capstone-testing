# Tumbass E2E Testing (Playwright + BDD)

End-to-End test suite berbasis **Playwright** dan **playwright-bdd (Gherkin + Page Object Model)** untuk seluruh fitur **Tumbass** (Multi-tenant SaaS POS, QR Ordering, AI Chatbot, AI Sentiment Analysis, Inventory, Owner Reporting, dan Platform Admin).

## Prasyarat

1. Jalankan stack lokal Tumbass:
   - Frontend: `http://banyubening.tumbass.localhost:5173` & `http://admin.tumbass.localhost:5173`
   - Backend API: `http://localhost:4050`
   - AI Service: `http://localhost:8000`
2. Salin `.env.example` menjadi `.env` dan sesuaikan kredensial akun demo/seed bila perlu:
   ```bash
   cp .env.example .env
   ```
3. Install dependencies & browser Playwright:
   ```bash
   npm install
   npx playwright install chromium
   ```

## Perintah Pengujian

| Perintah | Deskripsi |
| --- | --- |
| `npm run generate` | Generate Playwright specs dari seluruh file `.feature` (`bddgen`) |
| `npm run typecheck` | Verifikasi TypeScript (`tsc --noEmit`) |
| `npm run test:smoke` | Jalankan smoke test health Backend + AI + halaman login (`@smoke`) |
| `npm run test:p0` | Jalankan jalur kritis utama (`@p0`) |
| `npm run test:reviews` | Jalankan seluruh E2E fitur Review & AI Sentiment (`@reviews`) |
| `npm run test:platform` | Jalankan seluruh E2E Platform Admin & Platform Sentiment (`@platform`) |
| `npm run test:mobile` | Jalankan skenario mobile viewport (`@mobile` pada project `chromium-mobile`) |
| `npm run test:report` | Jalankan unit test generator laporan publik GitHub Pages (`scripts/build-test-report.cjs`) |
| `npm test` | Jalankan seluruh test suite |
| `npm run report` | Buka laporan HTML Playwright |

## CI & GitHub Pages

Workflow `.github/workflows/e2e-report.yml` berjalan melalui `workflow_dispatch` untuk suite `auth`, `staging-non-ai`, `p0`, `full`, dan `mobile` terhadap environment staging terisolasi, memvalidasi ketiadaan skipped/flaky/false-green, serta memublikasikan ringkasan publik teredaksi ke GitHub Pages di `https://d-arsya.github.io/dicoding-capstone-testing/`. Artifact mentah Playwright (`playwright-report/`, `test-results/`) tetap diunggah terpisah sebagai GitHub Actions artifact dan tidak dipublikasikan ke halaman statis publik.

## Struktur Direktori

- `features/` — Skenario Gherkin (`.feature`) dikelompokkan per domain (`smoke`, `auth`, `ordering`, `cashier`, `reviews`, `platform`, `chatbot`, `inventory`, `reporting`, `settings`, `staff`, `security`).
- `steps/` — Implementasi step definitions (`*.steps.ts`) yang memetakan Gherkin ke Page Objects dan API helpers.
- `pages/` — Page Object Models (`*Page.ts`, `ChatbotWidget.ts`).
- `fixtures/` — Fixture Playwright-BDD (`ownerPage`, `adminPage`, `cashierPage`, `platformPage`, `loginPage`, `apiHelper`, `scenarioState`) dengan caching `storageState` di `.auth/` untuk menghindari rate-limit login.
- `support/` — Konfigurasi environment (`env.ts`) dan helper API (`api.helper.ts`).
