'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_FAILURE_MESSAGE_LEN = 1200;
const MAX_HISTORY_ENTRIES = 30;
const HISTORY_FETCH_TIMEOUT_MS = 5000;
const SECRET_ENV_KEYS = [
  'OWNER_EMAIL',
  'OWNER_PASSWORD',
  'ADMIN_EMAIL',
  'ADMIN_PASSWORD',
  'CASHIER_EMAIL',
  'CASHIER_PASSWORD',
  'PLATFORM_ADMIN_EMAIL',
  'PLATFORM_ADMIN_PASSWORD',
  'INVALID_PASSWORD',
  'SEEDED_TABLE_TOKEN',
];

function stripAnsi(text) {
  // Remove ANSI color/style sequences emitted by Playwright/expect reporters.
  return String(text ?? '').replaceAll(/\u001b\[[0-9;]*[A-Za-z]/g, '');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function redactSensitiveText(text, extraLiterals = []) {
  let clean = stripAnsi(text);

  for (const literal of extraLiterals) {
    if (typeof literal === 'string' && literal.length >= 6) {
      clean = clean.replaceAll(literal, '[REDACTED]');
    }
  }

  clean = clean
    .replaceAll(/(postgres(?:ql)?:\/\/)[^\s'"]+/gi, '$1[REDACTED]')
    .replaceAll(/(https?:\/\/)([^:@\s]+):([^@\s]+)@/gi, '$1[REDACTED]:[REDACTED]@')
    .replaceAll(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replaceAll(/\b(gh[pousr]_[A-Za-z0-9_]+)\b/g, '[REDACTED]')
    .replaceAll(/(\/t\/)[A-Za-z0-9_-]{12,}/g, '$1[REDACTED]')
    .replaceAll(/([A-Za-z0-9._%+-]+@[^\s'"]*tumbass\.my\.id)\b/gi, '[REDACTED_EMAIL]')
    .replaceAll(/((?:password|pin|csrf_token|access_token|refresh_token|set-cookie|cookie)["']?\s*[:=]\s*["']?)[^\s"',;}\]]+/gi, '$1[REDACTED]');

  if (clean.length <= MAX_FAILURE_MESSAGE_LEN) {
    return clean;
  }
  return `${clean.slice(0, MAX_FAILURE_MESSAGE_LEN)}... [truncated]`;
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`;
  const mins = Math.floor(ms / 60_000);
  const secs = ((ms % 60_000) / 1000).toFixed(1);
  return `${mins}m ${secs}s`;
}

function formatWibTimestamp(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return `${wib.toISOString().slice(0, 19).replace('T', ' ')} WIB`;
}

function normalizeFeaturePath(rawFile) {
  const raw = String(rawFile || 'unknown').split(path.sep).join('/');
  return raw.endsWith('.feature.spec.js')
    ? raw.slice(0, -'.spec.js'.length)
    : raw;
}

function normalizeStageOutcome(value) {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();
  if (
    normalized === 'success' ||
    normalized === 'failure' ||
    normalized === 'cancelled' ||
    normalized === 'skipped'
  ) {
    return normalized;
  }
  return 'not_run';
}

function normalizeStages(stepOutcomes) {
  const input = stepOutcomes || {};
  return [
    { key: 'validate', label: 'Config Guard', outcome: normalizeStageOutcome(input.validate) },
    { key: 'generate', label: 'BDD Generate', outcome: normalizeStageOutcome(input.generate) },
    { key: 'typecheck', label: 'Typecheck', outcome: normalizeStageOutcome(input.typecheck) },
    { key: 'test', label: 'Playwright E2E', outcome: normalizeStageOutcome(input.test) },
    { key: 'verify', label: 'Result Gate', outcome: normalizeStageOutcome(input.verify) },
  ];
}

function mapTestStatus(test) {
  if (test.status === 'expected' && test.expectedStatus === 'passed') {
    const results = Array.isArray(test.results) ? test.results : [];
    if (results.length === 1 && results[0]?.status === 'passed') {
      return 'passed';
    }
    return 'invalid';
  }
  if (test.status === 'flaky') return 'flaky';
  if (test.status === 'skipped') return 'skipped';
  if (test.expectedStatus && test.expectedStatus !== 'passed') return 'suppressed';
  return 'failed';
}

function collectResultMessages(test, extraLiterals) {
  const messages = [];
  for (const attempt of test.results || []) {
    const attemptErrors = Array.isArray(attempt.errors) ? attempt.errors : [];
    if (attemptErrors.length) {
      for (const err of attemptErrors) {
        const text = err?.message || err?.value || err?.stack;
        if (text) messages.push(redactSensitiveText(text, extraLiterals));
      }
    } else if (attempt?.error?.message) {
      messages.push(redactSensitiveText(attempt.error.message, extraLiterals));
    } else if (attempt?.status && attempt.status !== 'passed') {
      messages.push(`Attempt #${Number(attempt.retry || 0) + 1} finished with status "${attempt.status}"`);
    }
  }
  return messages.length ? messages : ['Test did not finish cleanly with passed status'];
}

function parsePlaywrightReport(rawJson, options = {}) {
  if (!rawJson || typeof rawJson !== 'object') {
    return null;
  }

  const extraLiterals = options.extraLiterals || [];
  const fileMap = new Map();
  const failures = [];
  const reportErrors = Array.isArray(rawJson.errors)
    ? rawJson.errors.map((err) => redactSensitiveText(err?.message || err?.stack || JSON.stringify(err), extraLiterals))
    : [];

  let selected = 0;
  let passed = 0;
  let failed = 0;
  let flaky = 0;
  let skipped = 0;
  let invalidExecution = 0;
  let suppressed = 0;

  function ensureFile(filePath) {
    if (!fileMap.has(filePath)) {
      fileMap.set(filePath, {
        path: filePath,
        status: 'passed',
        durationMs: 0,
        passed: 0,
        failed: 0,
        flaky: 0,
        skipped: 0,
        tests: [],
      });
    }
    return fileMap.get(filePath);
  }

  function walkSuite(suite, fallbackFile, breadcrumbs) {
    const currentFile = suite.file ? normalizeFeaturePath(suite.file) : fallbackFile;
    const nextCrumbs = suite.title && !suite.file
      ? [...breadcrumbs, suite.title]
      : breadcrumbs;

    for (const spec of suite.specs || []) {
      const specFile = spec.file ? normalizeFeaturePath(spec.file) : currentFile;
      const fileEntry = ensureFile(specFile);
      const specLabel = [...nextCrumbs, spec.title].filter(Boolean).join(' > ');

      for (const test of spec.tests || []) {
        selected += 1;
        const status = mapTestStatus(test);
        const results = Array.isArray(test.results) ? test.results : [];
        const testDuration = results.reduce((sum, item) => sum + Number(item?.duration || 0), 0);
        fileEntry.durationMs += testDuration;

        if (test.expectedStatus && test.expectedStatus !== 'passed') {
          suppressed += 1;
        }
        if (test.status !== 'expected' || results.length !== 1 || results[0]?.status !== 'passed') {
          invalidExecution += 1;
        }

        if (status === 'passed') {
          passed += 1;
          fileEntry.passed += 1;
        } else if (status === 'flaky') {
          flaky += 1;
          fileEntry.flaky += 1;
        } else if (status === 'skipped') {
          skipped += 1;
          fileEntry.skipped += 1;
        } else {
          failed += 1;
          fileEntry.failed += 1;
        }

        const projectName = test.projectName || 'chromium-desktop';
        const fullName = `[${projectName}] ${specLabel || spec.title || 'Unnamed scenario'}`;
        const failureMessages = status === 'passed' ? [] : collectResultMessages(test, extraLiterals);

        if (status !== 'passed') {
          failures.push({
            file: specFile,
            line: Number(spec.line || 0),
            project: projectName,
            status,
            test: fullName,
            messages: failureMessages,
          });
        }

        fileEntry.tests.push({
          title: String(spec.title || 'Unnamed scenario'),
          fullName,
          project: projectName,
          line: Number(spec.line || 0),
          status,
          durationMs: testDuration,
          failureMessages,
        });
      }
    }

    for (const child of suite.suites || []) {
      walkSuite(child, currentFile, nextCrumbs);
    }
  }

  for (const suite of rawJson.suites || []) {
    walkSuite(suite, normalizeFeaturePath(suite.file || 'unknown'), []);
  }

  let filesPassed = 0;
  let filesFailed = 0;
  let filesOther = 0;

  const files = Array.from(fileMap.values()).map((entry) => {
    let status = 'passed';
    if (entry.failed > 0 || entry.flaky > 0) {
      status = 'failed';
      filesFailed += 1;
    } else if (entry.passed > 0 && entry.skipped === 0) {
      status = 'passed';
      filesPassed += 1;
    } else {
      status = 'skipped';
      filesOther += 1;
    }
    return { ...entry, status };
  });

  files.sort((a, b) => {
    if (a.status === 'failed' && b.status !== 'failed') return -1;
    if (a.status !== 'failed' && b.status === 'failed') return 1;
    return a.path.localeCompare(b.path);
  });

  const stats = rawJson.stats || {};
  return {
    startTime: stats.startTime || null,
    durationMs: Number(stats.duration || 0),
    statsExpected: Number(stats.expected ?? passed),
    statsUnexpected: Number(stats.unexpected ?? failed),
    statsSkipped: Number(stats.skipped ?? skipped),
    statsFlaky: Number(stats.flaky ?? flaky),
    selected,
    passed,
    failed,
    flaky,
    skipped,
    invalidExecution,
    suppressed,
    filesTotal: files.length,
    filesPassed,
    filesFailed,
    filesOther,
    reportErrors,
    files,
    failures,
  };
}

function resolveOverallStatus(stages, parsed, provenance) {
  const preTestFailed = stages
    .slice(0, 3)
    .find((stage) => stage.outcome === 'failure');
  if (preTestFailed) {
    return {
      status: 'FAILED',
      failedStage: preTestFailed.key,
      reason: `Pipeline failed at ${preTestFailed.label}`,
    };
  }

  const cancelledStage = stages.find((stage) => stage.outcome === 'cancelled');
  if (cancelledStage) {
    return {
      status: 'CANCELLED',
      failedStage: cancelledStage.key,
      reason: `Pipeline cancelled at ${cancelledStage.label}`,
    };
  }

  if (!parsed) {
    const failedStage = stages.find((stage) => stage.outcome === 'failure');
    return {
      status: 'FAILED',
      failedStage: failedStage ? failedStage.key : 'test',
      reason: 'Playwright JSON results were not produced',
    };
  }

  if (parsed.selected === 0) {
    return {
      status: 'FAILED',
      failedStage: 'test',
      reason: 'Zero Playwright tests executed (guarded against false-green)',
    };
  }

  if (parsed.reportErrors.length > 0) {
    return {
      status: 'FAILED',
      failedStage: 'test',
      reason: `${parsed.reportErrors.length} top-level Playwright error(s) reported`,
    };
  }

  if (
    parsed.failed > 0 ||
    parsed.flaky > 0 ||
    parsed.skipped > 0 ||
    parsed.suppressed > 0 ||
    parsed.invalidExecution > 0 ||
    parsed.passed !== parsed.selected
  ) {
    const parts = [];
    if (parsed.failed > 0) parts.push(`${parsed.failed} failed`);
    if (parsed.flaky > 0) parts.push(`${parsed.flaky} flaky`);
    if (parsed.skipped > 0) parts.push(`${parsed.skipped} skipped`);
    if (parsed.suppressed > 0) parts.push(`${parsed.suppressed} expected-failure/skip`);
    if (parsed.invalidExecution > 0 && parts.length === 0) {
      parts.push(`${parsed.invalidExecution} invalid execution(s)`);
    }
    return {
      status: 'FAILED',
      failedStage: 'test',
      reason: `${parts.join(', ')} out of ${parsed.selected} selected test(s)`,
    };
  }

  const failedStage = stages.find((stage) => stage.outcome === 'failure');
  if (failedStage) {
    return {
      status: 'FAILED',
      failedStage: failedStage.key,
      reason: `Pipeline failed at ${failedStage.label}`,
    };
  }

  const exclusions = provenance?.excludedExternalPrerequisites || [];
  if (exclusions.length > 0) {
    return {
      status: 'PASSED',
      failedStage: null,
      reason: `All ${parsed.selected} selected staging-non-ai tests passed (${exclusions.join(', ')} excluded by suite scope)`,
    };
  }

  return {
    status: 'PASSED',
    failedStage: null,
    reason: `All ${parsed.selected} selected Playwright E2E tests passed cleanly`,
  };
}

function toCompactHistoryEntry(summary) {
  return {
    id: summary.id,
    runId: summary.github.runId,
    runNumber: summary.github.runNumber,
    runAttempt: summary.github.runAttempt,
    runUrl: summary.github.runUrl,
    commitSha: summary.github.sha,
    commitUrl: summary.github.commitUrl,
    branch: summary.github.refName,
    eventName: summary.github.eventName,
    suite: summary.suite,
    status: summary.status,
    failedStage: summary.failedStage,
    reason: summary.reason,
    generatedAt: summary.generatedAt,
    filesTotal: summary.counts.filesTotal,
    filesPassed: summary.counts.filesPassed,
    filesFailed: summary.counts.filesFailed,
    testsTotal: summary.counts.selected,
    testsPassed: summary.counts.passed,
    testsFailed: summary.counts.failed,
    testsFlaky: summary.counts.flaky,
    testsSkipped: summary.counts.skipped,
    durationMs: summary.counts.durationMs,
    excludedExternalPrerequisites: summary.excludedExternalPrerequisites,
  };
}

function mergeRunHistory(existingHistory, currentSummary, maxEntries = MAX_HISTORY_ENTRIES) {
  const safeExisting = Array.isArray(existingHistory) ? existingHistory : [];
  const nextEntry = toCompactHistoryEntry(currentSummary);
  const deduped = safeExisting.filter(
    (item) => item && typeof item === 'object' && item.id !== nextEntry.id,
  );
  return [nextEntry, ...deduped].slice(0, maxEntries);
}

async function fetchExistingHistory(historyUrl) {
  if (!historyUrl) return [];
  try {
    const response = await fetch(historyUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(HISTORY_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function badgeClassForStatus(status) {
  if (status === 'PASSED' || status === 'success' || status === 'passed') {
    return 'badge-pass';
  }
  if (status === 'FAILED' || status === 'failure' || status === 'failed') {
    return 'badge-fail';
  }
  if (status === 'CANCELLED' || status === 'cancelled' || status === 'flaky' || status === 'warn') {
    return 'badge-warn';
  }
  return 'badge-muted';
}

function renderStagesHtml(stages) {
  return stages
    .map(
      (stage) => `
        <div class="gate ${badgeClassForStatus(stage.outcome)}">
          <span class="gate-name">${escapeHtml(stage.label)}</span>
          <span class="gate-state">${escapeHtml(stage.outcome.replace('_', ' '))}</span>
        </div>`,
    )
    .join('');
}

function renderFailuresHtml(summary) {
  if (!summary.failures.length && !summary.reportErrors.length && summary.status === 'PASSED') {
    return '';
  }
  if (!summary.failures.length && !summary.reportErrors.length) {
    return `
      <section class="panel panel-fail">
        <h2>Failure Summary</h2>
        <p class="reason-text">${escapeHtml(summary.reason)}</p>
      </section>`;
  }

  const topErrors = summary.reportErrors
    .map(
      (msg) => `
        <article class="failure-card">
          <div class="failure-meta"><span class="mono">Top-level Playwright error</span></div>
          <pre>${escapeHtml(msg)}</pre>
        </article>`,
    )
    .join('');

  const items = summary.failures
    .map(
      (failure) => `
        <article class="failure-card">
          <div class="failure-meta">
            <span class="pill ${badgeClassForStatus(failure.status)}">${escapeHtml(failure.status)}</span>
            <span class="mono">${escapeHtml(failure.file)}${failure.line ? `:${failure.line}` : ''}</span>
          </div>
          <h3>${escapeHtml(failure.test)}</h3>
          <pre>${escapeHtml(failure.messages.join('\n\n'))}</pre>
        </article>`,
    )
    .join('');

  return `
    <section class="panel panel-fail">
      <h2>Failed / Unclean Scenarios (${summary.failures.length + summary.reportErrors.length})</h2>
      ${topErrors}
      ${items}
    </section>`;
}

function renderFilesHtml(files) {
  if (!files.length) {
    return `
      <section class="panel">
        <h2>Feature Specs</h2>
        <p class="muted">No Playwright scenario results were produced in this run.</p>
      </section>`;
  }

  const rows = files
    .map((file) => {
      const testItems = file.tests
        .map(
          (test) => `
            <li class="test-row" data-status="${escapeHtml(test.status)}">
              <span class="pill ${badgeClassForStatus(test.status)}">${escapeHtml(test.status)}</span>
              <span class="test-name">${escapeHtml(test.fullName)}</span>
              <span class="mono muted">${escapeHtml(formatDuration(test.durationMs))}</span>
            </li>`,
        )
        .join('');

      return `
        <details class="file-card" data-file-status="${escapeHtml(file.status)}" data-search="${escapeHtml(file.path.toLowerCase())}">
          <summary>
            <div class="file-title">
              <span class="pill ${badgeClassForStatus(file.status)}">${escapeHtml(file.status)}</span>
              <span class="mono">${escapeHtml(file.path)}</span>
            </div>
            <div class="file-stats">
              <span>${file.passed} passed</span>
              ${file.failed ? `<span class="text-fail">${file.failed} failed</span>` : ''}
              ${file.flaky ? `<span class="text-warn">${file.flaky} flaky</span>` : ''}
              ${file.skipped ? `<span>${file.skipped} skipped</span>` : ''}
              <span class="mono muted">${escapeHtml(formatDuration(file.durationMs))}</span>
            </div>
          </summary>
          <ul class="test-list">${testItems}</ul>
        </details>`;
    })
    .join('');

  return `
    <section class="panel">
      <div class="panel-head">
        <h2>Feature Specs (${files.length})</h2>
        <div class="controls">
          <input id="file-filter-input" type="search" placeholder="Filter feature path..." aria-label="Filter feature path" />
          <button type="button" class="filter-btn active" data-filter="all">All</button>
          <button type="button" class="filter-btn" data-filter="failed">Failed</button>
          <button type="button" class="filter-btn" data-filter="passed">Passed</button>
        </div>
      </div>
      <div id="files-container">${rows}</div>
    </section>`;
}

function renderHistoryHtml(history) {
  if (!history.length) {
    return '';
  }

  const rows = history
    .map((entry) => {
      const shortSha = entry.commitSha ? entry.commitSha.slice(0, 7) : 'local';
      const commitCell = entry.commitUrl
        ? `<a href="${escapeHtml(entry.commitUrl)}" target="_blank" rel="noreferrer" class="mono">${escapeHtml(shortSha)}</a>`
        : `<span class="mono">${escapeHtml(shortSha)}</span>`;
      const runCell = entry.runUrl
        ? `<a href="${escapeHtml(entry.runUrl)}" target="_blank" rel="noreferrer" class="mono">#${escapeHtml(entry.runNumber || entry.runId)}</a>`
        : `<span class="mono">#${escapeHtml(entry.runNumber || 'local')}</span>`;
      const extraParts = [];
      if (entry.testsFailed) extraParts.push(`${entry.testsFailed} failed`);
      if (entry.testsFlaky) extraParts.push(`${entry.testsFlaky} flaky`);
      if (entry.testsSkipped) extraParts.push(`${entry.testsSkipped} skipped`);
      const extraText = extraParts.length ? ` (${extraParts.join(', ')})` : '';

      return `
        <tr>
          <td>${runCell}</td>
          <td class="mono">${escapeHtml(entry.suite || '-')}</td>
          <td><span class="pill ${badgeClassForStatus(entry.status)}">${escapeHtml(entry.status)}</span></td>
          <td>${commitCell}</td>
          <td>${entry.filesPassed}/${entry.filesTotal}</td>
          <td>${entry.testsPassed}/${entry.testsTotal}${escapeHtml(extraText)}</td>
          <td class="mono">${escapeHtml(formatDuration(entry.durationMs))}</td>
          <td>${escapeHtml(formatWibTimestamp(entry.generatedAt))}</td>
        </tr>`;
    })
    .join('');

  return `
    <section class="panel">
      <h2>Recent Runs (${history.length})</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Run</th>
              <th>Suite</th>
              <th>Status</th>
              <th>Commit</th>
              <th>Features</th>
              <th>Scenarios</th>
              <th>Duration</th>
              <th>Updated (WIB)</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`;
}

function renderHtml(summary, history) {
  const shortSha = summary.github.sha ? summary.github.sha.slice(0, 7) : 'local';
  const commitLink = summary.github.commitUrl
    ? `<a href="${escapeHtml(summary.github.commitUrl)}" target="_blank" rel="noreferrer" class="mono">${escapeHtml(shortSha)}</a>`
    : `<span class="mono">${escapeHtml(shortSha)}</span>`;
  const runLink = summary.github.runUrl
    ? `<a href="${escapeHtml(summary.github.runUrl)}" target="_blank" rel="noreferrer" class="mono">CI Run #${escapeHtml(summary.github.runNumber || summary.github.runId)}</a>`
    : '<span class="mono">Local execution</span>';
  const exclusionNote = summary.excludedExternalPrerequisites.length
    ? `<p class="warn-note"><strong>Excluded External Prerequisites (not claimed green):</strong> ${escapeHtml(summary.excludedExternalPrerequisites.join(', '))}. Total discovered inventory across repo is 214 (207 desktop + 7 mobile); this run executed ${summary.counts.selected} scenarios under suite <span class="mono">${escapeHtml(summary.suite)}</span>.</p>`
    : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(summary.title)} — Public Test Report</title>
    <style>
      :root {
        --bg: #f8fafc;
        --surface: #ffffff;
        --border: #e2e8f0;
        --text: #0f172a;
        --muted: #475569;
        --pass-bg: #dcfce7;
        --pass-fg: #166534;
        --fail-bg: #fee2e2;
        --fail-fg: #991b1b;
        --warn-bg: #fef3c7;
        --warn-fg: #92400e;
        --muted-bg: #f1f5f9;
        --muted-fg: #475569;
        --accent: #0f766e;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: var(--bg);
        color: var(--text);
        line-height: 1.5;
      }
      a { color: var(--accent); text-decoration: none; }
      a:hover { text-decoration: underline; }
      .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.9em; }
      .muted { color: var(--muted); }
      .text-fail { color: var(--fail-fg); font-weight: 600; }
      .text-warn { color: var(--warn-fg); font-weight: 600; }
      main { max-width: 1120px; margin: 0 auto; padding: 24px 16px 48px; display: grid; gap: 18px; }
      .hero, .panel {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 20px;
      }
      .hero-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 12px; }
      h1 { margin: 0; font-size: 1.5rem; }
      h2 { margin: 0 0 12px; font-size: 1.1rem; }
      .subtitle { margin: 4px 0 0; color: var(--muted); font-size: 0.95rem; }
      .meta-row { display: flex; flex-wrap: wrap; gap: 12px 20px; margin-top: 14px; font-size: 0.9rem; color: var(--muted); }
      .scope-note {
        margin-top: 14px;
        padding: 10px 12px;
        background: #f0fdfa;
        border: 1px solid #ccfbf1;
        border-radius: 8px;
        font-size: 0.88rem;
        color: #115e59;
      }
      .warn-note {
        margin-top: 10px;
        padding: 10px 12px;
        background: var(--warn-bg);
        border: 1px solid #fde68a;
        border-radius: 8px;
        font-size: 0.88rem;
        color: var(--warn-fg);
      }
      .pill {
        display: inline-flex;
        align-items: center;
        padding: 2px 10px;
        border-radius: 999px;
        font-size: 0.78rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
      }
      .status-lg { font-size: 0.95rem; padding: 6px 14px; }
      .badge-pass { background: var(--pass-bg); color: var(--pass-fg); }
      .badge-fail { background: var(--fail-bg); color: var(--fail-fg); }
      .badge-warn { background: var(--warn-bg); color: var(--warn-fg); }
      .badge-muted { background: var(--muted-bg); color: var(--muted-fg); }
      .gates { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
      .gate { border-radius: 8px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; font-size: 0.88rem; font-weight: 600; }
      .gate-state { text-transform: uppercase; font-size: 0.75rem; }
      .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
      .kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
      .kpi-label { font-size: 0.82rem; color: var(--muted); }
      .kpi-val { margin-top: 4px; font-size: 1.5rem; font-weight: 700; }
      .panel-fail { border-color: #fecaca; background: #fffafa; }
      .failure-card { border: 1px solid #fecaca; background: #ffffff; border-radius: 8px; padding: 12px; margin-top: 10px; }
      .failure-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .failure-card h3 { margin: 6px 0 8px; font-size: 0.95rem; color: var(--fail-fg); }
      .failure-card pre { margin: 0; padding: 10px; background: #0f172a; color: #f8fafc; border-radius: 6px; overflow-x: auto; font-size: 0.8rem; }
      .panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px; }
      .panel-head h2 { margin: 0; }
      .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      input[type="search"] { border: 1px solid var(--border); border-radius: 8px; padding: 6px 10px; font-size: 0.88rem; min-width: 200px; }
      .filter-btn { border: 1px solid var(--border); background: var(--surface); color: var(--text); border-radius: 8px; padding: 6px 10px; font-size: 0.84rem; cursor: pointer; }
      .filter-btn.active { background: var(--text); color: #ffffff; border-color: var(--text); }
      .file-card { border: 1px solid var(--border); border-radius: 8px; margin-top: 8px; }
      .file-card summary {
        list-style: none;
        cursor: pointer;
        padding: 10px 12px;
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      .file-card summary::-webkit-details-marker { display: none; }
      .file-title, .file-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 0.88rem; }
      .test-list { list-style: none; margin: 0; padding: 0 12px 10px; border-top: 1px solid var(--border); }
      .test-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 7px 0; border-bottom: 1px dashed var(--border); font-size: 0.85rem; }
      .test-row:last-child { border-bottom: none; }
      .test-name { flex: 1; min-width: 220px; }
      .table-wrap { overflow-x: auto; }
      table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
      th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
      th { color: var(--muted); font-weight: 600; }
      footer { text-align: center; font-size: 0.84rem; color: var(--muted); display: grid; gap: 6px; }
      @media (max-width: 640px) {
        main { padding: 14px 10px 36px; }
        .hero, .panel { padding: 14px; }
        input[type="search"] { width: 100%; }
      }
    </style>
  </head>
  <body>
    <main>
      <header class="hero">
        <div class="hero-top">
          <div>
            <h1>${escapeHtml(summary.title)}</h1>
            <p class="subtitle">${escapeHtml(summary.subtitle)}</p>
          </div>
          <span class="pill status-lg ${badgeClassForStatus(summary.status)}">${escapeHtml(summary.status)}</span>
        </div>
        <div class="meta-row">
          <span><strong>Suite:</strong> <span class="mono">${escapeHtml(summary.suite)}</span></span>
          <span><strong>Updated:</strong> <span title="${escapeHtml(summary.generatedAt)}">${escapeHtml(formatWibTimestamp(summary.generatedAt))}</span></span>
          <span><strong>Branch:</strong> <span class="mono">${escapeHtml(summary.github.refName || 'local')}</span></span>
          <span><strong>Commit:</strong> ${commitLink}</span>
          <span>${runLink}</span>
        </div>
        <p class="scope-note">${escapeHtml(summary.scopeNote)} — ${escapeHtml(summary.reason)}</p>
        ${exclusionNote}
      </header>

      <section class="panel">
        <h2>Pipeline Gates</h2>
        <div class="gates">${renderStagesHtml(summary.stages)}</div>
      </section>

      <section class="kpis" aria-label="E2E test metrics">
        <div class="kpi">
          <div class="kpi-label">Feature Files</div>
          <div class="kpi-val">${summary.counts.filesPassed} / ${summary.counts.filesTotal}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Passed Scenarios</div>
          <div class="kpi-val">${summary.counts.passed} / ${summary.counts.selected}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Failed Scenarios</div>
          <div class="kpi-val">${summary.counts.failed}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Flaky / Skipped</div>
          <div class="kpi-val">${summary.counts.flaky + summary.counts.skipped}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Duration</div>
          <div class="kpi-val">${escapeHtml(formatDuration(summary.counts.durationMs))}</div>
        </div>
      </section>

      ${renderFailuresHtml(summary)}
      ${renderFilesHtml(summary.files)}
      ${renderHistoryHtml(history)}

      <footer>
        <div>
          Machine-readable endpoints:
          <a href="./summary.json">summary.json</a> ·
          <a href="./history.json">history.json</a>
        </div>
        <div>
          Sibling suite reports:
          <a href="https://d-arsya.github.io/dicoding-capstone-backend/">Backend Vitest</a> ·
          <a href="https://d-arsya.github.io/dicoding-capstone-frontend/">Frontend Vitest</a>
        </div>
      </footer>
    </main>
    <script>
      (() => {
        const input = document.getElementById('file-filter-input');
        const buttons = Array.from(document.querySelectorAll('.filter-btn'));
        const cards = Array.from(document.querySelectorAll('.file-card'));
        if (!cards.length) return;
        let activeFilter = 'all';
        function applyFilter() {
          const query = (input && input.value ? input.value : '').trim().toLowerCase();
          for (const card of cards) {
            const status = card.getAttribute('data-file-status') || '';
            const text = card.getAttribute('data-search') || '';
            const matchesStatus = activeFilter === 'all' || status === activeFilter;
            const matchesText = !query || text.includes(query);
            card.style.display = matchesStatus && matchesText ? '' : 'none';
          }
        }
        if (input) input.addEventListener('input', applyFilter);
        for (const btn of buttons) {
          btn.addEventListener('click', () => {
            activeFilter = btn.getAttribute('data-filter') || 'all';
            for (const b of buttons) b.classList.toggle('active', b === btn);
            applyFilter();
          });
        }
      })();
    </script>
  </body>
</html>
`;
}

function renderMarkdownSummary(summary) {
  const lines = [
    `## ${summary.title} (\`${summary.suite}\`) — **${summary.status}**`,
    '',
    `- **Reason:** ${summary.reason}`,
    `- **Branch / Commit:** \`${summary.github.refName || 'local'}\` (\`${(summary.github.sha || 'local').slice(0, 7)}\`)`,
    `- **Features:** ${summary.counts.filesPassed} passed / ${summary.counts.filesTotal} total (${summary.counts.filesFailed} failed)`,
    `- **Scenarios:** ${summary.counts.passed} passed / ${summary.counts.selected} selected, ${summary.counts.failed} failed, ${summary.counts.flaky} flaky, ${summary.counts.skipped} skipped`,
    `- **Duration:** ${formatDuration(summary.counts.durationMs)}`,
    '',
    '| Gate | Outcome |',
    '| --- | --- |',
    ...summary.stages.map((s) => `| ${s.label} | \`${s.outcome}\` |`),
  ];

  if (summary.excludedExternalPrerequisites.length) {
    lines.push(
      '',
      `Excluded external prerequisites: ${summary.excludedExternalPrerequisites.map((item) => `\`${item}\``).join(', ')}`,
    );
  }
  if (summary.pagesUrl && summary.github.refName === 'main') {
    lines.push('', `Public report page: ${summary.pagesUrl}`);
  }
  return `${lines.join('\n')}\n`;
}

function buildGithubContext(env) {
  const serverUrl = env.GITHUB_SERVER_URL || 'https://github.com';
  const repository = env.GITHUB_REPOSITORY || '';
  const sha = env.GITHUB_SHA || '';
  const runId = env.GITHUB_RUN_ID || '';
  const runNumber = env.GITHUB_RUN_NUMBER || '';
  const runAttempt = env.GITHUB_RUN_ATTEMPT || '1';

  return {
    repository,
    sha,
    refName: env.GITHUB_REF_NAME || '',
    eventName: env.GITHUB_EVENT_NAME || 'local',
    runId,
    runNumber,
    runAttempt,
    actor: env.GITHUB_ACTOR || '',
    commitUrl: repository && sha ? `${serverUrl}/${repository}/commit/${sha}` : '',
    runUrl: repository && runId ? `${serverUrl}/${repository}/actions/runs/${runId}` : '',
  };
}

async function generateReportSite(options) {
  const outDir = options.outDir;
  const stages = normalizeStages(options.stepOutcomes);

  let rawPlaywright = null;
  if (options.resultsJsonPath && fs.existsSync(options.resultsJsonPath)) {
    rawPlaywright = JSON.parse(fs.readFileSync(options.resultsJsonPath, 'utf8'));
  }

  let provenance = null;
  if (options.provenanceJsonPath && fs.existsSync(options.provenanceJsonPath)) {
    provenance = JSON.parse(fs.readFileSync(options.provenanceJsonPath, 'utf8'));
  }

  const parsed = parsePlaywrightReport(rawPlaywright, {
    extraLiterals: options.extraLiterals || [],
  });
  const suite = options.suite || provenance?.suite || 'unknown';
  const excludedExternalPrerequisites = Array.isArray(provenance?.excludedExternalPrerequisites)
    ? provenance.excludedExternalPrerequisites
    : suite === 'staging-non-ai'
      ? ['ai-service-unavailable', 's3-and-manual-qris-unconfigured']
      : [];

  const verdict = resolveOverallStatus(stages, parsed, { excludedExternalPrerequisites });
  const generatedAt = options.generatedAt || new Date().toISOString();
  const github = options.githubContext || buildGithubContext({});

  const summary = {
    id: github.runId ? `${github.runId}-${github.runAttempt}` : `local-${generatedAt}`,
    title: options.title,
    subtitle: options.subtitle,
    scopeNote: options.scopeNote,
    suite,
    excludedExternalPrerequisites,
    pagesUrl: options.pagesUrl || '',
    generatedAt,
    status: verdict.status,
    failedStage: verdict.failedStage,
    reason: verdict.reason,
    github,
    stages,
    counts: parsed
      ? {
          filesTotal: parsed.filesTotal,
          filesPassed: parsed.filesPassed,
          filesFailed: parsed.filesFailed,
          filesOther: parsed.filesOther,
          selected: parsed.selected,
          passed: parsed.passed,
          failed: parsed.failed,
          flaky: parsed.flaky,
          skipped: parsed.skipped,
          invalidExecution: parsed.invalidExecution,
          suppressed: parsed.suppressed,
          durationMs: parsed.durationMs,
        }
      : {
          filesTotal: 0,
          filesPassed: 0,
          filesFailed: 0,
          filesOther: 0,
          selected: 0,
          passed: 0,
          failed: 0,
          flaky: 0,
          skipped: 0,
          invalidExecution: 0,
          suppressed: 0,
          durationMs: 0,
        },
    reportErrors: parsed ? parsed.reportErrors : [],
    failures: parsed ? parsed.failures : [],
    files: parsed ? parsed.files : [],
  };

  const existingHistory = options.fetchHistory
    ? await fetchExistingHistory(
        options.pagesUrl ? `${options.pagesUrl.replace(/\/$/, '')}/history.json` : '',
      )
    : [];
  const history = mergeRunHistory(existingHistory, summary);

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.html'), renderHtml(summary, history), 'utf8');
  fs.writeFileSync(path.join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'history.json'), `${JSON.stringify(history, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8');

  if (options.stepSummaryPath) {
    fs.appendFileSync(options.stepSummaryPath, renderMarkdownSummary(summary), 'utf8');
  }

  return { summary, history };
}

async function main() {
  const env = process.env;
  const repoRoot = env.REPO_ROOT || process.cwd();
  const resultsJsonPath = path.resolve(
    repoRoot,
    env.PLAYWRIGHT_JSON_OUTPUT_FILE || 'playwright-report/results.json',
  );
  const provenanceJsonPath = path.resolve(
    repoRoot,
    env.PLAYWRIGHT_PROVENANCE_FILE || 'playwright-report/provenance.json',
  );
  const outDir = path.resolve(repoRoot, env.OUT_DIR || '.test-report/site');
  const extraLiterals = SECRET_ENV_KEYS.map((key) => env[key]).filter(Boolean);

  const { summary } = await generateReportSite({
    resultsJsonPath,
    provenanceJsonPath,
    outDir,
    suite: env.SUITE || '',
    extraLiterals,
    title: env.REPORT_TITLE || 'Tumbass E2E Tests',
    subtitle: env.REPORT_SUBTITLE || 'Playwright + BDD Staging Verification Suite',
    scopeNote:
      env.REPORT_SCOPE_NOTE ||
      'Live browser E2E against isolated Tumbass staging surfaces (staging.tumbass.my.id, banyubening-staging.tumbass.my.id, admin-staging.tumbass.my.id).',
    pagesUrl: env.PAGES_URL || '',
    fetchHistory: env.FETCH_HISTORY === 'true',
    stepOutcomes: {
      validate: env.STEP_VALIDATE,
      generate: env.STEP_GENERATE,
      typecheck: env.STEP_TYPECHECK,
      test: env.STEP_TEST,
      verify: env.STEP_VERIFY,
    },
    githubContext: buildGithubContext(env),
    stepSummaryPath: env.GITHUB_STEP_SUMMARY || '',
  });

  console.log(
    `Generated E2E report (${summary.status}): ${summary.counts.passed}/${summary.counts.selected} passed across ${summary.counts.filesTotal} feature(s) -> ${outDir}`,
  );
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Failed to build E2E test report:', err);
    process.exit(1);
  });
}

module.exports = {
  buildGithubContext,
  escapeHtml,
  formatDuration,
  formatWibTimestamp,
  generateReportSite,
  mergeRunHistory,
  normalizeFeaturePath,
  parsePlaywrightReport,
  redactSensitiveText,
  renderHtml,
  renderMarkdownSummary,
  resolveOverallStatus,
  stripAnsi,
};
