import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test } from '../../fixtures';
import { StaffPage } from '../../pages/StaffPage';
import { env } from '../../support/env';
import { fetchCsrfToken } from '../../support/csrf.helper';

const { When, Then } = createBdd(test);

When('the logged-in owner opens the staff management page', async ({ ownerPage }) => {
  const staff = new StaffPage(ownerPage);
  await staff.goto();
});

Then('the staff management page loads without errors', async ({ ownerPage }) => {
  const staff = new StaffPage(ownerPage);
  await staff.expectLoaded();
});

Then(
  'the owner sees the {string} staff management scope with at least one account',
  async ({ ownerPage }, roleLabel: string) => {
    const staff = new StaffPage(ownerPage);
    await staff.expectScopeHeading(roleLabel as 'Admin' | 'Kasir');
    await staff.expectAtLeastOneAccountVisible();
  },
);

When(
  'the owner opens the create {string} modal and submits empty form',
  async ({ ownerPage }, roleLabel: string) => {
    const staff = new StaffPage(ownerPage);
    await staff.openCreateModalAndSubmitEmpty(roleLabel as 'Admin' | 'Kasir');
  },
);

When(
  'the owner opens the first staff {string} modal and submits {string}',
  async ({ ownerPage }, action: string, value: string) => {
    const staff = new StaffPage(ownerPage);
    await staff.openFirstRowActionModalAndSubmitInvalid(
      action as 'Password' | 'PIN',
      value,
    );
  },
);

Then(
  'the owner sees staff validation message {string}',
  async ({ ownerPage }, message: string) => {
    const staff = new StaffPage(ownerPage);
    await staff.expectValidationMessage(message);
  },
);

When('the logged-in admin opens the staff management page', async ({ adminPage }) => {
  const staff = new StaffPage(adminPage);
  await staff.goto();
});

Then(
  'the admin sees the staff management page loaded without errors',
  async ({ adminPage }) => {
    const staff = new StaffPage(adminPage);
    await staff.expectLoaded();
  },
);

Then(
  'the admin sees the {string} staff management scope with at least one account',
  async ({ adminPage }, roleLabel: string) => {
    const staff = new StaffPage(adminPage);
    await staff.expectScopeHeading(roleLabel as 'Admin' | 'Kasir');
    await staff.expectAtLeastOneAccountVisible();
  },
);

When(
  'the admin opens the create {string} modal and submits empty form',
  async ({ adminPage }, roleLabel: string) => {
    const staff = new StaffPage(adminPage);
    await staff.openCreateModalAndSubmitEmpty(roleLabel as 'Admin' | 'Kasir');
  },
);

Then(
  'the admin sees staff validation message {string}',
  async ({ adminPage }, message: string) => {
    const staff = new StaffPage(adminPage);
    await staff.expectValidationMessage(message);
  },
);

When(
  'an unauthenticated client sends GET {string} to the staff API',
  async ({ request, scenarioState }, apiPath: string) => {
    const res = await request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in cashier sends GET {string} to the staff API',
  async ({ cashierPage, scenarioState }, apiPath: string) => {
    const res = await cashierPage.request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
    scenarioState.lastResponseBody = (await res.json()) as Record<string, unknown>;
  },
);

Then(
  'the staff API returns an empty staff list for the cashier',
  async ({ scenarioState }) => {
    expect(scenarioState.lastResponseStatus).toBe(200);
    const body = scenarioState.lastResponseBody as {
      data?: unknown[];
      meta?: { total?: number };
    };
    expect(Array.isArray(body?.data)).toBe(true);
    expect(body?.data?.length ?? -1).toBe(0);
    expect(body?.meta?.total).toBe(0);
  },
);

When(
  'the logged-in cashier attempts to create a staff account with role {string}',
  async ({ cashierPage, scenarioState }, role: string) => {
    const csrf = await fetchCsrfToken(cashierPage);
    const res = await cashierPage.request.post(`${env.tenantBaseUrl}/api/v1/staff`, {
      headers: { 'x-csrf-token': csrf },
      data: {
        displayName: 'Unauthorized Staff',
        email: `unauth-staff-${Date.now()}@tumbass.my.id`,
        password: 'password123',
        pin: '1234',
        role,
      },
    });
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in admin attempts to create a staff account with role {string}',
  async ({ adminPage, scenarioState }, role: string) => {
    const csrf = await fetchCsrfToken(adminPage);
    const res = await adminPage.request.post(`${env.tenantBaseUrl}/api/v1/staff`, {
      headers: { 'x-csrf-token': csrf },
      data: {
        displayName: 'Cross Role Test',
        email: `crossrole-${Date.now()}@tumbass.my.id`,
        password: 'password123',
        pin: '1234',
        role,
      },
    });
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in owner attempts to create a staff account with role {string}',
  async ({ ownerPage, scenarioState }, role: string) => {
    const csrf = await fetchCsrfToken(ownerPage);
    const res = await ownerPage.request.post(`${env.tenantBaseUrl}/api/v1/staff`, {
      headers: { 'x-csrf-token': csrf },
      data: {
        displayName: 'Cross Role Test',
        email: `crossrole-${Date.now()}@tumbass.my.id`,
        password: 'password123',
        pin: '1234',
        role,
      },
    });
    scenarioState.lastResponseStatus = res.status();
  },
);

Then(
  'the staff API rejects the request with HTTP status {int}',
  async ({ scenarioState }, expectedStatus: number) => {
    expect(scenarioState.lastResponseStatus).toBe(expectedStatus);
  },
);
