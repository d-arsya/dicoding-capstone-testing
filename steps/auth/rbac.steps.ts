import { createBdd } from 'playwright-bdd';
import { expect, Page } from '@playwright/test';
import { test } from '../../fixtures';
import { ReviewsDashboardPage } from '../../pages/ReviewsDashboardPage';
import { env } from '../../support/env';

const { Given, When, Then } = createBdd(test);

function pageForRole(
  role: string,
  pages: { ownerPage: Page; adminPage: Page; cashierPage: Page },
): Page {
  if (role === 'owner') return pages.ownerPage;
  if (role === 'admin') return pages.adminPage;
  if (role === 'cashier') return pages.cashierPage;
  throw new Error(`Unknown role: ${role}`);
}

When(
  'a logged-in {string} navigates to {string}',
  async ({ ownerPage, adminPage, cashierPage }, role: string, path: string) => {
    const target = pageForRole(role, { ownerPage, adminPage, cashierPage });
    await target.goto(`${env.tenantBaseUrl}${path}`, {
      waitUntil: 'domcontentloaded',
    });
  },
);

Then(
  'the {string} is redirected away from {string}',
  async (
    { ownerPage, adminPage, cashierPage },
    role: string,
    blockedPath: string,
  ) => {
    const target = pageForRole(role, { ownerPage, adminPage, cashierPage });
    await expect(target).not.toHaveURL(new RegExp(`${blockedPath}(?:\\?|$)`), {
      timeout: 10_000,
    });
    await expect(target).toHaveURL(/\/(app|dashboard|login)/, {
      timeout: 10_000,
    });
  },
);

Given('a logged-in owner opens the reviews dashboard', async ({ ownerPage }) => {
  const reviews = new ReviewsDashboardPage(ownerPage);
  await reviews.goto();
});

Then(
  'the owner sees read-only sentiment controls without manual relabel mutation',
  async ({ ownerPage }) => {
    const firstCard = ownerPage.locator('main .cursor-pointer').first();
    await expect(
      firstCard,
      'a review fixture is required to prove read-only detail controls',
    ).toBeVisible({ timeout: 15_000 });
    await firstCard.click();
    const reviews = new ReviewsDashboardPage(ownerPage);
    await reviews.expectOwnerReadOnly();
  },
);
