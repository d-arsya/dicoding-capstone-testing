import { createBdd } from 'playwright-bdd';
import { expect } from '@playwright/test';
import { test } from '../../fixtures';
import { CashierPosPage } from '../../pages/CashierPosPage';
import { CustomerMenuPage } from '../../pages/CustomerMenuPage';
import { CustomerReviewPage } from '../../pages/CustomerReviewPage';
import { OrderTrackingPage } from '../../pages/OrderTrackingPage';
import { ReviewFilterLabel, ReviewsDashboardPage } from '../../pages/ReviewsDashboardPage';
import { env } from '../../support/env';
import { fetchCsrfToken } from '../../support/csrf.helper';

const { Given, When, Then } = createBdd(test);

Given(
  'a customer has a paid order ready for review',
  async ({ page, cashierPage, scenarioState }) => {
    const menu = new CustomerMenuPage(page);
    await menu.goto(scenarioState.tableToken!);
    await menu.expectCatalogLoaded();
    await menu.addFirstAvailableItem();
    scenarioState.orderToken = await menu.checkout({
      customerPhone: `+62814${Date.now().toString().slice(-8)}`,
      customerName: 'Tamu Review E2E',
      method: 'cash',
    });
    const tracking = new OrderTrackingPage(page);
    scenarioState.invoiceNumber = await tracking.getInvoiceNumber();

    const pos = new CashierPosPage(cashierPage);
    await pos.goto();
    await pos.ensureShiftOpen();
    await pos.confirmCashForLatestOrder(scenarioState.invoiceNumber);

    await tracking.goto(scenarioState.orderToken);
  },
);

Given(
  'a customer has submitted a paid order review with comment {string}',
  async ({ page, cashierPage, scenarioState }, comment: string) => {
    const menu = new CustomerMenuPage(page);
    await menu.goto(scenarioState.tableToken!);
    await menu.expectCatalogLoaded();
    await menu.addFirstAvailableItem();
    scenarioState.orderToken = await menu.checkout({
      customerPhone: `+62815${Date.now().toString().slice(-8)}`,
      customerName: 'Tamu Sentimen E2E',
      method: 'cash',
    });
    scenarioState.invoiceNumber = await new OrderTrackingPage(page).getInvoiceNumber();

    const pos = new CashierPosPage(cashierPage);
    await pos.goto();
    await pos.ensureShiftOpen();
    await pos.confirmCashForLatestOrder(scenarioState.invoiceNumber);

    const reviewPage = new CustomerReviewPage(page);
    await reviewPage.goto(scenarioState.orderToken);
    await reviewPage.selectRating(2);
    await reviewPage.fillComment(comment);
    await reviewPage.submit();
    await reviewPage.expectThanksVisible();
    scenarioState.lastReviewComment = comment;
  },
);

When('the customer views the order tracking page', async ({ page, scenarioState }) => {
  const tracking = new OrderTrackingPage(page);
  await tracking.goto(scenarioState.orderToken!);
});

When('the customer reloads the order tracking page', async ({ page, scenarioState }) => {
  const tracking = new OrderTrackingPage(page);
  await tracking.goto(scenarioState.orderToken!);
});

Then('the review call-to-action card is not visible', async ({ page }) => {
  const tracking = new OrderTrackingPage(page);
  await tracking.expectReviewCtaHidden();
});

Then('the review call-to-action card is visible', async ({ page }) => {
  const tracking = new OrderTrackingPage(page);
  await tracking.expectReviewCtaVisible();
});

When(
  'the customer clicks star {int} on the review call-to-action card',
  async ({ page }, star: number) => {
    const tracking = new OrderTrackingPage(page);
    await tracking.clickStarOnCta(star);
  },
);

When(
  'the customer switches review language to {string} and back to {string}',
  async ({ page }, first: string, second: string) => {
    const review = new CustomerReviewPage(page);
    await review.switchLanguage(first as 'en' | 'id');
    await review.switchLanguage(second as 'en' | 'id');
  },
);

When(
  'the customer selects tag {string} and writes comment {string}',
  async ({ page, scenarioState }, tagLabel: string, comment: string) => {
    const review = new CustomerReviewPage(page);
    await review.toggleTag(tagLabel);
    await review.fillComment(comment);
    scenarioState.lastReviewComment = comment;
  },
);

When('the customer submits the review', async ({ page }) => {
  const review = new CustomerReviewPage(page);
  await review.submit();
});

Then('the customer sees the review thank-you confirmation screen', async ({ page }) => {
  const review = new CustomerReviewPage(page);
  await review.expectThanksVisible();
});

When('the customer revisits the order review page', async ({ page, scenarioState }) => {
  const review = new CustomerReviewPage(page);
  await review.goto(scenarioState.orderToken!);
});

Then('the customer sees the already-reviewed summary screen', async ({ page }) => {
  const review = new CustomerReviewPage(page);
  await review.expectAlreadyReviewedVisible();
});

When('an admin opens the reviews dashboard', async ({ adminPage }) => {
  const dashboard = new ReviewsDashboardPage(adminPage);
  await dashboard.goto();
});

Then(
  'the review appears in the list with an AI sentiment badge',
  async ({ adminPage, scenarioState }) => {
    const dashboard = new ReviewsDashboardPage(adminPage);
    await dashboard.waitForReviewWithComment(scenarioState.lastReviewComment!);
  },
);

When(
  'the admin fixes the manual sentiment label of that review to {string}',
  async ({ adminPage, scenarioState }, label: string) => {
    const dashboard = new ReviewsDashboardPage(adminPage);
    await dashboard.openReviewAndFixLabel(
      scenarioState.lastReviewComment!,
      label as 'Positif' | 'Netral' | 'Negatif',
    );
  },
);

Then(
  'the review displays the manual sentiment override indicator',
  async ({ adminPage }) => {
    await expect(adminPage.getByText(/manual/i).first()).toBeVisible();
  },
);

When('the admin filters reviews by {string}', async ({ adminPage }, filter: string) => {
  const dashboard = new ReviewsDashboardPage(adminPage);
  await dashboard.filterBy(
    filter as 'Semua' | 'Negatif' | 'Perlu dicek' | 'Positif' | 'Netral',
  );
});

When('the admin clicks the export dataset CSV button', async ({ adminPage }) => {
  const dashboard = new ReviewsDashboardPage(adminPage);
  await dashboard.clickExportCsv();
});

Then('the reviews dashboard remains responsive without errors', async ({ adminPage }) => {
  await expect(
    adminPage.getByRole('heading', { name: /ulasan pelanggan/i }),
  ).toBeVisible();
});

When(
  'a customer opens the review page with invalid token {string}',
  async ({ page }, token: string) => {
    const review = new CustomerReviewPage(page);
    await review.goto(token);
  },
);

Then('the customer sees the unpaid order review guard', async ({ page }) => {
  const review = new CustomerReviewPage(page);
  await review.expectUnpaidOrderGuardVisible();
});

Then('the customer sees the review order not found screen', async ({ page }) => {
  const review = new CustomerReviewPage(page);
  await review.expectOrderNotFoundVisible();
});

When('the customer selects review star {int}', async ({ page }, star: number) => {
  const review = new CustomerReviewPage(page);
  await review.selectRating(star);
});

When(
  'a duplicate review POST is sent for that order token',
  async ({ request, scenarioState }) => {
    const res = await request.post(
      `${env.publicBaseUrl}/api/v1/public/orders/${encodeURIComponent(scenarioState.orderToken!)}/review`,
      {
        data: { rating: 5, tags: [] },
      },
    );
    scenarioState.lastResponseStatus = res.status();
  },
);

When('the logged-in owner opens the reviews dashboard', async ({ ownerPage }) => {
  const dashboard = new ReviewsDashboardPage(ownerPage);
  await dashboard.goto();
});

When('the owner opens the first review item', async ({ ownerPage }) => {
  const dashboard = new ReviewsDashboardPage(ownerPage);
  await dashboard.openFirstReviewItem();
});

Then(
  'the owner sees read-only review controls without save label button',
  async ({ ownerPage }) => {
    const dashboard = new ReviewsDashboardPage(ownerPage);
    await dashboard.expectOwnerReadOnly();
  },
);

When(
  'an unauthenticated client sends GET {string} to the reviews API',
  async ({ request, scenarioState }, apiPath: string) => {
    const res = await request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in cashier sends GET {string} to the reviews API',
  async ({ cashierPage, scenarioState }, apiPath: string) => {
    const res = await cashierPage.request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in owner sends PATCH {string} with CSRF token',
  async ({ ownerPage, scenarioState }, apiPath: string) => {
    const csrf = await fetchCsrfToken(ownerPage);
    const res = await ownerPage.request.patch(`${env.tenantBaseUrl}${apiPath}`, {
      headers: { 'x-csrf-token': csrf },
      data: { sentiment: 'neutral' },
    });
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in owner sends POST {string} with CSRF token',
  async ({ ownerPage, scenarioState }, apiPath: string) => {
    const csrf = await fetchCsrfToken(ownerPage);
    const res = await ownerPage.request.post(`${env.tenantBaseUrl}${apiPath}`, {
      headers: { 'x-csrf-token': csrf },
    });
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'a public review POST is sent for token {string} with rating {int}',
  async ({ request, scenarioState }, token: string, rating: number) => {
    const res = await request.post(
      `${env.publicBaseUrl}/api/v1/public/orders/${encodeURIComponent(token)}/review`,
      {
        data: { rating, tags: [] },
      },
    );
    scenarioState.lastResponseStatus = res.status();
  },
);

Then(
  'the reviews API rejects the request with HTTP status {int}',
  async ({ scenarioState }, expectedStatus: number) => {
    expect(scenarioState.lastResponseStatus).toBe(expectedStatus);
  },
);

Then(
  'the admin sees the chat complaints section on the reviews page',
  async ({ adminPage }) => {
    await expect(
      adminPage.getByText(/keluhan dari asisten chat/i).first(),
    ).toBeVisible({ timeout: 15_000 });
  },
);

Then(
  'the owner sees the chat complaints section on the reviews page',
  async ({ ownerPage }) => {
    await expect(
      ownerPage.getByText(/keluhan dari asisten chat/i).first(),
    ).toBeVisible({ timeout: 15_000 });
  },
);
