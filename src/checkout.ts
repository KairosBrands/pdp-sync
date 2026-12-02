// The checkout test: on a live page, click the page's own add to cart, open the cart, click its checkout button, and read
// where that lands. It never types into or submits the checkout, never opens /checkout directly, and always clears the cart.
import { chromium, type Locator, type Page } from 'playwright';
import type { Store } from './staging.ts';

export type CheckoutResult = {
  landed: string;
  result: 'pass' | 'fail' | 'unconfirmed';
  why: string;
  cartCleared: boolean;
  kachingWidget: boolean;
  at: string;
};

const cartCount = (page: Page): Promise<number> =>
  page.evaluate(() => fetch('/cart.js', { headers: { accept: 'application/json' } }).then((r) => r.json()).then((c: { item_count?: number }) => c.item_count ?? 0)).catch(() => -1);

// The checkout URL carries a session token: report the host and the path with long segments masked.
const masked = (u: string): string => {
  const url = new URL(u);
  return `${url.host}${url.pathname.split('/').map((s) => (s.length > 16 ? '<token>' : s)).join('/')}`;
};

async function firstVisible(l: Locator): Promise<Locator | null> {
  for (const x of await l.all()) if (await x.isVisible().catch(() => false)) return x;
  return null;
}

const checkoutButton = (page: Page): Promise<Locator | null> =>
  firstVisible(page.locator('button[name="checkout"], input[name="checkout"], a[href*="/checkout"], button, a[role="button"]').filter({ hasText: /check\s?out/i }));

/**
 * Where the checkout button landed, against the store's checkout host. On the storefront's own domain only Shopify's
 * checkout path counts (`/checkouts/...`), so a cart or product page on that host is not a pass.
 */
export function judgeLanding(landed: URL, before: string, store: Pick<Store, 'key' | 'domain' | 'checkoutHost'>): Pick<CheckoutResult, 'result' | 'why'> {
  if (landed.toString() === before) return { result: 'fail', why: 'the checkout button did not leave the page' };
  const host = store.checkoutHost;
  if (!host) return { result: 'unconfirmed', why: `no expected checkout host in stores/${store.key}.json yet, so this cannot pass` };
  if (landed.host !== host && !landed.host.endsWith(`.${host}`)) return { result: 'fail', why: `expected ${host}, landed on ${landed.host}` };
  const storefront = landed.host === store.domain || landed.host === `www.${store.domain}`;
  if (storefront && !landed.pathname.includes('/checkouts/')) return { result: 'fail', why: `landed on ${landed.host}${landed.pathname}, which is not Shopify's checkout` };
  return { result: 'pass', why: `landed on the expected checkout at ${landed.host}` };
}

const addButton = (page: Page): Promise<Locator | null> =>
  firstVisible(page.locator('form[action*="/cart/add"] [type="submit"], form[action*="/cart/add"] button[name="add"]'));

function blockedBy(text: string, status: number | undefined, url: string): string {
  if (status === 429) return 'the store answered 429 (too many requests)';
  if (/\/password/.test(url)) return 'the store shows its password page';
  if (/connection needs to be verified|verifying your connection|verify you are human|checking your browser/i.test(text)) return 'the store showed its bot check to this browser';
  return '';
}

export async function checkoutTest(store: Store, url: string): Promise<CheckoutResult> {
  const start = new URL(url);
  if (start.protocol !== 'https:' || (start.host !== store.domain && start.host !== `www.${store.domain}` && start.host !== store.store)) {
    throw new Error(`checkout-test only opens pages on ${store.domain}, not ${start.host}`);
  }
  const out: CheckoutResult = { landed: 'nowhere', result: 'fail', why: '', cartCleared: false, kachingWidget: false, at: new Date().toISOString() };
  let via = '';
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    const res = await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
    await page.waitForTimeout(2500);
    const blocked = blockedBy(await page.locator('body').innerText().catch(() => ''), res?.status(), page.url());
    if (blocked) {
      out.landed = masked(page.url());
      out.why = `not tested: ${blocked}`;
      return out;
    }
    out.kachingWidget = await page.evaluate(() => [...document.querySelectorAll('[class*="kaching" i], [id*="kaching" i]')]
      .some((e) => (e as HTMLElement).offsetHeight > 0)).catch(() => false);
    await page.keyboard.press('Escape'); // a newsletter popup in the way
    let add = await addButton(page);
    if (!add) {
      // An advertorial or landing page has no buy box: follow its own link to a product on this store, as a visitor would.
      const cta = await firstVisible(page.locator('a[href*="/products/"]'));
      if (cta) {
        await cta.scrollIntoViewIfNeeded().catch(() => {});
        await cta.click({ timeout: 10_000 });
        await page.waitForLoadState('load', { timeout: 90_000 }).catch(() => {});
        await page.waitForTimeout(2500);
        const now = new URL(page.url());
        via = `${now.host}${now.pathname}`;
        if (now.host !== start.host) {
          out.why = `the page's product link left the store for ${now.host}`;
          return out;
        }
        await page.keyboard.press('Escape');
        add = await addButton(page);
      }
    }
    if (!add) {
      out.why = via ? 'no visible add to cart button on the product the page links to' : 'no visible add to cart button in a /cart/add form, and no link to a product';
      return out;
    }
    await add.scrollIntoViewIfNeeded().catch(() => {});
    await add.click({ timeout: 10_000 });
    await page.waitForTimeout(3000);
    if ((await cartCount(page)) < 1) {
      out.why = 'the add to cart button did not add the product to the cart';
      return out;
    }
    // Open the cart: most themes and cart apps open a drawer on add; else the cart icon; else the cart page.
    let checkout = await checkoutButton(page);
    if (!checkout) {
      const icon = await firstVisible(page.locator('a[href$="/cart"], #cart-icon-bubble, [aria-label*="cart" i]'));
      if (icon) {
        await icon.click({ timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(2500);
        checkout = await checkoutButton(page);
      }
    }
    if (!checkout) {
      await page.goto(new URL('/cart', url).toString(), { waitUntil: 'load', timeout: 90_000 });
      await page.waitForTimeout(2000);
      checkout = await checkoutButton(page);
    }
    if (!checkout) {
      out.why = 'no checkout button in the cart drawer or on the cart page';
      return out;
    }
    const before = page.url();
    await checkout.click({ timeout: 10_000 });
    await page.waitForURL((u) => u.toString() !== before && (/checkout/i.test(u.pathname) || u.host !== start.host), { timeout: 60_000 }).catch(() => {});
    await page.waitForLoadState('load', { timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(3000);
    out.landed = masked(page.url());
    Object.assign(out, judgeLanding(new URL(page.url()), before, store));
    return out;
  } catch (e) {
    out.why = `the test stopped: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`;
    return out;
  } finally {
    if (via) out.why = `via ${via}: ${out.why}`;
    // Always: back on the store, empty the cart, and prove it is empty.
    try {
      const page = await (browser.contexts()[0] ?? (await browser.newContext())).newPage();
      await page.goto(new URL('/cart', url).toString(), { waitUntil: 'load', timeout: 90_000 });
      await page.evaluate(() => fetch('/cart/clear.js', { method: 'POST', headers: { accept: 'application/json' } }));
      out.cartCleared = (await cartCount(page)) === 0;
    } catch (e) {
      out.why += `; clearing the cart failed: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`;
    }
    await browser.close();
  }
}
