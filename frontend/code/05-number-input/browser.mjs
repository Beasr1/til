// Launches the browser the scripts run in. BROWSER picks chromium (default), firefox or webkit;
// install one with `npx playwright install <name>`. CHROMIUM_PATH points at a Chromium you already have.
import { chromium, firefox, webkit } from 'playwright';

const engines = { chromium, firefox, webkit };
export const browserName = process.env.BROWSER ?? 'chromium';

export async function launch() {
  const engine = engines[browserName];
  if (!engine) throw new Error(`BROWSER must be chromium, firefox or webkit, not ${browserName}`);
  const browser = await engine.launch(
    browserName === 'chromium' && process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  console.log(`${browserName} ${browser.version()}\n`);
  return browser;
}
