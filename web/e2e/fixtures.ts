import { test as base, expect, type Page } from '@playwright/test';

export const SAMPLE_IDS = {
  /** Index 0: verified, reviewed, 4 spending items, 7 donations (4 with messages), 42.25 / 120 DASH */
  market: '1111111111111111111111111111111211111111111',
  /** Index 1: verified, reviewed, education */
  docs: '1111111111111111111111111111111311111111111',
  /** Index 2: verified, reviewed, infrastructure */
  servers: '1111111111111111111111111111111411111111111',
  /** Index 3: reviewed, NO viewing key (unverified total) */
  meetup: '1111111111111111111111111111111511111111111',
  /** Index 4: verified, reviewed, highest raised (73 DASH) */
  code: '1111111111111111111111111111111611111111111',
  /** Index 5: verified, reviewed, owned by FIXTURE_ORGANIZER, most donations (8), featured in hero */
  library: '1111111111111111111111111111111711111111111',
  /** Index 6: verified, reviewed, animals */
  dog: '1111111111111111111111111111111811111111111',
  /** Index 7: verified, reviewed, medical */
  solar: '1111111111111111111111111111111911111111111',
  /** Index 8: verified viewing key, NOT reviewed yet (in Review queue Waiting tab) */
  students: '1111111111111111111111111111111A11111111111',
} as const;

export const TEST_CRYPTO = {
  /** Sample 0 (market) address and viewing key */
  marketAddress: 'tdash1zzutgzpgyatzyf0whmp70tc9p5nxsq762hh6wljwanqa3kenhn0kkkm2q39t4jkcjq7dxxqe4u7vt',
  marketViewingKeyHex:
    '61aba3bf41d2e3083a5a08184b3490d30e6ccc0a43b8c3b2b6e65e86816c4472c61b61796548373982383658fc0114156b1372a25ba4cd9744d586697c10e423',
  marketViewingKeyBech32:
    'tdashivk1vx46806p6t3sswj6pqvykdys6v8xenq2gwuv8v4kue0gdqtvg3evvxmp09j5sdeesgurvk8uqy2p26cnw239hfxdjazdtpnf0sgwggcdshq3q',
  /** Fresh non-duplicate testnet address at diversifier index 2 for marketViewingKey */
  freshAddress: 'tdash1zqujn2nra90gf3dratpch4mclclnhu83legp35qn0g3t48yq8pv2gcdu5mrqtrh487345pcksu075',
  /** Account default address (diversifier index 0) for marketViewingKey — must be rejected */
  defaultAddress: 'tdash1zzhh4akl0vqh9439364ne8nyadxqldsx4tzl5jznaqnygxpw7k54wf3jpmxkmgfnklj7jrc4dp68m',
  /** Mainnet encoding of marketAddress — wrong network */
  mainnetAddress: 'dash1zzutgzpgyatzyf0whmp70tc9p5nxsq762hh6wljwanqa3kenhn0kkkm2q39t4jkcjq7dxxqfgq9kj',
  /** Mainnet encoding of marketViewingKey — wrong network */
  mainnetViewingKey:
    'dashivk1vx46806p6t3sswj6pqvykdys6v8xenq2gwuv8v4kue0gdqtvg3evvxmp09j5sdeesgurvk8uqy2p26cnw239hfxdjazdtpnf0sgwggc5xwwek',
  /** Sample 1 (docs) viewing key — valid testnet key, does NOT match market/fresh address */
  otherViewingKeyHex:
    '23b1675906e1d5470d562107ea025abfc3ffe7c6179e48422a15f461c6805e96ded86b831e44486ca51c2f150c8bc78d31cdf4bcbafd5e150c64f4b45a5a5013',
  /** Sample 3 (meetup) address — unverified campaign */
  meetupAddress: 'tdash1zzwfdhmdesqwvl3ukmhed7zrpns6pg7qeyynnw4cghxdt6ea3ht72zjryj9y80jyugf7lxq28fmgs',
} as const;

declare global {
  interface Window {
    __dashfundFixture?: {
      signInAs(who: 'organizer' | 'curator'): void;
      signOut(): void;
    };
  }
}

export async function assertNoOverflow(page: Page, contextLabel?: string): Promise<void> {
  const { scrollWidth, clientWidth, url } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    url: location.pathname + location.search,
  }));
  const label = contextLabel ? `${contextLabel} (${url})` : url;
  expect(scrollWidth, `Horizontal overflow on ${label}: scrollWidth=${scrollWidth} > clientWidth=${clientWidth}`).toBeLessThanOrEqual(
    clientWidth,
  );
}

export async function signInAs(page: Page, who: 'organizer' | 'curator'): Promise<void> {
  await page.waitForFunction(() => Boolean(window.__dashfundFixture?.signInAs));
  await page.evaluate((role) => window.__dashfundFixture!.signInAs(role), who);
  await expect(page.locator('.account-trigger')).toBeVisible();
}

export async function openNavLink(page: Page, label: string, isMobile: boolean): Promise<void> {
  if (isMobile) {
    const menuBtn = page.getByRole('button', { name: 'Menu' });
    if ((await menuBtn.getAttribute('aria-expanded')) !== 'true') {
      await menuBtn.click();
    }
    await page.locator('.mobile-nav').getByRole('link', { name: label, exact: true }).click();
  } else {
    await page.locator('header .nav, header .header-actions').getByRole('link', { name: label, exact: true }).first().click();
  }
}

export async function openSignInFromHeader(page: Page, isMobile: boolean): Promise<void> {
  if (isMobile) {
    const menuBtn = page.getByRole('button', { name: 'Menu' });
    if ((await menuBtn.getAttribute('aria-expanded')) !== 'true') {
      await menuBtn.click();
    }
    await page.locator('.mobile-nav').getByRole('button', { name: 'Sign in', exact: true }).click();
  } else {
    await page.locator('header').getByRole('button', { name: 'Sign in', exact: true }).click();
  }
}

export async function openAccountMenuItem(page: Page, label: string): Promise<void> {
  await page.locator('.account-trigger').click();
  await page.getByRole('menuitem', { name: label }).click();
}

/**
 * Shared test fixture:
 * - Grants clipboard read/write permissions so copy & share controls can be verified.
 * - Fails automatically on any console error or uncaught pageerror across every visited page.
 * - Checks for horizontal overflow (scrollWidth <= clientWidth) on every visited page.
 */
export const test = base.extend<{ checkPageHealth: () => Promise<void> }>({
  context: async ({ context }, use) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await use(context);
  },

  page: async ({ page }, use, testInfo) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (message) => {
      if (message.type() === 'error') {
        consoleErrors.push(message.text());
      }
    });
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });

    await use(page);

    if (!page.isClosed()) {
      const url = page.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (testInfo.status === 'passed') {
          await assertNoOverflow(page, 'teardown');
        }
      }
    }

    if (testInfo.status === 'passed') {
      expect(consoleErrors, `Console errors observed: ${consoleErrors.join('; ')}`).toEqual([]);
      expect(pageErrors, `Page errors observed: ${pageErrors.join('; ')}`).toEqual([]);
    }
  },

  checkPageHealth: async ({ page }, use) => {
    await use(async () => {
      await assertNoOverflow(page);
    });
  },
});

export { expect, type Locator, type Page } from '@playwright/test';
