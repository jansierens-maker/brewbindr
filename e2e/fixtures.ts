import { test as base, expect, type Page, type Response } from '@playwright/test';

// Messages a Vercel preview causes that a real visit to the app does not get:
// - the Vercel toolbar (vercel.live) is framed into previews, and the app's CSP rightly blocks it
// - Deployment Protection can answer the service worker script with a redirect to its login
const PREVIEW_NOISE = [
  /^Framing 'https:\/\/vercel\.live\//,
  /The script resource is behind a redirect/,
];

// Browser errors a test expects (e.g. a 400 for a wrong password), per page
const allowed = new WeakMap<Page, RegExp[]>();

/** Lets this page show a console error matching `pattern` without failing the test. */
export function allowConsoleError(page: Page, pattern: RegExp) {
  allowed.set(page, [...(allowed.get(page) ?? []), pattern]);
}

// Same as Playwright's `test`, but:
// - the Vercel protection bypass goes only to the app itself, not to Google Fonts or cdnjs
//   (they refuse the unknown header in their CORS check, so fonts and icons failed to load)
// - browser errors are written to the test output, so a failing run in CI shows what went wrong,
//   and an uncaught exception or unexpected console error fails the test
export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    if (secret && baseURL) {
      const origin = new URL(baseURL).origin;
      await context.route(url => url.origin === origin, route => route.continue({
        headers: {
          ...route.request().headers(),
          'x-vercel-protection-bypass': secret,
          // Also sets a cookie, so requests that cannot be routed (the service worker script) get through
          'x-vercel-set-bypass-cookie': 'true',
        },
      }));
    }
    await use(context);
  },

  page: async ({ page }, use) => {
    const unexpected: string[] = [];
    const isExpected = (text: string) =>
      PREVIEW_NOISE.some(re => re.test(text)) || (allowed.get(page) ?? []).some(re => re.test(text));

    page.on('pageerror', err => {
      console.log(`[pageerror] ${err.message}`);
      unexpected.push(`pageerror: ${err.message}`);
    });
    page.on('console', msg => {
      if (msg.type() !== 'error' || isExpected(msg.text())) return;
      console.log(`[console.error] ${msg.text()}`);
      unexpected.push(msg.text());
    });
    page.on('requestfailed', req => {
      const reason = req.failure()?.errorText ?? '';
      // Requests the app cancels itself (a reload of the data after signing in, leaving a page)
      if (reason === 'net::ERR_ABORTED') return;
      console.log(`[requestfailed] ${req.url()} ${reason}`);
    });

    await use(page);

    expect(unexpected, 'unexpected errors in the browser').toEqual([]);
  },
});

export { expect };

const TEST_EMAIL = process.env.TEST_USER_EMAIL!;
const TEST_PASSWORD = process.env.TEST_USER_PASSWORD!;

// Labels in en / nl / fr (see services/i18n.ts, i18n.nl.ts, i18n.fr.ts)
const SIGN_IN = /^(sign in|aanmelden|se connecter)$/i;
const EMAIL = /e-?mail/i;
const PASSWORD = /password|wachtwoord|mot de passe/i;
const WHATS_NEW = /what's new|wat is nieuw|quoi de neuf/i;
const GOT_IT = /^(got it|begrepen|compris)$/i;

// Tables the app loads after signing in (see fetchAppData in services/supabaseService.ts)
const DATA_TABLES = ['recipes', 'fermentables', 'hops', 'cultures', 'miscs', 'styles', 'waters'];

/**
 * Signs in with the test account and waits until the app has loaded the data of the
 * user's brewery. Before that, the app does not know the brewery's ingredients yet:
 * an import would then try to add them again (409 "duplicate key" on staging).
 */
export async function login(page: Page) {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: SIGN_IN }).first().click();
  const form = page.locator('form');
  await form.getByRole('textbox', { name: EMAIL }).fill(TEST_EMAIL);
  await form.getByLabel(PASSWORD).fill(TEST_PASSWORD);

  const responses: Response[] = [];
  const collect = (r: Response) => { if (r.request().method() === 'GET' && r.url().includes('/rest/v1/')) responses.push(r); };
  page.on('response', collect);
  try {
    await form.getByRole('button', { name: SIGN_IN }).click();
    await expect(page.getByRole('button', { name: SIGN_IN })).toHaveCount(0, { timeout: 15000 });

    // The profile tells which brewery the data is loaded for (the app first loads the
    // user's own data, then again with the brewery once the profile is known)
    await expect.poll(async () => {
      const profile = responses.find(r => /\/rest\/v1\/profiles\?select=\*&id=eq\./.test(r.url()));
      if (!profile) return false;
      const body = await profile.json().catch(() => null);
      const breweryId = (Array.isArray(body) ? body[0] : body)?.brewery_id as string | undefined;
      const marker = breweryId ? `brewery_id.eq.${breweryId}` : 'user_id.eq.';
      return DATA_TABLES.every(table => responses.some(r => {
        const url = decodeURIComponent(r.url());
        return url.includes(`/rest/v1/${table}?`) && url.includes(marker);
      }));
    }, { timeout: 15000, message: 'data of the signed-in user loaded' }).toBe(true);
  } finally {
    page.off('response', collect);
  }
  // The app puts the data in its state once all of its requests are in
  await page.waitForTimeout(300);
  // After a new release the test account first sees "What's new" once: close it
  const whatsNew = page.getByRole('dialog', { name: WHATS_NEW });
  if (await whatsNew.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
    await whatsNew.getByRole('button', { name: GOT_IT }).click();
    await expect(whatsNew).toHaveCount(0);
  }
}
