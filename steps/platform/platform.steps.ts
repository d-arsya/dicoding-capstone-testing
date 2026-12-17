import { createBdd } from 'playwright-bdd';
import { expect, request as playwrightRequest } from '@playwright/test';
import { test } from '../../fixtures';
import { PlatformAdminPage } from '../../pages/PlatformAdminPage';
import { env } from '../../support/env';

const { Given, When, Then } = createBdd(test);

Given(
  'the platform admin is logged into the platform console',
  async ({ platformPage }) => {
    const platform = new PlatformAdminPage(platformPage);
    await platform.gotoTenants();
  },
);

When('the platform admin opens the tenants page', async ({ platformPage }) => {
  const platform = new PlatformAdminPage(platformPage);
  await platform.gotoTenants();
});

Then(
  'the platform admin sees the registered tenant list',
  async ({ platformPage }) => {
    await expect(
      platformPage.getByText(/banyu bening/i).locator('visible=true').first(),
    ).toBeVisible({ timeout: 10_000 });
  },
);

When(
  'the platform admin searches tenants for {string}',
  async ({ platformPage }, keyword: string) => {
    const platform = new PlatformAdminPage(platformPage);
    await platform.searchTenants(keyword);
  },
);

When(
  'the platform admin opens the first tenant detail page',
  async ({ platformPage }) => {
    const platform = new PlatformAdminPage(platformPage);
    await platform.openFirstTenantDetail();
  },
);

Then(
  'the platform tenant detail page loads without errors',
  async ({ platformPage }) => {
    await expect(platformPage.locator('main')).toBeVisible();
    await expect(
      platformPage.getByText(/terjadi kesalahan tak terduga/i),
    ).toHaveCount(0);
  },
);

When(
  'the platform admin opens the create tenant modal and submits empty form',
  async ({ platformPage }) => {
    const platform = new PlatformAdminPage(platformPage);
    await platform.openCreateTenantModal();
    await platform.submitCreateTenantModal();
  },
);

Then(
  'the create tenant modal shows validation errors',
  async ({ platformPage }) => {
    const dialog = platformPage.getByRole('dialog');
    await expect(
      dialog
        .getByText(/wajib diisi|email yang valid|minimal 8 karakter|pin harus 4 digit/i)
        .first(),
    ).toBeVisible({ timeout: 5_000 });
  },
);

When(
  'the platform admin opens the assistant usage page',
  async ({ platformPage }) => {
    const platform = new PlatformAdminPage(platformPage);
    await platform.gotoAssistant();
  },
);

Then(
  'the platform admin sees the cross-tenant AI assistant summary',
  async ({ platformPage }) => {
    await expect(
      platformPage.getByRole('heading', {
        name: /pemakaian asisten belum dapat dimuat/i,
      }),
    ).toHaveCount(0);
    await expect(
      platformPage.getByText('Tenant dengan asisten aktif', { exact: true }).first(),
    ).toBeVisible({ timeout: 10_000 });
  },
);

When(
  'the platform admin opens the first tenant assistant detail page',
  async ({ platformPage }) => {
    const platform = new PlatformAdminPage(platformPage);
    await platform.openFirstAssistantTenantDetail();
  },
);

Then(
  'the platform assistant tenant detail page loads without errors',
  async ({ platformPage }) => {
    await expect(platformPage.locator('main')).toBeVisible();
    await expect(
      platformPage.getByText(/terjadi kesalahan tak terduga/i),
    ).toHaveCount(0);
  },
);

When(
  'the platform admin opens the platform sentiment page',
  async ({ platformPage }) => {
    const platform = new PlatformAdminPage(platformPage);
    await platform.gotoSentiment();
  },
);

Then(
  'the platform admin sees the active sentiment model status and KPI summary',
  async ({ platformPage }) => {
    await expect(
      platformPage.getByText(/layanan model sentimen/i),
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      platformPage.getByText(/override rate admin/i),
    ).toBeVisible({ timeout: 10_000 });
  },
);

Then(
  'the platform admin sees aggregated tenant rows without raw customer comments',
  async ({ platformPage }) => {
    await expect(platformPage.getByText(/tanpa pii/i)).toBeVisible({
      timeout: 10_000,
    });
    await expect(platformPage.getByText(/ringkasan per tenant/i)).toBeVisible({
      timeout: 10_000,
    });
  },
);

When(
  'the platform admin switches sentiment period across {string}, {string}, {string}, and {string}',
  async (
    { platformPage },
    p1: string,
    p2: string,
    p3: string,
    p4: string,
  ) => {
    const platform = new PlatformAdminPage(platformPage);
    for (const label of [p1, p2, p3, p4]) {
      await platform.selectSentimentPeriod(
        label as '7 Hari' | '30 Hari' | '90 Hari' | '1 Tahun',
      );
    }
  },
);

When(
  'the platform admin opens the first tenant sentiment detail page',
  async ({ platformPage }) => {
    const platform = new PlatformAdminPage(platformPage);
    await platform.openFirstTenantSentimentDetail();
  },
);

Then(
  'the platform admin sees rating distribution and model version breakdown',
  async ({ platformPage }) => {
    await expect(
      platformPage.getByText(/distribusi rating bintang/i),
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      platformPage.getByText(/breakdown per versi model/i),
    ).toBeVisible({ timeout: 10_000 });
  },
);

When(
  'the platform admin clicks the reload model S3 button',
  async ({ platformPage }) => {
    const platform = new PlatformAdminPage(platformPage);
    await platform.clickReloadSentimentModel();
  },
);

Then(
  'the platform admin receives feedback for the model reload request',
  async ({ platformPage }) => {
    await expect(
      platformPage
        .getByText(/berhasil dimuat ulang|gagal memuat ulang|tidak tersedia|gagal/i)
        .or(platformPage.locator('[data-sonner-toast]'))
        .first(),
    ).toBeVisible({ timeout: 25_000 });
  },
);

When(
  'an unauthenticated API client calls GET {string} on the platform host',
  async ({ scenarioState }, apiPath: string) => {
    const ctx = await playwrightRequest.newContext({
      baseURL: env.platformBaseUrl,
    });
    try {
      const res = await ctx.get(apiPath);
      scenarioState.lastResponseStatus = res.status();
    } finally {
      await ctx.dispose();
    }
  },
);

When(
  'the platform admin opens legacy platform path {string}',
  async ({ platformPage }, legacyPath: string) => {
    await platformPage.goto(`${env.platformBaseUrl}${legacyPath}`, {
      waitUntil: 'domcontentloaded',
    });
  },
);

Then(
  'the platform browser redirects to {string}',
  async ({ platformPage }, expectedPath: string) => {
    await expect(platformPage).toHaveURL(new RegExp(expectedPath), {
      timeout: 15_000,
    });
  },
);
