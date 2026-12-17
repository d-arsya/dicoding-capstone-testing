import { createBdd } from 'playwright-bdd';
import { expect } from '@playwright/test';
import { test } from '../../fixtures';
import { CustomerMenuPage } from '../../pages/CustomerMenuPage';
import { OrderTrackingPage } from '../../pages/OrderTrackingPage';
import { env } from '../../support/env';
import { fetchCsrfToken } from '../../support/csrf.helper';

const { Given, When, Then } = createBdd(test);

let tableTokenCursor = 0;

async function resolveTableToken(adminPage: import('@playwright/test').Page): Promise<string> {
  if (env.seededTableToken) {
    const tokens = env.seededTableToken
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const chosen = tokens[tableTokenCursor % tokens.length];
    tableTokenCursor += 1;
    return chosen;
  }

  await adminPage.goto(`${env.tenantBaseUrl}/settings/tables`, {
    waitUntil: 'domcontentloaded',
  });
  const menuLink = adminPage.locator('a[href*="/menu/"]').first();
  if (await menuLink.isVisible({ timeout: 5000 }).catch(() => false)) {
    const href = await menuLink.getAttribute('href');
    const match = /\/menu\/([^/?#]+)/.exec(href ?? '');
    if (match?.[1]) return match[1];
  }
  throw new Error(
    'SEEDED_TABLE_TOKEN kosong dan link /menu/<token> tidak ditemukan di /settings/tables.',
  );
}

Given(
  'an active table QR token is available',
  async ({ adminPage, cashierPage, request, scenarioState }) => {
    const token = await resolveTableToken(adminPage);
    scenarioState.tableToken = token;

    const tableRes = await request.get(
      env.publicBaseUrl + '/api/v1/public/tables/' + encodeURIComponent(token),
    );
    expect(tableRes.ok(), 'table fixture lookup must succeed').toBe(true);

    const tableInfo = (await tableRes.json()) as {
      data?: { code?: string; tableCode?: string };
    };
    const tableCode = tableInfo.data?.code ?? tableInfo.data?.tableCode;
    expect(tableCode, 'table fixture must expose its code').toBeTruthy();

    const queueRes = await cashierPage.request.get(env.tenantBaseUrl + '/api/v1/orders?limit=50');
    expect(queueRes.ok(), 'cashier cleanup queue lookup must succeed').toBe(true);

    const queueBody = (await queueRes.json()) as {
      data?:
        | Array<{ id: string; tableCode?: string; status?: string }>
        | {
            items?: Array<{ id: string; tableCode?: string; status?: string }>;
          };
    };
    const list = Array.isArray(queueBody.data) ? queueBody.data : (queueBody.data?.items ?? []);
    const stalePendingIds = list
      .filter((o) => o.tableCode === tableCode && (!o.status || o.status === 'pending_payment'))
      .map((o) => o.id);
    if (stalePendingIds.length > 0) {
      await voidOrdersCleanup(cashierPage, stalePendingIds);
    }
  },
);

When('the customer opens the QR menu page', async ({ page, scenarioState }) => {
  const menu = new CustomerMenuPage(page);
  await menu.goto(scenarioState.tableToken!);
});

When(
  'the customer opens the QR menu page with token {string}',
  async ({ page }, token: string) => {
    const menu = new CustomerMenuPage(page);
    await menu.goto(token);
  },
);

When(
  'the customer opens the order tracking page with token {string}',
  async ({ page }, token: string) => {
    const tracking = new OrderTrackingPage(page);
    await tracking.goto(token);
  },
);

Then(
  'the customer sees the restaurant catalog and available items',
  async ({ page }) => {
    const menu = new CustomerMenuPage(page);
    await menu.expectCatalogLoaded();
  },
);

When(
  'the customer adds an available menu item to the cart',
  async ({ page }) => {
    const menu = new CustomerMenuPage(page);
    await menu.addFirstAvailableItem();
  },
);

When(
  'the customer completes checkout with {string} payment',
  async ({ page, scenarioState }, method: string) => {
    const menu = new CustomerMenuPage(page);
    scenarioState.orderToken = await menu.checkout({
      customerPhone: `+62812${Date.now().toString().slice(-8)}`,
      customerName: 'Pelanggan E2E',
      method: method === 'qris' ? 'qris' : 'cash',
    });
  },
);

When(
  'the customer completes cash checkout without a name using local phone format',
  async ({ page, scenarioState }) => {
    const menu = new CustomerMenuPage(page);
    scenarioState.orderToken = await menu.checkout({
      customerPhone: `0812${Date.now().toString().slice(-8)}`,
      customerName: '',
      method: 'cash',
    });
  },
);

When(
  'the customer attempts cash checkout with phone {string}',
  async ({ page }, phone: string) => {
    const menu = new CustomerMenuPage(page);
    await menu.submitCheckoutForm({
      customerPhone: phone,
      customerName: 'Pelanggan E2E',
      method: 'cash',
    });
  },
);

Then(
  'the customer sees the checkout validation message {string}',
  async ({ page }, message: string) => {
    await expect(
      page.getByText(message).locator('visible=true').first(),
    ).toBeVisible({ timeout: 10_000 });
  },
);

When('the customer clicks refresh status on the order tracking page', async ({ page }) => {
  const refreshBtn = page.getByRole('button', { name: /perbarui sekarang/i }).first();
  await expect(refreshBtn).toBeVisible({ timeout: 10_000 });
  await expect(refreshBtn).toBeEnabled();
  const token = /\/orders\/([^/?#]+)/.exec(new URL(page.url()).pathname)?.[1];
  expect(token, 'tracking page must contain the same order token').toBeTruthy();
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname === '/api/v1/public/orders/' + token,
  );
  await refreshBtn.click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    data?: { invoiceNumber?: string; status?: string };
  };
  expect(body.data?.invoiceNumber).toBeTruthy();
  expect(body.data?.status).toBeTruthy();
  await expect(page.getByText(body.data!.invoiceNumber!).first()).toBeVisible();
  await expect(refreshBtn).toBeEnabled();
});

Then(
  'the customer is redirected to the order tracking page with pending cash instructions',
  async ({ page }) => {
    const tracking = new OrderTrackingPage(page);
    await tracking.expectStatusVisible(/bayar tunai ke kasir|menunggu pembayaran/i);
  },
);

When(
  'the customer selects the menu category {string}',
  async ({ page }, category: string) => {
    const menu = new CustomerMenuPage(page);
    await menu.selectCategory(category);
  },
);

When(
  'the customer searches the menu for {string}',
  async ({ page }, keyword: string) => {
    const menu = new CustomerMenuPage(page);
    await menu.searchMenu(keyword);
  },
);

Then('the menu list displays {string}', async ({ page }, itemName: string) => {
  await expect(
    page.getByRole('heading', { name: new RegExp(itemName, 'i') }).first(),
  ).toBeVisible({ timeout: 10_000 });
});

Then('the menu search displays an empty state', async ({ page }) => {
  await expect(
    page.getByText(/tidak ada menu|tidak ditemukan|belum ada/i).first(),
  ).toBeVisible({ timeout: 10_000 });
});

When('the customer increments the cart item quantity', async ({ page }) => {
  const menu = new CustomerMenuPage(page);
  await menu.incrementFirstCartItem();
});

When('the customer decrements the cart item quantity', async ({ page }) => {
  const menu = new CustomerMenuPage(page);
  await menu.decrementFirstCartItem();
});

When('the customer removes the item from the cart', async ({ page }) => {
  const menu = new CustomerMenuPage(page);
  await menu.removeFirstCartItem();
});

Then('the cart shows quantity {string}', async ({ page }, qty: string) => {
  await expect(
    page.locator('aside').getByRole('status').first(),
  ).toHaveText(qty, { timeout: 10_000 });
});

Then('the cart becomes empty', async ({ page }) => {
  const menu = new CustomerMenuPage(page);
  await menu.expectCartEmpty();
});

Then('the customer sees co-purchase menu recommendations', async ({ page }) => {
  const menu = new CustomerMenuPage(page);
  await menu.expectRecommendationVisible();
});

Then('the customer sees a table not found error state', async ({ page }) => {
  await expect(
    page
      .getByText(
        /qr meja tidak dapat digunakan|meja tidak ditemukan|tidak berlaku|gagal memuat/i,
      )
      .first(),
  ).toBeVisible({ timeout: 10_000 });
});

Then('the customer sees an order not found error state', async ({ page }) => {
  await expect(
    page
      .getByText(/pesanan tidak ditemukan|tidak ditemukan|gagal memuat|tidak berlaku/i)
      .first(),
  ).toBeVisible({ timeout: 10_000 });
});

import { randomUUID } from 'crypto';

async function findSimpleAvailableMenuItemId(
  request: import('@playwright/test').APIRequestContext,
  tableToken: string,
): Promise<string> {
  const res = await request.get(
    `${env.publicBaseUrl}/api/v1/public/tables/${encodeURIComponent(tableToken)}/catalog`,
  );
  expect(res.ok()).toBe(true);
  const payload = (await res.json()) as {
    data?: {
      items?: Array<{
        id: string;
        effectiveAvailable?: boolean;
        isAvailable?: boolean;
        optionGroups?: Array<{ minSelections?: number }>;
      }>;
      categories?: Array<{
        items?: Array<{
          id: string;
          effectiveAvailable?: boolean;
          isAvailable?: boolean;
          optionGroups?: Array<{ minSelections?: number }>;
        }>;
      }>;
    };
  };

  const flatItems =
    payload.data?.items ??
    payload.data?.categories?.flatMap((cat) => cat.items ?? []) ??
    [];

  const chosen = flatItems.find(
    (item) =>
      (item.effectiveAvailable ?? item.isAvailable ?? true) &&
      (item.optionGroups ?? []).every((g) => (g.minSelections ?? 0) === 0),
  );
  if (!chosen) {
    throw new Error('Tidak ditemukan menu item aktif tanpa required options di katalog.');
  }
  return chosen.id;
}

async function ensureCashierShiftOpenApi(cashierPage: import('@playwright/test').Page) {
  const csrf = await fetchCsrfToken(cashierPage);
  const currentRes = await cashierPage.request.get(env.tenantBaseUrl + '/api/v1/shifts/current');
  expect(currentRes.ok(), 'current shift lookup must succeed for cleanup').toBe(true);
  const currentBody = (await currentRes.json()) as { data?: { shift?: unknown } };
  if (!currentBody.data?.shift) {
    const openRes = await cashierPage.request.post(env.tenantBaseUrl + '/api/v1/shifts', {
      headers: {
        'x-csrf-token': csrf,
        'idempotency-key': randomUUID(),
      },
      data: { openingCash: 200000 },
    });
    expect(openRes.ok(), 'opening a cleanup shift must succeed').toBe(true);
  }
  return csrf;
}

async function voidOrdersCleanup(
  cashierPage: import('@playwright/test').Page,
  orderIds: string[],
) {
  if (!orderIds.length) return;
  const csrf = await ensureCashierShiftOpenApi(cashierPage);
  for (const id of orderIds) {
    const response = await cashierPage.request.post(
      env.tenantBaseUrl + '/api/v1/orders/' + encodeURIComponent(id) + '/void',
      {
        headers: {
          'x-csrf-token': csrf,
          'x-action-pin': env.ownerPin,
          'idempotency-key': randomUUID(),
        },
        data: { reason: 'E2E automated cleanup' },
      },
    );
    expect(response.ok(), 'cleanup void must succeed for order ' + id).toBe(true);
  }
}

async function runWithCleanup(
  action: () => Promise<void>,
  cleanup: () => Promise<void>,
) {
  let originalError: unknown;
  let actionFailed = false;
  try {
    await action();
  } catch (error) {
    originalError = error;
    actionFailed = true;
  }
  try {
    await cleanup();
  } catch (cleanupError) {
    if (actionFailed) {
      throw new AggregateError(
        [originalError, cleanupError],
        'Scenario and order cleanup both failed',
      );
    }
    throw cleanupError;
  }
  if (actionFailed) throw originalError;
}

When(
  'a client posts a public order without an Idempotency-Key header',
  async ({ request, scenarioState }) => {
    const menuItemId = await findSimpleAvailableMenuItemId(
      request,
      scenarioState.tableToken!,
    );
    const res = await request.post(
      `${env.publicBaseUrl}/api/v1/public/tables/${encodeURIComponent(scenarioState.tableToken!)}/orders`,
      {
        data: {
          customerName: 'No Idem Key',
          customerPhone: '+6281299990001',
          paymentMethod: 'cash',
          items: [{ menuItemId, quantity: 1, optionChoiceIds: [] }],
        },
      },
    );
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'a client creates a public cash order with a fresh Idempotency-Key and replays the exact same payload',
  async ({ request, cashierPage, scenarioState }) => {
    const menuItemId = await findSimpleAvailableMenuItemId(
      request,
      scenarioState.tableToken!,
    );
    const idemKey = randomUUID();
    const orderPayload = {
      customerName: 'Idempotent Replay Guest',
      customerPhone: `+62812${Date.now().toString().slice(-8)}`,
      paymentMethod: 'cash',
      items: [{ menuItemId, quantity: 1, optionChoiceIds: [] }],
    };

    const firstRes = await request.post(
      `${env.publicBaseUrl}/api/v1/public/tables/${encodeURIComponent(scenarioState.tableToken!)}/orders`,
      {
        headers: { 'idempotency-key': idemKey },
        data: orderPayload,
      },
    );
    expect(firstRes.status()).toBe(201);
    const firstBody = (await firstRes.json()) as { data: { id: string } };
    const createdOrderId = firstBody.data.id;

    const replayRes = await request.post(
      `${env.publicBaseUrl}/api/v1/public/tables/${encodeURIComponent(scenarioState.tableToken!)}/orders`,
      {
        headers: { 'idempotency-key': idemKey },
        data: orderPayload,
      },
    );
    const replayBody = (await replayRes.json()) as { data: { id: string } };

    scenarioState.lastResponseHeaders = replayRes.headers();
    scenarioState.lastResponseBody = {
      idemKey,
      menuItemId,
      customerPhone: orderPayload.customerPhone,
      firstOrderId: createdOrderId,
      replayOrderId: replayBody.data.id,
      cashierPageRef: true,
    };
    scenarioState.orderId = createdOrderId;

    // Cleanup order right after conflict check or here if needed; keep id for conflict step then void
    void cashierPage;
  },
);

Then(
  'the replay response returns the same order ID with header {string} set to {string}',
  async ({ scenarioState }, headerName: string, expectedVal: string) => {
    const body = scenarioState.lastResponseBody as {
      firstOrderId: string;
      replayOrderId: string;
    };
    expect(body.replayOrderId).toBe(body.firstOrderId);
    expect(scenarioState.lastResponseHeaders?.[headerName.toLowerCase()]).toBe(
      expectedVal,
    );
  },
);

When(
  'the client reuses that same Idempotency-Key with a modified customer name',
  async ({ request, cashierPage, scenarioState }) => {
    const saved = scenarioState.lastResponseBody as {
      idemKey: string;
      menuItemId: string;
      customerPhone: string;
      firstOrderId: string;
    };
    await runWithCleanup(
      async () => {
        const conflictRes = await request.post(
          `${env.publicBaseUrl}/api/v1/public/tables/${encodeURIComponent(scenarioState.tableToken!)}/orders`,
          {
            headers: { 'idempotency-key': saved.idemKey },
            data: {
              customerName: 'Tampered Different Name',
              customerPhone: saved.customerPhone,
              paymentMethod: 'cash',
              items: [
                {
                  menuItemId: saved.menuItemId,
                  quantity: 1,
                  optionChoiceIds: [],
                },
              ],
            },
          },
        );
        scenarioState.lastResponseStatus = conflictRes.status();
        scenarioState.lastResponseBody = (await conflictRes.json()) as Record<string, unknown>;
      },
      () => voidOrdersCleanup(cashierPage, [saved.firstOrderId]),
    );
  },
);

When(
  'a client requests a public QRIS order for the active table',
  async ({ request, cashierPage, scenarioState }) => {
    const menuItemId = await findSimpleAvailableMenuItemId(
      request,
      scenarioState.tableToken!,
    );
    const res = await request.post(
      `${env.publicBaseUrl}/api/v1/public/tables/${encodeURIComponent(scenarioState.tableToken!)}/orders`,
      {
        headers: { 'idempotency-key': randomUUID() },
        data: {
          customerName: 'Tamu QRIS Public',
          customerPhone: `+62813${Date.now().toString().slice(-8)}`,
          paymentMethod: 'qris',
          items: [{ menuItemId, quantity: 1, optionChoiceIds: [] }],
        },
      },
    );
    scenarioState.lastResponseStatus = res.status();
    const json = (await res.json()) as {
      data?: { id?: string; qris?: unknown };
      error?: { code?: string };
    };
    scenarioState.lastResponseBody = json as Record<string, unknown>;
    if (res.status() === 201 && json.data?.id) {
      await voidOrdersCleanup(cashierPage, [json.data.id]);
    }
  },
);

Then(
  'the QRIS order response either succeeds with QRIS instructions or returns {int} {string}',
  async ({ scenarioState }, fallbackStatus: number, fallbackCode: string) => {
    const status = scenarioState.lastResponseStatus;
    const body = scenarioState.lastResponseBody as {
      data?: { qris?: { mode?: string } };
      error?: { code?: string };
    };
    if (status === 201) {
      expect(body.data?.qris).toBeTruthy();
    } else {
      expect(status).toBe(fallbackStatus);
      expect(body.error?.code).toBe(fallbackCode);
    }
  },
);

When(
  'an external caller posts to {string}',
  async ({ request, scenarioState }, apiPath: string) => {
    const res = await request.post(`${env.publicBaseUrl}${apiPath}`, {
      data: { event: 'ping' },
    });
    scenarioState.lastResponseStatus = res.status();
    scenarioState.lastResponseBody = (await res.json()) as Record<string, unknown>;
  },
);

When(
  'an external caller posts a malformed Midtrans webhook payload',
  async ({ request, scenarioState }) => {
    const res = await request.post(`${env.publicBaseUrl}/api/v1/webhooks/midtrans`, {
      data: { order_id: 'not-a-uuid', status_code: '200' },
    });
    scenarioState.lastResponseStatus = res.status();
  },
);

When(
  'a client creates a pending cash order and posts a forged Midtrans webhook for that order ID',
  async ({ request, cashierPage, scenarioState }) => {
    const menuItemId = await findSimpleAvailableMenuItemId(request, scenarioState.tableToken!);
    const createRes = await request.post(
      `${env.publicBaseUrl}/api/v1/public/tables/${encodeURIComponent(scenarioState.tableToken!)}/orders`,
      {
        headers: { 'idempotency-key': randomUUID() },
        data: {
          customerName: 'Webhook Mismatch Target',
          customerPhone: `+62815${Date.now().toString().slice(-8)}`,
          paymentMethod: 'cash',
          items: [{ menuItemId, quantity: 1, optionChoiceIds: [] }],
        },
      },
    );
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as { data: { id: string } };
    const orderId = created.data.id;

    await runWithCleanup(
      async () => {
        const webhookRes = await request.post(`${env.publicBaseUrl}/api/v1/webhooks/midtrans`, {
          data: {
            order_id: orderId,
            status_code: '200',
            gross_amount: '25000.00',
            signature_key: 'forged-signature-key-000000000000',
            transaction_status: 'settlement',
            transaction_id: randomUUID(),
            payment_type: 'qris',
          },
        });
        scenarioState.lastResponseStatus = webhookRes.status();
        scenarioState.lastResponseBody = (await webhookRes.json()) as Record<string, unknown>;
      },
      () => voidOrdersCleanup(cashierPage, [orderId]),
    );
  },
);

When(
  'a client fills the table up to 3 pending unpaid orders and attempts a 4th unpaid order',
  async ({ request, cashierPage, scenarioState }) => {
    const tableToken = scenarioState.tableToken!;
    const menuItemId = await findSimpleAvailableMenuItemId(request, tableToken);
    const createdIds: string[] = [];

    // First clear any pre-existing pending orders on this table so count starts cleanly from 0
    await ensureCashierShiftOpenApi(cashierPage);
    const catalogRes = await request.get(
      `${env.publicBaseUrl}/api/v1/public/tables/${encodeURIComponent(tableToken)}`,
    );
    expect(catalogRes.ok(), 'anti-spam table lookup must succeed').toBe(true);
    const tableInfo = (await catalogRes.json()) as {
      data?: { code?: string; tableCode?: string };
    };
    const tableCode = tableInfo.data?.code ?? tableInfo.data?.tableCode;
    expect(tableCode, 'anti-spam table fixture must expose its code').toBeTruthy();
    if (tableCode) {
      const queueRes = await cashierPage.request.get(`${env.tenantBaseUrl}/api/v1/orders?limit=50`);
      expect(queueRes.ok(), 'anti-spam cleanup queue lookup must succeed').toBe(true);
      {
        const queueBody = (await queueRes.json()) as {
          data?:
            | Array<{ id: string; tableCode?: string; status?: string }>
            | {
                items?: Array<{
                  id: string;
                  tableCode?: string;
                  status?: string;
                }>;
              };
        };
        const list = Array.isArray(queueBody.data) ? queueBody.data : (queueBody.data?.items ?? []);
        const existingForTable = list
          .filter((o) => o.tableCode === tableCode && (!o.status || o.status === 'pending_payment'))
          .map((o) => o.id);
        await voidOrdersCleanup(cashierPage, existingForTable);
      }
    }

    await runWithCleanup(
      async () => {
        for (let i = 1; i <= 3; i += 1) {
          const res = await request.post(
            `${env.publicBaseUrl}/api/v1/public/tables/${encodeURIComponent(tableToken)}/orders`,
            {
              headers: { 'idempotency-key': randomUUID() },
              data: {
                customerName: `AntiSpam ${i}`,
                customerPhone: `+62816${Date.now().toString().slice(-7)}${i}`,
                paymentMethod: 'cash',
                items: [{ menuItemId, quantity: 1, optionChoiceIds: [] }],
              },
            },
          );
          expect(res.status()).toBe(201);
          const body = (await res.json()) as { data: { id: string } };
          createdIds.push(body.data.id);
        }

        const fourthRes = await request.post(
          `${env.publicBaseUrl}/api/v1/public/tables/${encodeURIComponent(tableToken)}/orders`,
          {
            headers: { 'idempotency-key': randomUUID() },
            data: {
              customerName: 'AntiSpam 4th Blocked',
              customerPhone: `+62816${Date.now().toString().slice(-7)}4`,
              paymentMethod: 'cash',
              items: [{ menuItemId, quantity: 1, optionChoiceIds: [] }],
            },
          },
        );
        scenarioState.lastResponseStatus = fourthRes.status();
        scenarioState.lastResponseBody = (await fourthRes.json()) as Record<string, unknown>;
      },
      () => voidOrdersCleanup(cashierPage, createdIds),
    );
  },
);

Then(
  'the 4th unpaid order is rejected with HTTP status {int} and error code {string}',
  async ({ scenarioState }, expectedStatus: number, expectedCode: string) => {
    expect(scenarioState.lastResponseStatus).toBe(expectedStatus);
    const body = scenarioState.lastResponseBody as { error?: { code?: string } };
    expect(body.error?.code).toBe(expectedCode);
  },
);

Then(
  'the ordering API rejects the request with HTTP status {int}',
  async ({ scenarioState }, expectedStatus: number) => {
    expect(scenarioState.lastResponseStatus).toBe(expectedStatus);
  },
);

Then(
  'the ordering API rejects the request with HTTP status {int} and error code {string}',
  async ({ scenarioState }, expectedStatus: number, expectedCode: string) => {
    expect(scenarioState.lastResponseStatus).toBe(expectedStatus);
    const body = scenarioState.lastResponseBody as { error?: { code?: string } };
    expect(body.error?.code).toBe(expectedCode);
  },
);
