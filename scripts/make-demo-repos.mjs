// Creates three small demo git repos (a front end, an API and a database) plus a bare "remote" for each,
// so you can try Switchyard end to end, including Complete task (merge and push).
// Usage: node scripts/make-demo-repos.mjs [target-folder]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';

const target = resolve(process.argv[2] ?? join(homedir(), 'WebstormProjects', 'switchyard-demo'));
if (existsSync(target) && readdirSync(target).length) {
  console.error(`${target} already exists and is not empty. Pass another folder or delete it first.`);
  process.exit(1);
}
const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString();

const repos = {
  'shop-web': {
    'index.html': `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Shop</title><link rel="stylesheet" href="style.css" /></head>
  <body>
    <h1>Shop orders</h1>
    <form id="add"><input id="item" placeholder="New item" required /><button>Add order</button></form>
    <p id="error" hidden></p>
    <table><thead><tr><th>#</th><th>Item</th><th>Status</th></tr></thead><tbody id="orders"></tbody></table>
    <script src="app.js"></script>
  </body>
</html>
`,
    'style.css': `body { font: 15px system-ui; margin: 2rem auto; max-width: 40rem; }
table { width: 100%; border-collapse: collapse; }
td, th { text-align: left; padding: .4rem; border-bottom: 1px solid #ddd; }
#error { color: #b00020; }
`,
    'app.js': `// The API address can be overridden with ?api=http://localhost:3100
const API = new URLSearchParams(location.search).get('api') || 'http://localhost:3000';

async function load() {
  const res = await fetch(API + '/orders');
  const orders = await res.json();
  const body = document.getElementById('orders');
  body.replaceChildren();
  for (const o of orders) {
    const row = body.insertRow();
    row.insertCell().textContent = o.id;
    row.insertCell().textContent = o.item;
    row.insertCell().textContent = o.status;
  }
}

document.getElementById('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const item = document.getElementById('item');
  const res = await fetch(API + '/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item: item.value }) });
  if (!res.ok) {
    const err = document.getElementById('error');
    err.hidden = false;
    err.textContent = 'Could not add the order';
    return;
  }
  item.value = '';
  load();
});

load();
`,
    'serve.js': `// Static file server for the front end. Port is 4000 plus SWITCHYARD_PORT_OFFSET so several Tasks can run at once.
const http = require('http');
const fs = require('fs');
const path = require('path');
const port = 4000 + Number(process.env.SWITCHYARD_PORT_OFFSET || 0);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
http
  .createServer((req, res) => {
    const file = path.join(__dirname, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
    if (!file.startsWith(__dirname) || !fs.existsSync(file)) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('Content-Type', types[path.extname(file)] || 'text/plain');
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, () => console.log('shop-web on http://localhost:' + port));
`,
    'package.json': '{\n  "name": "shop-web",\n  "version": "1.0.0",\n  "scripts": { "start": "node serve.js" }\n}\n',
    'README.md': '# shop-web\n\nSmall front end for the shop orders API.\n\n    npm start      # http://localhost:4000 (+ SWITCHYARD_PORT_OFFSET)\n\nIdeas to try as tasks:\n- Add a "Download CSV" button (needs a new endpoint in shop-api)\n- Show the order status as a coloured badge\n',
  },
  'shop-api': {
    'store.js': `// In-memory order store. Real persistence would use the schema in shop-db.
const orders = [
  { id: 1, item: 'Keyboard', status: 'shipped' },
  { id: 2, item: 'Monitor', status: 'pending' },
  { id: 3, item: 'Desk lamp', status: 'pending' },
];
let nextId = 4;

module.exports = {
  all: () => orders.slice(),
  find: (id) => orders.find((o) => o.id === id),
  add: (item) => {
    const order = { id: nextId++, item, status: 'pending' };
    orders.push(order);
    return order;
  },
};
`,
    'app.js': `const http = require('http');
const store = require('./store');

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch { resolve(null); }
    });
  });
}

module.exports = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/orders' && req.method === 'GET') return send(res, 200, store.all());

  if (url.pathname === '/orders' && req.method === 'POST') {
    const body = await readJson(req);
    if (!body || !body.item) return send(res, 400, { error: 'item is required' });
    return send(res, 201, store.add(body.item));
  }

  const one = url.pathname.match(/^\\/orders\\/(\\d+)$/);
  if (one && req.method === 'GET') {
    // BUG: a missing order should be a 404. The test in test/orders.test.js fails until this is fixed.
    return send(res, 200, store.find(Number(one[1])) || null);
  }

  send(res, 404, { error: 'not found' });
});
`,
    'server.js': `// Port is 3000 plus SWITCHYARD_PORT_OFFSET so several Tasks can run at once.
const port = Number(process.env.PORT || 3000 + Number(process.env.SWITCHYARD_PORT_OFFSET || 0));
require('./app').listen(port, () => console.log('shop-api on http://localhost:' + port));
`,
    'test/orders.test.js': `const test = require('node:test');
const assert = require('node:assert');
const server = require('../app');

test.before(() => new Promise((r) => server.listen(0, r)));
test.after(() => server.close());
const url = (p) => 'http://localhost:' + server.address().port + p;

test('lists orders', async () => {
  const res = await fetch(url('/orders'));
  assert.strictEqual(res.status, 200);
  assert.ok((await res.json()).length >= 3);
});

test('creates an order', async () => {
  const res = await fetch(url('/orders'), { method: 'POST', body: JSON.stringify({ item: 'Mouse' }) });
  assert.strictEqual(res.status, 201);
});

test('rejects an order without an item', async () => {
  const res = await fetch(url('/orders'), { method: 'POST', body: '{}' });
  assert.strictEqual(res.status, 400);
});

test('returns 404 for an order that does not exist', async () => {
  const res = await fetch(url('/orders/999'));
  assert.strictEqual(res.status, 404); // currently fails: see the BUG note in app.js
});
`,
    'package.json': '{\n  "name": "shop-api",\n  "version": "1.0.0",\n  "scripts": { "start": "node server.js", "test": "node --test" }\n}\n',
    'README.md': '# shop-api\n\nTiny orders API with no dependencies.\n\n    npm start     # http://localhost:3000 (+ SWITCHYARD_PORT_OFFSET)\n    npm test      # one test fails on purpose\n\nIdeas to try as tasks:\n- Fix the failing 404 test\n- Add `GET /orders/export` returning CSV\n- Add an order `status` filter: `GET /orders?status=pending`\n',
  },
  'shop-db': {
    'migrations/001_init.sql': 'CREATE TABLE orders (\n  id INTEGER PRIMARY KEY,\n  item TEXT NOT NULL\n);\n',
    'migrations/002_add_status.sql': "ALTER TABLE orders ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';\n",
    'seed.sql': "INSERT INTO orders (item, status) VALUES\n  ('Keyboard', 'shipped'),\n  ('Monitor', 'pending'),\n  ('Desk lamp', 'pending');\n",
    'README.md': '# shop-db\n\nSchema for the shop, as numbered migrations. Apply them in order, then `seed.sql`.\n\nIdeas to try as tasks:\n- Add `003_add_created_at.sql` (a `created_at` column and an index on it)\n- Add a `customers` table and link orders to it (touches shop-api too)\n',
  },
};

mkdirSync(target, { recursive: true });
for (const [name, files] of Object.entries(repos)) {
  const dir = join(target, name);
  const remote = join(target, `${name}-remote.git`);
  mkdirSync(dir);
  git(dir, 'init', '-b', 'main');
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'Initial commit');
  git(target, 'init', '--bare', '-b', 'main', remote);
  git(dir, 'remote', 'add', 'origin', remote);
  git(dir, 'push', '-u', 'origin', 'main');
  console.log(`created ${dir}`);
}
console.log(`\nDone. In Switchyard: create a Workspace, then Add repo for each of:\n  ${Object.keys(repos).map((n) => join(target, n)).join('\n  ')}`);
console.log('Pushes go to the *-remote.git folders next to them, so nothing real is touched.');
