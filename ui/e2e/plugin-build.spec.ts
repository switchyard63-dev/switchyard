import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';

// The build that ships in the plugin (`npm run build`): it talks only to the IDE, says so when it cannot, and holds no fake data.
// There is no IDE here: this file plays the plugin's side of the bridge the way WebHost.kt does.
// With PLUGIN_UI_URL=http://localhost:4200 the connection tests run against `npm run start:plugin` instead.

const devServer = process.env['PLUGIN_UI_URL'];
const root = join(__dirname, '..', 'dist', 'switchyard', 'browser');
const shipped = () => {
  try {
    return readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
  } catch {
    throw new Error('There is no plugin build. Run "npm run build" first.');
  }
};

/** The file types WebHost.kt knows, read from it. A file of any other type would be refused by the IDE's browser. */
function typesOfWebHost(): Map<string, string> {
  const kotlin = readFileSync(join(__dirname, '../../src/main/kotlin/switchyard/ide/WebHost.kt'), 'utf8');
  const types = new Map<string, string>();
  for (const [, extensions = '', type = ''] of kotlin.matchAll(/^ +("[\w", ]+") -> "([\w/+-]+[^"]*)"$/gm))
    for (const [extension] of extensions.matchAll(/\w+/g)) types.set(extension, type);
  return types;
}

interface Host {
  /** The address of index.html, and of the folder it is in. */
  url: string;
  folder: string;
  /** What the page asked for, and whether it is in the build. */
  asked: { path: string; found: boolean }[];
}

/** Serves the build as WebHost.kt does: under a secret path, with those types, and nothing outside it. */
const test = base.extend<{ host: Host }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright insists on a destructured argument here
  host: async ({}, use) => {
    if (devServer) {
      const folder = new URL('.', devServer).href;
      return use({ url: folder, folder, asked: [] });
    }
    const secret = '/Zk3_secret-path/';
    const types = typesOfWebHost();
    const files = new Map(
      shipped().map((file) => [secret + file.slice(root.length + 1).replaceAll('\\', '/'), readFileSync(file)]),
    );
    const asked: Host['asked'] = [];
    const server = createServer((request, response) => {
      const path = (request.url ?? '').replace(/\?.*$/, '');
      const file = path === secret ? `${secret}index.html` : path;
      const body = files.get(file);
      asked.push({ path, found: !!body });
      response.setHeader('cache-control', 'no-store');
      if (body) response.setHeader('content-type', types.get(extname(file).slice(1)) ?? 'application/octet-stream');
      response.writeHead(body ? 200 : 404).end(body ?? 'Not found');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const folder = `http://127.0.0.1:${(server.address() as AddressInfo).port}${secret}`;
    await use({ url: `${folder}index.html`, folder, asked });
    // The browser keeps connections open that it does not use, and close() would wait for those.
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    expect(asked.filter(({ path, found }) => !found && path !== '/favicon.ico')).toEqual([]);
  },
});

const state = {
  ide: 'Test IDE',
  activeWorkspaceId: 'w1',
  tasks: [],
  workspaces: [{ id: 'w1', name: 'Real workspace', repos: [] }],
  hooks: {
    installed: false,
    disabledBySettings: false,
    configFile: '',
    copilotExe: '',
    claudeAcp: '',
    claudeExe: '',
    ideMcpUrl: '',
  },
};

interface PluginWindow {
  /** While set, every request for the state fails with it. */
  refusal: string;
  switchyardNative: { post(text: string): void };
  __switchyardReady?(): void;
  __switchyardReceive(reply: unknown): void;
}

/** What WebHost.kt does once the page has loaded: puts in its side of the bridge, and says that it is there. */
async function connect(page: Page, refusal = ''): Promise<void> {
  await page.evaluate(
    ([answer, why]) => {
      const plugin = window as unknown as PluginWindow;
      plugin.refusal = why;
      plugin.switchyardNative = {
        post: (text) => {
          const { id, type } = JSON.parse(text) as { id: number; type: string };
          const reply =
            type !== 'getState'
              ? { id, ok: true, result: null }
              : plugin.refusal
                ? { id, ok: false, error: plugin.refusal }
                : { id, ok: true, result: answer };
          setTimeout(() => plugin.__switchyardReceive(reply));
        },
      };
      plugin.__switchyardReady?.();
    },
    [state, refusal] as const,
  );
  await page.clock.runFor(1000);
}

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const lost = (page: Page) => page.getByRole('heading', { name: "Can't reach the IDE" });
const retry = (page: Page) => page.getByRole('button', { name: 'Retry' });

test.describe('its files', () => {
  test.skip(!!devServer, 'a dev server does not serve the files that ship');

  test('hold no fake data', () => {
    const code = shipped()
      .filter((file) => /\.(js|html)$/.test(file))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    expect(code.includes('__switchyardReady'), 'the code was read').toBe(true);
    // Phrases from core/backend/mock/ and mock-bridge.ts that appear nowhere else in the source.
    const fake = ['Browser mock', '__mock', '(mock reply)', 'Order export', 'orders-api'];
    expect(fake.filter((text) => code.includes(text))).toEqual([]);
  });

  test('are all of a type that WebHost.kt serves', () => {
    const types = typesOfWebHost();
    expect(types.get('js')).toMatch(/^text\/javascript/);
    expect(types.get('woff2')).toBe('font/woff2');
    const unknown = shipped().filter((file) => !types.has(extname(file).slice(1)));
    expect(unknown).toEqual([]);
  });
});

test.describe('connecting', () => {
  test.beforeEach(({ page }) => page.clock.install());

  test('it tries for 10 seconds, then says that it cannot reach the IDE, and still takes a late one', async ({
    page,
    host,
  }) => {
    await page.goto(host.url);
    await page.clock.runFor(9000);
    await expect(page.getByRole('status')).toContainText('Loading');
    await expect(lost(page)).toHaveCount(0);
    await page.clock.runFor(2000);
    await expect(lost(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'New task' })).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('TB-');
    expect(await page.evaluate(() => '__mock' in window)).toBe(false);

    await connect(page);
    await expect(heading(page, 'Real workspace')).toBeVisible();
    await expect(lost(page)).toHaveCount(0);
  });

  test('Retry loads the page again, and the IDE can connect then', async ({ page, host }) => {
    await page.goto(host.url);
    await page.clock.runFor(11_000);
    const loaded = page.waitForEvent('load');
    await retry(page).click();
    await loaded;
    await page.clock.runFor(500);
    await expect(page.getByRole('status')).toContainText('Loading');
    await expect(lost(page)).toHaveCount(0);
    await connect(page);
    await expect(heading(page, 'Real workspace')).toBeVisible();
  });

  test('a first load that fails says why, and Retry asks again', async ({ page, host }) => {
    await page.goto(host.url);
    await connect(page, 'The registry is locked');
    await expect(page.getByRole('alert')).toContainText('The registry is locked');
    await page.evaluate(() => ((window as unknown as PluginWindow).refusal = ''));
    await retry(page).click();
    await page.clock.runFor(1000);
    await expect(heading(page, 'Real workspace')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

test.describe('its pages', () => {
  test.beforeEach(({ page }) => page.clock.install());

  test('have addresses under the path they are served from, and load when they are opened', async ({ page, host }) => {
    await page.goto(host.url);
    await connect(page);
    await expect(heading(page, 'Real workspace')).toBeVisible();
    await expect(page).toHaveURL(`${host.folder}#/board`);
    const chunks = () => host.asked.filter(({ path }) => path.includes('chunk-')).length;
    const atStart = chunks();
    for (const [name, address, title] of [
      ['Project stats', '#/stats', 'Stats'],
      ['Reviews', '#/reviews', 'Reviews'],
      ['Dashboard', '#/dashboard', 'Dashboard'],
    ] as const) {
      await page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name, exact: true }).click();
      await expect(heading(page, title)).toBeVisible();
      await expect(page).toHaveURL(host.folder + address);
    }
    if (!devServer) {
      expect(chunks()).toBeGreaterThan(atStart);
      expect(shipped().filter((file) => /chunk-[^/\\]*\.js$/.test(file)).length).toBeGreaterThan(6);
    }

    await page.goBack();
    await expect(heading(page, 'Reviews')).toBeVisible();
    await expect(page).toHaveURL(`${host.folder}#/reviews`);
    await page.reload();
    await connect(page);
    await expect(heading(page, 'Reviews')).toBeVisible();
    await expect(page).toHaveURL(`${host.folder}#/reviews`);

    // Dialogs load when they are opened, too.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  });

  test('an unknown Task is called missing only once the IDE has sent the state', async ({ page, host }) => {
    await page.goto(`${host.folder}#/tasks/gone`);
    await page.clock.runFor(3000);
    await expect(page.getByRole('status')).toContainText('Loading');
    await expect(page.locator('body')).not.toContainText('no longer exists');
    await expect(page).toHaveURL(/#\/tasks\/gone$/);
    await connect(page);
    await expect(heading(page, 'Real workspace')).toBeVisible();
    await expect(page).toHaveURL(`${host.folder}#/board`);
    await expect(page.getByRole('group', { name: 'Messages' })).toContainText('That Task no longer exists.');
  });
});
