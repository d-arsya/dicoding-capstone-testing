'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  generateReportSite,
  mergeRunHistory,
  parsePlaywrightReport,
  redactSensitiveText,
  resolveOverallStatus,
} = require('../scripts/build-test-report.cjs');

test('redactSensitiveText strips ANSI codes, tokens, URLs, and staged emails', () => {
  const dirty = [
    '\u001b[31mError: https://staging.tumbass.my.id/t/SecretTableToken123456\u001b[39m',
    'postgres://user:pass@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres',
    'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def',
    'owner@staging.tumbass.my.id',
    'custom-literal-secret-999',
  ].join('\n');

  const clean = redactSensitiveText(dirty, ['custom-literal-secret-999']);
  assert.doesNotMatch(clean, /\u001b\[/);
  assert.doesNotMatch(clean, /SecretTableToken123456/);
  assert.doesNotMatch(clean, /user:pass@/);
  assert.doesNotMatch(clean, /eyJhbGci/);
  assert.doesNotMatch(clean, /owner@staging\.tumbass\.my\.id/);
  assert.doesNotMatch(clean, /custom-literal-secret-999/);
  assert.match(clean, /\/t\/\[REDACTED\]/);
  assert.match(clean, /\[REDACTED_EMAIL\]/);
});

test('parsePlaywrightReport counts nested suites, failures, flaky tests, and strips .spec.js suffix', () => {
  const sample = {
    stats: { startTime: '2026-12-17T07:00:00.000Z', duration: 12345, expected: 1, unexpected: 1, skipped: 0, flaky: 1 },
    errors: [],
    suites: [
      {
        title: 'features/auth/login.feature.spec.js',
        file: 'features/auth/login.feature.spec.js',
        suites: [
          {
            title: 'Login & Session',
            specs: [
              {
                title: 'Owner logs in',
                line: 10,
                tests: [
                  {
                    projectName: 'chromium-desktop',
                    status: 'expected',
                    expectedStatus: 'passed',
                    results: [{ status: 'passed', duration: 500 }],
                  },
                ],
              },
              {
                title: 'Admin logs in cleanly',
                line: 25,
                tests: [
                  {
                    projectName: 'chromium-desktop',
                    status: 'flaky',
                    expectedStatus: 'passed',
                    results: [
                      { status: 'timedOut', duration: 1000, error: { message: '\u001b[31mTimeout\u001b[39m' } },
                      { status: 'passed', duration: 400 },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        title: 'features/cashier/cashier-pos.feature.spec.js',
        file: 'features/cashier/cashier-pos.feature.spec.js',
        specs: [
          {
            title: 'Void transaction <script>alert(1)</script>',
            line: 60,
            tests: [
              {
                projectName: 'chromium-desktop',
                status: 'unexpected',
                expectedStatus: 'passed',
                results: [{ status: 'failed', duration: 800, errors: [{ message: 'Expected 200 got 403' }] }],
              },
            ],
          },
        ],
      },
    ],
  };

  const parsed = parsePlaywrightReport(sample);
  assert.equal(parsed.selected, 3);
  assert.equal(parsed.passed, 1);
  assert.equal(parsed.flaky, 1);
  assert.equal(parsed.failed, 1);
  assert.equal(parsed.invalidExecution, 2);
  assert.equal(parsed.filesTotal, 2);
  assert.equal(parsed.filesFailed, 2);
  assert.equal(parsed.files[0].path, 'features/auth/login.feature');
  assert.equal(parsed.failures.length, 2);
});

test('resolveOverallStatus rejects zero tests and non-clean Playwright runs', () => {
  const allPassStages = [
    { key: 'validate', label: 'Config Guard', outcome: 'success' },
    { key: 'generate', label: 'BDD Generate', outcome: 'success' },
    { key: 'typecheck', label: 'Typecheck', outcome: 'success' },
    { key: 'test', label: 'Playwright E2E', outcome: 'success' },
    { key: 'verify', label: 'Result Gate', outcome: 'success' },
  ];

  assert.equal(resolveOverallStatus(allPassStages, null).status, 'FAILED');
  assert.equal(
    resolveOverallStatus(allPassStages, {
      selected: 0, passed: 0, failed: 0, flaky: 0, skipped: 0,
      invalidExecution: 0, suppressed: 0, reportErrors: [],
    }).status,
    'FAILED',
  );
  assert.equal(
    resolveOverallStatus(allPassStages, {
      selected: 10, passed: 9, failed: 0, flaky: 1, skipped: 0,
      invalidExecution: 1, suppressed: 0, reportErrors: [],
    }).status,
    'FAILED',
  );
  const okNonAi = resolveOverallStatus(
    allPassStages,
    {
      selected: 192, passed: 192, failed: 0, flaky: 0, skipped: 0,
      invalidExecution: 0, suppressed: 0, reportErrors: [],
    },
    { excludedExternalPrerequisites: ['ai-service-unavailable', 's3-and-manual-qris-unconfigured'] },
  );
  assert.equal(okNonAi.status, 'PASSED');
  assert.match(okNonAi.reason, /192 selected staging-non-ai/);
});

test('generateReportSite renders escaped HTML, summary.json, and bounded history.json', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-report-test-'));
  const resultsPath = path.join(tmpDir, 'results.json');
  const provPath = path.join(tmpDir, 'provenance.json');
  const outDir = path.join(tmpDir, 'site');

  fs.writeFileSync(
    resultsPath,
    JSON.stringify({
      stats: { duration: 4200, expected: 1, unexpected: 0, skipped: 0, flaky: 0 },
      errors: [],
      suites: [
        {
          file: 'features/auth/rbac.feature.spec.js',
          specs: [
            {
              title: 'Owner views <dashboard> cleanly',
              line: 8,
              tests: [
                {
                  projectName: 'chromium-desktop',
                  status: 'expected',
                  expectedStatus: 'passed',
                  results: [{ status: 'passed', duration: 4200 }],
                },
              ],
            },
          ],
        },
      ],
    }),
  );
  fs.writeFileSync(
    provPath,
    JSON.stringify({
      suite: 'staging-non-ai',
      excludedExternalPrerequisites: ['ai-service-unavailable'],
    }),
  );

  try {
    const { summary } = await generateReportSite({
      resultsJsonPath: resultsPath,
      provenanceJsonPath: provPath,
      outDir,
      suite: 'staging-non-ai',
      title: 'Tumbass E2E Tests',
      subtitle: 'Staging Verification',
      scopeNote: 'Staging test run',
      pagesUrl: 'https://d-arsya.github.io/dicoding-capstone-testing/',
      fetchHistory: false,
      stepOutcomes: {
        validate: 'success',
        generate: 'success',
        typecheck: 'success',
        test: 'success',
        verify: 'success',
      },
      githubContext: {
        repository: 'd-arsya/dicoding-capstone-testing',
        sha: 'abcdef1234567890',
        refName: 'main',
        eventName: 'workflow_dispatch',
        runId: '999',
        runNumber: '5',
        runAttempt: '1',
        commitUrl: 'https://github.com/d-arsya/dicoding-capstone-testing/commit/abcdef1234567890',
        runUrl: 'https://github.com/d-arsya/dicoding-capstone-testing/actions/runs/999',
      },
    });

    assert.equal(summary.status, 'PASSED');
    const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
    assert.ok(!html.includes('<dashboard>'));
    assert.ok(html.includes('&lt;dashboard&gt;'));
    assert.ok(html.includes('ai-service-unavailable'));
    assert.ok(fs.existsSync(path.join(outDir, 'summary.json')));
    assert.ok(fs.existsSync(path.join(outDir, 'history.json')));
    assert.ok(fs.existsSync(path.join(outDir, '.nojekyll')));

    const merged = mergeRunHistory(
      Array.from({ length: 35 }, (_, idx) => ({ id: `old-${idx}` })),
      summary,
      30,
    );
    assert.equal(merged.length, 30);
    assert.equal(merged[0].id, '999-1');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
