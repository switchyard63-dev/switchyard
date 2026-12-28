import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { expect, test as base } from '@playwright/test';

const root = join(__dirname, '..', 'dist', 'mock', 'browser');
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};

/**
 * Serves the mock build (`npm run build:mock`) on a free port, one server per worker, and makes it the base URL.
 * Whatever a test looks at, it fails when a script on the page fails or the page contacts an outside site.
 */
export const test = base.extend<{ soundPage: void }, { mockApp: string }>({
  mockApp: [
    // eslint-disable-next-line no-empty-pattern -- Playwright insists on a destructured argument here
    async ({}, use) => {
      await readFile(join(root, 'index.html')).catch(() => {
        throw new Error('There is no mock build. Run "npm run build:mock" first.');
      });
      const server = createServer((request, response) => {
        const path = normalize(new URL(request.url ?? '/', 'http://localhost').pathname);
        const file = path.endsWith('/') || path.endsWith('\\') ? 'index.html' : path;
        readFile(join(root, file)).then(
          (body) => response.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream').end(body),
          () => response.writeHead(404).end(),
        );
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
      // The browser keeps connections open that it does not use, and close() would wait for those.
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
    { scope: 'worker' },
  ],
  baseURL: ({ mockApp }, use) => use(mockApp),
  soundPage: [
    async ({ context, mockApp }, use) => {
      const errors: string[] = [];
      const outside: string[] = [];
      // Only the server above, and data held in the page itself, are not "outside".
      const own = [mockApp, 'data:', 'blob:', 'about:'];
      const note = (address: string) => {
        if (!own.some((start) => address.startsWith(start))) outside.push(address);
      };
      context.on('weberror', (problem) => errors.push(String(problem.error())));
      context.on('request', (request) => note(request.url()));
      context.on('page', (page) => page.on('websocket', (socket) => note(socket.url())));
      await use();
      expect(errors, 'script errors on the page').toEqual([]);
      expect(outside, 'outside sites contacted').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
