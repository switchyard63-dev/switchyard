import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { test as base } from '@playwright/test';

const root = join(__dirname, '..', 'dist', 'mock', 'browser');
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};

/** Serves the mock build (`npm run build:mock`) on a free port, one server per worker, and makes it the base URL. */
export const test = base.extend<object, { mockApp: string }>({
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
      await new Promise((resolve) => server.close(resolve));
    },
    { scope: 'worker' },
  ],
  baseURL: ({ mockApp }, use) => use(mockApp),
});

export { expect } from '@playwright/test';
