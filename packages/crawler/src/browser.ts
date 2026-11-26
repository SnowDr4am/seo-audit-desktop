import { assertHostAllowed, AppError, resolveAllowedAddress } from '@scanner/shared';

export type BrowserLaunchOptions = {
  browsersDir?: string;
  executablePath?: string;
};

export type Browser = Awaited<ReturnType<typeof launchChromium>>;
type BrowserContext = Awaited<ReturnType<Browser['newContext']>>;

export async function launchChromium(options: BrowserLaunchOptions, purpose: string) {
  if (options.browsersDir !== undefined) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = options.browsersDir;
  }
  // Imported after the env var is set: playwright-core resolves its browser registry on load.
  const { chromium } = await import('playwright-core');
  try {
    return await chromium.launch({
      headless: true,
      ...(options.executablePath === undefined ? {} : { executablePath: options.executablePath }),
    });
  } catch (cause) {
    throw new AppError('BROWSER_UNAVAILABLE', `Chromium for ${purpose} is not available`, {
      browsersDir: options.browsersDir ?? null,
      cause: cause instanceof Error ? cause.message : String(cause),
    });
  }
}

/** One verdict per hostname for the life of a browser: DNS is resolved once, not per request. */
export function createHostGuard(
  allowPrivateTargets: boolean,
): (hostname: string) => Promise<boolean> {
  const verdicts = new Map<string, Promise<boolean>>();
  return (hostname) => {
    const cached = verdicts.get(hostname);
    if (cached !== undefined) return cached;
    const verdict = (async () => {
      try {
        assertHostAllowed(hostname, allowPrivateTargets);
        await resolveAllowedAddress(hostname, { allowPrivateTargets });
        return true;
      } catch {
        return false;
      }
    })();
    verdicts.set(hostname, verdict);
    return verdict;
  };
}

/**
 * Every subresource a page asks for goes through the same address blocklist as `safeFetch`
 * (SECURITY.md § 4): a page cannot use the browser to reach an address the HTTP layer would
 * have refused. Past `maxSubresources` further requests are refused too, and counted.
 */
export async function guardContext(
  context: BrowserContext,
  hostAllowed: (hostname: string) => Promise<boolean>,
  maxSubresources = Number.POSITIVE_INFINITY,
): Promise<{ blocked: () => number }> {
  let blocked = 0;
  let subresources = 0;
  await context.route('**/*', (route) => {
    let parsed: URL;
    try {
      parsed = new URL(route.request().url());
    } catch {
      blocked += 1;
      return route.abort();
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      blocked += 1;
      return route.abort();
    }
    subresources += 1;
    if (subresources > maxSubresources) {
      blocked += 1;
      return route.abort();
    }
    return hostAllowed(parsed.hostname).then((allowed) => {
      if (allowed) return route.continue();
      blocked += 1;
      return route.abort();
    });
  });
  return { blocked: () => blocked };
}
