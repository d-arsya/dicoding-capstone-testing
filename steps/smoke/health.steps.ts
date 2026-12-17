import { createBdd } from 'playwright-bdd';
import { expect } from '@playwright/test';
import { test } from '../../fixtures';
import { env } from '../../support/env';

const { When, Then } = createBdd(test);

When('the test checks the backend and AI health endpoints', async ({
  apiHelper,
  scenarioState,
}) => {
  const backend = await apiHelper.checkBackendHealth();
  const ai = await apiHelper.checkAiHealth();
  scenarioState.lastResponseBody = { backend, ai };
});

Then('the backend database integration is up', async ({ scenarioState }) => {
  const backend = scenarioState.lastResponseBody?.backend as {
    success: boolean;
    data: { status: string; integrations?: { database?: { status: string } } };
  };
  expect(backend.success).toBe(true);
  expect(backend.data.status).toBe('ok');
  expect(backend.data.integrations?.database?.status).toBe('up');
});

Then(
  'the AI service reports chatbot enabled and sentiment model ready',
  async ({ scenarioState }) => {
    const ai = scenarioState.lastResponseBody?.ai as {
      status: string;
      chatbot_enabled?: boolean;
      sentiment_ready?: boolean;
    };
    expect(ai.status).toBe('ok');
    expect(ai.chatbot_enabled).toBe(true);
    expect(ai.sentiment_ready).toBe(true);
  },
);

When(
  'an anonymous visitor opens the public, tenant, and platform surfaces',
  async ({ page, scenarioState }) => {
    const results: Record<string, number> = {};
    for (const [key, url] of [
      ['public', `${env.publicBaseUrl}/`],
      ['tenant', `${env.tenantBaseUrl}/login`],
      ['platform', `${env.platformBaseUrl}/platform`],
    ] as const) {
      const res = await page.goto(url);
      results[key] = res?.status() ?? 0;
    }
    scenarioState.lastResponseBody = results;
  },
);

Then('each surface renders its expected entry page', async ({ scenarioState }) => {
  const results = scenarioState.lastResponseBody as Record<string, number>;
  expect(results.public).toBeLessThan(400);
  expect(results.tenant).toBeLessThan(400);
  expect(results.platform).toBeLessThan(400);
});

When(
  'a client queries {string} across public, tenant, platform, and unknown hosts',
  async ({ request, scenarioState }, apiPath: string) => {
    const publicRes = await request.get(`${env.publicBaseUrl}${apiPath}`);
    const tenantRes = await request.get(`${env.tenantBaseUrl}${apiPath}`);
    const platformRes = await request.get(`${env.platformBaseUrl}${apiPath}`);
    const unknownBaseUrl = process.env.UNKNOWN_BASE_URL?.trim();
    const unknownOrigin = new URL(unknownBaseUrl || env.tenantBaseUrl);
    if (unknownBaseUrl) {
      expect(unknownOrigin.protocol, 'staging unknown host must use HTTPS').toBe('https:');
      expect(unknownOrigin.pathname, 'unknown URL must be an origin').toBe('/');
      expect(unknownOrigin.search).toBe('');
      expect(unknownOrigin.hash).toBe('');
      expect(unknownOrigin.username).toBe('');
      expect(unknownOrigin.password).toBe('');
    } else {
      unknownOrigin.hostname = 'unknown-resto.tumbass.localhost';
    }
    expect(
      [env.publicBaseUrl, env.tenantBaseUrl, env.platformBaseUrl].map(
        (baseUrl) => new URL(baseUrl).host,
      ),
    ).not.toContain(unknownOrigin.host);
    const unknownRes = await request.get(`${unknownOrigin.origin}${apiPath}`);

    scenarioState.lastResponseBody = {
      publicJson: await publicRes.json(),
      tenantJson: await tenantRes.json(),
      platformJson: await platformRes.json(),
      unknownStatus: unknownRes.status(),
      unknownJson: await unknownRes.json(),
    };
  },
);

Then(
  'the host context responses match {string}, {string}, {string}, and HTTP {int} {string}',
  async (
    { scenarioState },
    expectedPublic: string,
    expectedTenant: string,
    expectedPlatform: string,
    expectedUnknownStatus: number,
    expectedErrorCode: string,
  ) => {
    const body = scenarioState.lastResponseBody as {
      publicJson: { data?: { surface?: string; tenant?: unknown } };
      tenantJson: { data?: { surface?: string; tenant?: { slug?: string } } };
      platformJson: { data?: { surface?: string; tenant?: unknown } };
      unknownStatus: number;
      unknownJson: { error?: { code?: string } };
    };

    expect(body.publicJson.data?.surface).toBe(expectedPublic);
    expect(body.publicJson.data?.tenant).toBeNull();

    const expectedSlug = new URL(env.tenantBaseUrl).hostname.split('.')[0];
    expect(body.tenantJson.data?.surface).toBe(expectedTenant);
    expect(body.tenantJson.data?.tenant?.slug).toBe(expectedSlug);

    expect(body.platformJson.data?.surface).toBe(expectedPlatform);
    expect(body.platformJson.data?.tenant).toBeNull();

    expect(body.unknownStatus).toBe(expectedUnknownStatus);
    expect(body.unknownJson.error?.code).toBe(expectedErrorCode);
  },
);
