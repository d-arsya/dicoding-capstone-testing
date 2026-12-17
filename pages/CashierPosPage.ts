import { Page, expect } from '@playwright/test';
import { env } from '../support/env';

export type CashierQueueTab =
  | 'Menunggu pembayaran'
  | 'Sedang diproses'
  | 'Semua aktif';

export class CashierPosPage {
  constructor(readonly page: Page) {}

  async goto() {
    await this.page.goto(`${env.tenantBaseUrl}/cashier`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(
      this.page.getByRole('heading', { name: /pesanan masuk/i }),
    ).toBeVisible({ timeout: 15_000 });
  }

  async ensureShiftOpen(openingCash = '200000') {
    const shiftBtn = this.page
      .getByRole('button', { name: /tutup shift|buka shift/i })
      .first();
    await expect(shiftBtn).toBeVisible({ timeout: 15_000 });
    await expect(shiftBtn).toBeEnabled({ timeout: 15_000 });

    const label = (await shiftBtn.innerText()).trim();
    if (/tutup shift/i.test(label)) {
      return;
    }

    await shiftBtn.click();
    const startBtn = this.page.getByRole('button', { name: /mulai shift/i });
    await expect(startBtn).toBeVisible({ timeout: 10_000 });
    const cashInput = this.page.locator('#cashier-shift-amount');
    if (await cashInput.isVisible()) {
      await cashInput.fill(openingCash);
    }
    await startBtn.click();
    await expect(
      this.page.getByRole('button', { name: /tutup shift/i }),
    ).toBeVisible({ timeout: 10_000 });
  }

  async ensureShiftClosed(countedCash = '200000') {
    const shiftBtn = this.page
      .getByRole('button', { name: /tutup shift|buka shift/i })
      .first();
    await expect(shiftBtn).toBeVisible({ timeout: 15_000 });
    await expect(shiftBtn).toBeEnabled({ timeout: 15_000 });

    const label = (await shiftBtn.innerText()).trim();
    if (/buka shift/i.test(label)) {
      return;
    }

    await shiftBtn.click();
    const closeSubmit = this.page.getByRole('button', {
      name: /simpan hitungan dan tutup/i,
    });
    await expect(closeSubmit).toBeVisible({ timeout: 10_000 });
    const cashInput = this.page.locator('#cashier-shift-amount');
    if (await cashInput.isVisible()) {
      await cashInput.fill(countedCash);
    }
    await closeSubmit.click();
    await expect(
      this.page.getByRole('button', { name: /buka shift/i }),
    ).toBeVisible({ timeout: 10_000 });
  }

  async selectQueue(tab: CashierQueueTab) {
    const queueBtn = this.page.getByRole('button', {
      name: tab,
      exact: true,
    });
    await expect(queueBtn).toBeVisible({ timeout: 10_000 });
    await queueBtn.click();
    await expect(queueBtn).toHaveAttribute('aria-pressed', 'true');
  }

  async selectOrderByInvoice(invoiceNumber: string) {
    const targetCard = this.page
      .getByRole('button', { name: new RegExp(invoiceNumber) })
      .first();
    await expect(targetCard).toBeVisible({ timeout: 15_000 });
    await targetCard.click();
  }

  async expectClosedShiftGuardVisible() {
    await expect(
      this.page.getByText(/buka shift untuk pembayaran, pembatalan, atau pesanan tambahan/i).first(),
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      this.page.getByRole('button', { name: /konfirmasi pembayaran tunai/i }).first(),
    ).toBeDisabled();
    await expect(
      this.page.getByRole('button', { name: /^batalkan$/i }).first(),
    ).toBeDisabled();
    await expect(
      this.page.getByRole('button', { name: /tambah pesanan/i }).first(),
    ).toBeDisabled();
  }

  async confirmCashForLatestOrder(invoiceNumber?: string) {
    await this.selectQueue('Menunggu pembayaran');
    if (invoiceNumber) {
      await this.selectOrderByInvoice(invoiceNumber);
    }

    const confirmBtn = this.page
      .getByRole('button', {
        name: /konfirmasi pembayaran tunai|konfirmasi tunai|terima tunai/i,
      })
      .first();
    await expect(confirmBtn).toBeVisible({ timeout: 15_000 });
    await expect(confirmBtn).toBeEnabled({ timeout: 10_000 });
    const confirmResponsePromise = this.page.waitForResponse(
      (res) => res.url().includes('/confirm-cash') && res.request().method() === 'POST',
    );
    await confirmBtn.click();
    const confirmResponse = await confirmResponsePromise;
    expect(confirmResponse.ok(), `confirm-cash API failed: HTTP ${confirmResponse.status()}`).toBe(
      true,
    );
    await expect(
      this.page.getByText(/perubahan pesanan tersimpan/i).first(),
    ).toBeVisible({ timeout: 10_000 });
  }

  async transitionOrderToDelivered(invoiceNumber?: string) {
    await this.selectQueue('Sedang diproses');
    if (invoiceNumber) {
      await this.selectOrderByInvoice(invoiceNumber);
    }
    for (const label of [
      /^tandai diproses$/i,
      /^tandai siap disajikan$/i,
      /^tandai selesai$/i,
    ]) {
      const btn = this.page.getByRole('button', { name: label }).first();
      await expect(btn).toBeVisible({ timeout: 15_000 });
      await expect(btn).toBeEnabled({ timeout: 10_000 });
      const transitionResponsePromise = this.page.waitForResponse(
        (res) => res.url().includes('/transition') && res.request().method() === 'POST',
      );
      await btn.click();
      const transitionResponse = await transitionResponsePromise;
      expect(
        transitionResponse.ok(),
        `transition API failed for ${label}: HTTP ${transitionResponse.status()}`,
      ).toBe(true);
    }
  }

  async openVoidModal() {
    const voidBtn = this.page
      .getByRole('button', { name: /^batalkan$/i })
      .first();
    await expect(voidBtn).toBeVisible({ timeout: 10_000 });
    await expect(voidBtn).toBeEnabled({ timeout: 10_000 });
    await voidBtn.click();
    await expect(
      this.page.getByRole('heading', { name: /batalkan pesanan/i }),
    ).toBeVisible({ timeout: 5_000 });
  }

  async submitVoidModal(reason: string, ownerPin: string) {
    await this.page.getByLabel(/^alasan$/i).fill(reason);
    await this.page.getByLabel(/pin owner/i).fill(ownerPin);
    await this.page
      .getByRole('button', { name: /^batalkan pesanan$/i })
      .click();
  }

  async openAdditionalOrderModal() {
    const addBtn = this.page
      .getByRole('button', { name: /tambah pesanan/i })
      .first();
    await expect(addBtn).toBeVisible({ timeout: 10_000 });
    await expect(addBtn).toBeEnabled({ timeout: 10_000 });
    await addBtn.click();
    await expect(
      this.page.getByRole('heading', { name: /pesanan tambahan/i }),
    ).toBeVisible({ timeout: 5_000 });
  }

  async submitAdditionalOrder() {
    await this.page
      .getByRole('button', { name: /buat invoice baru/i })
      .click();
  }

  async addFirstMenuInAdditionalModal() {
    const dialog = this.page.getByRole('dialog');
    const addItemBtn = dialog
      .locator('button:not([disabled])')
      .filter({ hasText: /tambah|\+|Rp\s/i })
      .first();
    await expect(addItemBtn).toBeVisible({ timeout: 10_000 });
    await addItemBtn.click();
  }

  async selectPaymentMethodInAdditionalModal(method: 'Tunai' | 'QRIS') {
    const dialog = this.page.getByRole('dialog');
    const trigger = dialog.getByRole('combobox', { name: /metode pembayaran/i });
    await expect(trigger).toBeVisible({ timeout: 10_000 });
    await trigger.click();
    const option = this.page.getByRole('option', { name: new RegExp(method, 'i') }).first();
    await expect(option).toBeVisible({ timeout: 10_000 });
    await option.click();
  }

  async expectManualQrisPanelVisible() {
    await expect(
      this.page.getByRole('heading', { name: /pembayaran qris di kasir/i }),
    ).toBeVisible({ timeout: 15_000 });
  }

  async expectPrintReceiptHidden() {
    await expect(
      this.page.getByRole('button', { name: /cetak struk/i }),
    ).toHaveCount(0);
  }

  async openReceiptPopup(): Promise<Page> {
    const printBtn = this.page
      .getByRole('button', { name: /cetak struk/i })
      .first();
    await expect(printBtn).toBeVisible({ timeout: 10_000 });
    const [popup] = await Promise.all([
      this.page.waitForEvent('popup'),
      printBtn.click(),
    ]);
    await popup.waitForLoadState('domcontentloaded');
    return popup;
  }

  async expectComplaintVisible() {
    await expect(
      this.page.getByText(/keluhan|komplain/i).first(),
    ).toBeVisible({ timeout: 15_000 });
  }
}
