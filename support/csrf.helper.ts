import { expect, Page } from '@playwright/test';
import { env } from './env';

/** Fetch a fresh double-submit CSRF token from the backend API rather than
 *  reading cached cookies that may belong to another proxy IP or prior session. */
export async function fetchCsrfToken(
  page: Page,
  baseUrl = env.tenantBaseUrl,
): Promise<string> {
  const response = await page.request.get(`${baseUrl}/api/v1/auth/csrf`);
  expect(response.ok(), `CSRF endpoint failed: HTTP ${response.status()}`).toBe(
    true,
  );
  const body = (await response.json()) as { data?: { csrfToken?: string } };
  const token = body.data?.csrfToken?.trim();
  if (!token) {
    throw new Error('CSRF response did not return data.csrfToken');
  }
  return token;
}
