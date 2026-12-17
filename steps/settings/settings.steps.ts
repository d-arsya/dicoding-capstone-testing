import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test } from '../../fixtures';
import {
  StoreSettingsPage,
  StoreSettingsSection,
} from '../../pages/StoreSettingsPage';
import { env } from '../../support/env';
import { fetchCsrfToken } from '../../support/csrf.helper';

const { When, Then } = createBdd(test);

When(
  'the logged-in owner opens the store settings {string} section',
  async ({ ownerPage }, section: string) => {
    const settings = new StoreSettingsPage(ownerPage);
    await settings.gotoSection(section as StoreSettingsSection);
  },
);

Then(
  'the store settings {string} section loads without errors',
  async ({ ownerPage }, section: string) => {
    const settings = new StoreSettingsPage(ownerPage);
    await settings.expectSectionLoaded(section as StoreSettingsSection);
  },
);

When('the owner submits tax rate {string}', async ({ ownerPage }, rate: string) => {
  const settings = new StoreSettingsPage(ownerPage);
  await settings.submitTaxRate(rate);
});

Then(
  'the owner sees store settings validation message {string}',
  async ({ ownerPage }, message: string) => {
    const settings = new StoreSettingsPage(ownerPage);
    await settings.expectValidationMessage(message);
  },
);

When(
  'the logged-in admin opens the store settings {string} section',
  async ({ adminPage }, section: string) => {
    const settings = new StoreSettingsPage(adminPage);
    await settings.gotoSection(section as StoreSettingsSection);
  },
);

Then(
  'the admin sees the store settings {string} section loaded without errors',
  async ({ adminPage }, section: string) => {
    const settings = new StoreSettingsPage(adminPage);
    await settings.expectSectionLoaded(section as StoreSettingsSection);
  },
);

When(
  'the admin searches store products for {string}',
  async ({ adminPage }, query: string) => {
    const settings = new StoreSettingsPage(adminPage);
    await settings.searchProducts(query);
  },
);

When(
  'the admin opens the new category modal and submits empty form',
  async ({ adminPage }) => {
    const settings = new StoreSettingsPage(adminPage);
    await settings.openNewCategoryModalAndSubmitEmpty();
  },
);

When('the admin opens the new product editor page', async ({ adminPage }) => {
  const settings = new StoreSettingsPage(adminPage);
  await settings.openNewProductEditor();
});

Then(
  'the admin sees the new product editor loaded without errors',
  async ({ adminPage }) => {
    await expect(adminPage).toHaveURL(/\/settings\/products\/new/, { timeout: 10_000 });
    await expect(adminPage.getByText(/terjadi kesalahan tak terduga/i)).toHaveCount(0);
  },
);

When(
  'the admin searches store tables for {string}',
  async ({ adminPage }, query: string) => {
    const settings = new StoreSettingsPage(adminPage);
    await settings.searchTables(query);
  },
);

When(
  'the admin opens the new table modal and submits empty form',
  async ({ adminPage }) => {
    const settings = new StoreSettingsPage(adminPage);
    await settings.openNewTableModalAndSubmitEmpty();
  },
);

Then(
  'the admin sees store settings validation message {string}',
  async ({ adminPage }, message: string) => {
    const settings = new StoreSettingsPage(adminPage);
    await settings.expectValidationMessage(message);
  },
);

When(
  'an unauthenticated client sends GET {string} to the settings API',
  async ({ request, scenarioState }, apiPath: string) => {
    const res = await request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in cashier sends GET {string} to the settings API',
  async ({ cashierPage, scenarioState }, apiPath: string) => {
    const res = await cashierPage.request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in owner sends GET {string} to the settings API',
  async ({ ownerPage, scenarioState }, apiPath: string) => {
    const res = await ownerPage.request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

Then(
  'the settings API rejects the request with HTTP status {int}',
  async ({ scenarioState }, expectedStatus: number) => {
    expect(scenarioState.lastResponseStatus).toBe(expectedStatus);
  },
);

Then(
  'the settings API responds with HTTP status {int}',
  async ({ scenarioState }, expectedStatus: number) => {
    expect(scenarioState.lastResponseStatus).toBe(expectedStatus);
  },
);

When(
  'an unauthenticated client sends GET {string} to the recommendation API',
  async ({ request, scenarioState }, apiPath: string) => {
    const res = await request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in cashier sends GET {string} to the recommendation API',
  async ({ cashierPage, scenarioState }, apiPath: string) => {
    const res = await cashierPage.request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in owner sends GET {string} to the recommendation API',
  async ({ ownerPage, scenarioState }, apiPath: string) => {
    const res = await ownerPage.request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in owner sends PATCH {string} to the recommendation API',
  async ({ ownerPage, scenarioState }, apiPath: string) => {
    const csrf = await fetchCsrfToken(ownerPage);
    const res = await ownerPage.request.patch(`${env.tenantBaseUrl}${apiPath}`, {
      headers: { 'x-csrf-token': csrf },
      data: { role: 'main' },
    });
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in owner sends PUT {string} to the recommendation API',
  async ({ ownerPage, scenarioState }, apiPath: string) => {
    const csrf = await fetchCsrfToken(ownerPage);
    const res = await ownerPage.request.put(`${env.tenantBaseUrl}${apiPath}`, {
      headers: { 'x-csrf-token': csrf },
      data: { isFeatured: true, companionMenuItemIds: [] },
    });
    scenarioState.lastResponseStatus = res.status();
  },
);

Then(
  'the recommendation API rejects the request with HTTP status {int}',
  async ({ scenarioState }, expectedStatus: number) => {
    expect(scenarioState.lastResponseStatus).toBe(expectedStatus);
  },
);

Then(
  'the recommendation API responds with HTTP status {int}',
  async ({ scenarioState }, expectedStatus: number) => {
    expect(scenarioState.lastResponseStatus).toBe(expectedStatus);
  },
);

When('the admin submits the empty product editor form', async ({ adminPage }) => {
  const settings = new StoreSettingsPage(adminPage);
  await settings.submitEmptyProductEditor();
});

When(
  'the admin opens the first existing product editor page',
  async ({ adminPage }) => {
    const settings = new StoreSettingsPage(adminPage);
    await settings.openFirstExistingProductEditor();
  },
);

Then(
  'the admin sees the existing product editor with image and recommendation panels',
  async ({ adminPage }) => {
    await expect(
      adminPage.getByRole('heading', { name: /gambar produk/i }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      adminPage.getByText(/rekomendasi|pendamping|unggulan/i).first(),
    ).toBeVisible({ timeout: 15_000 });
  },
);

When(
  'the logged-in owner navigates to tenant path {string}',
  async ({ ownerPage }, path: string) => {
    await ownerPage.goto(`${env.tenantBaseUrl}${path}`, {
      waitUntil: 'domcontentloaded',
    });
  },
);

Then(
  'the owner browser redirects to tenant path {string}',
  async ({ ownerPage }, expectedPath: string) => {
    await expect(ownerPage).toHaveURL(new RegExp(expectedPath), {
      timeout: 15_000,
    });
  },
);
