import { createBdd } from 'playwright-bdd';
import { expect } from '@playwright/test';
import { randomUUID } from 'crypto';
import { test } from '../../fixtures';
import { CashierPosPage } from '../../pages/CashierPosPage';
import { CustomerMenuPage } from '../../pages/CustomerMenuPage';
import { OrderTrackingPage } from '../../pages/OrderTrackingPage';
import { env } from '../../support/env';
import { fetchCsrfToken } from '../../support/csrf.helper';

const { Given, When, Then } = createBdd(test);

Given(
  'a customer has created a pending {string} order',
  async ({ page, scenarioState }, method: string) => {
    const menu = new CustomerMenuPage(page);
    await menu.goto(scenarioState.tableToken!);
    await menu.expectCatalogLoaded();
    await menu.addFirstAvailableItem();
    scenarioState.orderToken = await menu.checkout({
      customerPhone: `+62813${Date.now().toString().slice(-8)}`,
      customerName: 'Tamu Kasir E2E',
      method: method === 'qris' ? 'qris' : 'cash',
    });
    scenarioState.invoiceNumber = await new OrderTrackingPage(page).getInvoiceNumber();
  },
);

When(
  'the cashier opens the cashier POS page and ensures a shift is open',
  async ({ cashierPage }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.goto();
    await pos.ensureShiftOpen();
  },
);

When(
  'the cashier ensures the shift is closed on the POS page',
  async ({ cashierPage }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.goto();
    await pos.ensureShiftClosed();
  },
);

When(
  'the cashier opens the cashier POS page and ensures a shift is closed',
  async ({ cashierPage }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.goto();
    await pos.ensureShiftClosed();
  },
);

When(
  'the cashier opens a new shift with opening cash {string}',
  async ({ cashierPage }, openingCash: string) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.ensureShiftOpen(openingCash);
  },
);

When(
  'the cashier closes the active shift with counted cash {string}',
  async ({ cashierPage }, countedCash: string) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.ensureShiftClosed(countedCash);
  },
);

Then(
  'the cashier shift status shows an active open shift',
  async ({ cashierPage }) => {
    await expect(
      cashierPage.getByRole('button', { name: /tutup shift/i }),
    ).toBeVisible({ timeout: 10_000 });
  },
);

Then(
  'the cashier shift status shows the shift is closed',
  async ({ cashierPage }) => {
    await expect(
      cashierPage.getByRole('button', { name: /buka shift/i }),
    ).toBeVisible({ timeout: 10_000 });
  },
);

When(
  'the cashier selects the pending order in the payment queue',
  async ({ cashierPage, scenarioState }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.selectQueue('Menunggu pembayaran');
    await pos.selectOrderByInvoice(scenarioState.invoiceNumber!);
  },
);

Then(
  'the cashier sees the closed shift warning and disabled order actions',
  async ({ cashierPage }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.expectClosedShiftGuardVisible();
  },
);

When(
  'the cashier switches across all order queue tabs',
  async ({ cashierPage }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.selectQueue('Menunggu pembayaran');
    await pos.selectQueue('Sedang diproses');
    await pos.selectQueue('Semua aktif');
    const refreshBtn = cashierPage.getByRole('button', { name: /perbarui/i });
    await expect(refreshBtn).toBeVisible();
    await refreshBtn.click();
  },
);

Then('each queue tab becomes active without errors', async ({ cashierPage }) => {
  await expect(cashierPage.locator('main')).toBeVisible();
  await expect(
    cashierPage.getByText(/terjadi kesalahan tak terduga/i),
  ).toHaveCount(0);
});

When(
  'the cashier confirms cash payment for the latest pending order',
  async ({ cashierPage, scenarioState }) => {
    const pos = new CashierPosPage(cashierPage);
    if (!/\/cashier(?:\?|$)/.test(cashierPage.url())) {
      await pos.goto();
    }
    await pos.ensureShiftOpen();
    await pos.confirmCashForLatestOrder(scenarioState.invoiceNumber);
  },
);

When(
  'the cashier advances the order through fulfillment statuses',
  async ({ cashierPage, scenarioState }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.transitionOrderToDelivered(scenarioState.invoiceNumber);
  },
);

Then(
  'the customer order tracking page reflects the paid and updated fulfillment status',
  async ({ page, scenarioState }) => {
    const tracking = new OrderTrackingPage(page);
    await tracking.goto(scenarioState.orderToken!);
    await tracking.expectStatusVisible(/pesanan selesai/i);
  },
);

When('the cashier opens the void order modal', async ({ cashierPage }) => {
  const pos = new CashierPosPage(cashierPage);
  await pos.openVoidModal();
});

When(
  'the cashier submits void with reason {string} and Owner PIN {string}',
  async ({ cashierPage }, reason: string, pin: string) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.submitVoidModal(reason, pin);
  },
);

When(
  'the cashier submits void with reason {string} and valid Owner PIN',
  async ({ cashierPage }, reason: string) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.submitVoidModal(reason, env.ownerPin);
  },
);

Then(
  'the cashier sees the form validation message {string}',
  async ({ cashierPage }, message: string) => {
    await expect(cashierPage.getByText(message).first()).toBeVisible({
      timeout: 5_000,
    });
  },
);

Then('the cashier sees a void rejection error toast', async ({ cashierPage }) => {
  await expect(
    cashierPage
      .locator('[data-sonner-toast]')
      .or(cashierPage.getByText(/pin|tidak cocok|salah|belum dapat dibatalkan/i))
      .first(),
  ).toBeVisible({ timeout: 10_000 });
});

Then('the order is voided successfully', async ({ cashierPage }) => {
  await expect(
    cashierPage.getByText(/pesanan berhasil dibatalkan/i).first(),
  ).toBeVisible({ timeout: 10_000 });
});

When(
  'the cashier opens the additional order modal',
  async ({ cashierPage }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.openAdditionalOrderModal();
  },
);

When(
  'the cashier submits the additional order without selecting any menu',
  async ({ cashierPage }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.submitAdditionalOrder();
  },
);

When(
  'the cashier adds a menu item in the additional order modal and submits',
  async ({ cashierPage, scenarioState }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.addFirstMenuInAdditionalModal();
    const responsePromise = cashierPage.waitForResponse(
      (res) => res.url().includes('/additional-orders') && res.request().method() === 'POST',
    );
    await pos.submitAdditionalOrder();
    const res = await responsePromise;
    expect(res.status(), `POST /additional-orders returned HTTP ${res.status()}`).toBe(201);
    scenarioState.lastResponseStatus = res.status();
  },
);

Then(
  'the additional order invoice is created successfully',
  async ({ cashierPage, scenarioState }) => {
    expect(scenarioState.lastResponseStatus).toBe(201);
    await expect(
      cashierPage.getByText(/invoice tambahan berhasil dibuat/i).first(),
    ).toBeVisible({ timeout: 10_000 });
  },
);

Then(
  'the print receipt button is not visible for the unpaid order',
  async ({ cashierPage }) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.expectPrintReceiptHidden();
  },
);

When('the cashier opens the receipt for the paid order', async ({ cashierPage, scenarioState }) => {
  const pos = new CashierPosPage(cashierPage);
  expect(scenarioState.invoiceNumber, 'scenario invoice is required').toBeTruthy();
  await pos.selectQueue('Sedang diproses');
  await pos.selectOrderByInvoice(scenarioState.invoiceNumber!);
  const popup = await pos.openReceiptPopup();
  const match = /\/receipt\/([^/?#]+)/.exec(new URL(popup.url()).pathname);
  expect(match?.[1], 'receipt URL must identify an order').toBeTruthy();
  const receiptRes = await cashierPage.request.get(
    env.tenantBaseUrl +
      '/api/v1/orders/' +
      encodeURIComponent(decodeURIComponent(match![1])) +
      '/receipt',
  );
  expect(receiptRes.status()).toBe(200);
  const receiptBody = (await receiptRes.json()) as {
    data?: {
      invoiceNumber?: string;
      grandTotal?: number;
      restaurantName?: string;
    };
  };
  expect(receiptBody.data?.invoiceNumber).toBe(scenarioState.invoiceNumber);
  expect(receiptBody.data?.grandTotal).toEqual(expect.any(Number));
  expect(receiptBody.data?.restaurantName).toBeTruthy();
  const amount = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(receiptBody.data!.grandTotal!);
  await expect(popup.getByText(scenarioState.invoiceNumber!, { exact: true })).toBeVisible();
  await expect(
    popup.getByRole('heading', { name: receiptBody.data!.restaurantName }),
  ).toBeVisible();
  await expect(
    popup.getByText('Total', { exact: true }).locator('..').getByText(amount, { exact: true }),
  ).toBeVisible();
  await expect(popup.getByText(/terima kasih/i)).toBeVisible({
    timeout: 15_000,
  });
  scenarioState.lastResponseBody = {
    receiptUrl: popup.url(),
    receiptInvoiceNumber: receiptBody.data!.invoiceNumber,
    receiptGrandTotal: receiptBody.data!.grandTotal,
  };
  await popup.close();
});

Then(
  'the receipt page displays the restaurant details, invoice number, and thank you note',
  async ({ scenarioState }) => {
    expect(String(scenarioState.lastResponseBody?.receiptUrl ?? '')).toMatch(/\/receipt\//);
    expect(scenarioState.lastResponseBody?.receiptInvoiceNumber).toBe(scenarioState.invoiceNumber);
    expect(scenarioState.lastResponseBody?.receiptGrandTotal).toEqual(expect.any(Number));
  },
);

When(
  'the cashier creates an additional order with {string} payment method',
  async ({ cashierPage, scenarioState }, method: string) => {
    const pos = new CashierPosPage(cashierPage);
    await pos.openAdditionalOrderModal();
    const dialog = cashierPage.getByRole('dialog');
    const trigger = dialog.getByRole('combobox', {
      name: /metode pembayaran/i,
    });
    await expect(trigger).toBeVisible({ timeout: 10_000 });
    await trigger.click();

    const option = cashierPage.getByRole('option', { name: new RegExp(method, 'i') }).first();
    await expect(option).toBeVisible({ timeout: 10_000 });

    await expect(option, 'QRIS must be configured for this settlement scenario').toBeEnabled();
    expect(await option.getAttribute('aria-disabled')).not.toBe('true');
    expect(await option.getAttribute('data-disabled')).toBeNull();
    await option.click();
    await pos.addFirstMenuInAdditionalModal();

    const responsePromise = cashierPage.waitForResponse(
      (res) => res.url().includes('/additional-orders') && res.request().method() === 'POST',
    );
    await pos.submitAdditionalOrder();
    const res = await responsePromise;
    expect(res.status()).toBe(201);
    const body = (await res.json()) as {
      data?: { id?: string; invoiceNumber?: string };
    };
    scenarioState.additionalOrderId = body.data?.id;
    scenarioState.additionalInvoiceNumber = body.data?.invoiceNumber;
    expect(scenarioState.additionalOrderId).toBeTruthy();
    expect(scenarioState.additionalInvoiceNumber).toBeTruthy();
  },
);

Then(
  'the cashier sees the manual QRIS payment panel for the additional order and settles it to paid',
  async ({ cashierPage, scenarioState }) => {
    expect(scenarioState.additionalInvoiceNumber).toBeTruthy();
    const pos = new CashierPosPage(cashierPage);
    await pos.selectQueue('Menunggu pembayaran');
    await pos.selectOrderByInvoice(scenarioState.additionalInvoiceNumber!);
    await pos.expectManualQrisPanelVisible();

    const verifyBtn = cashierPage.getByRole('button', {
      name: /sudah diverifikasi di aplikasi merchant/i,
    });
    await expect(verifyBtn).toBeVisible({ timeout: 10_000 });
    await cashierPage.getByLabel(/saya sudah memverifikasi nominal/i).check();
    await verifyBtn.click();
    await expect(cashierPage.getByText(/pembayaran qris dikonfirmasi/i).first()).toBeVisible({
      timeout: 10_000,
    });

    await pos.selectQueue('Sedang diproses');
    await pos.selectOrderByInvoice(scenarioState.additionalInvoiceNumber!);
    await expect(cashierPage.getByRole('button', { name: /cetak struk/i }).first()).toBeVisible({
      timeout: 10_000,
    });
  },
);

When(
  'an unauthenticated client sends GET {string} to the cashier API',
  async ({ request, scenarioState }, apiPath: string) => {
    const res = await request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in owner sends GET {string} to the cashier API',
  async ({ ownerPage, scenarioState }, apiPath: string) => {
    const res = await ownerPage.request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in admin sends GET {string} to the cashier API',
  async ({ adminPage, scenarioState }, apiPath: string) => {
    const res = await adminPage.request.get(`${env.tenantBaseUrl}${apiPath}`);
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in owner sends POST {string} to the cashier API',
  async ({ ownerPage, scenarioState }, apiPath: string) => {
    const csrf = await fetchCsrfToken(ownerPage);
    const res = await ownerPage.request.post(`${env.tenantBaseUrl}${apiPath}`, {
      headers: {
        'x-csrf-token': csrf,
        'idempotency-key': randomUUID(),
      },
      data: { openingCash: 100000 },
    });
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'the logged-in admin sends POST {string} to the cashier API',
  async ({ adminPage, scenarioState }, apiPath: string) => {
    const csrf = await fetchCsrfToken(adminPage);
    const res = await adminPage.request.post(`${env.tenantBaseUrl}${apiPath}`, {
      headers: {
        'x-csrf-token': csrf,
        'idempotency-key': randomUUID(),
      },
      data: { openingCash: 100000 },
    });
    scenarioState.lastResponseStatus = res.status();
  },
);

Then(
  'the cashier API rejects the request with HTTP status {int}',
  async ({ scenarioState }, expectedStatus: number) => {
    expect(scenarioState.lastResponseStatus).toBe(expectedStatus);
  },
);
