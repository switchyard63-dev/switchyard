"""
Checks the build that ships in the plugin: it talks only to the IDE, says so when it cannot, and holds no fake data.

    cd ui && npm run build
    python e2e/plugin_build.py [--chrome /usr/bin/google-chrome]
    python e2e/plugin_build.py --url http://localhost:4200      # the same connection checks against `npm run start:plugin`

There is no IDE here: this file plays the plugin's side of the bridge the way WebHost.kt does.
"""
import argparse, http.server, json, os, pathlib, re, sys, threading, urllib.parse
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(); ap.add_argument('--chrome'); ap.add_argument('--url')
ap.add_argument('--dist', default=os.path.join(os.path.dirname(__file__), '..', 'dist', 'switchyard', 'browser'))
args = ap.parse_args()

failures = []
def check(name, cond, detail=''):
    print(('ok   ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail and not cond else ''))
    if not cond: failures.append(name)

URL = args.url
if not URL:
    # Phrases from mock-backend.ts and mock-bridge.ts that appear nowhere else in the source.
    bundle = '\n'.join(f.read_text('utf-8') for f in pathlib.Path(args.dist).rglob('*') if f.suffix in ('.js', '.html'))
    check('the bundle was read', '__switchyardReady' in bundle)
    for text in ('Browser mock', '__mock', '(mock reply)', 'Order export', 'orders-api'): check(f'the bundle does not contain "{text}"', text not in bundle)

    # The types WebHost.kt knows, read from it. A chunk of any other type would be refused by the IDE's browser.
    host = (pathlib.Path(__file__).parents[2] / 'src/main/kotlin/switchyard/ide/WebHost.kt').read_text('utf-8')
    TYPES = {ext: kind for exts, kind in re.findall(r'^ +("[\w", ]+") -> "([\w/+-]+[^"]*)"$', host, re.M) for ext in re.findall(r'\w+', exts)}
    check('the file types WebHost.kt serves were read', TYPES.get('js', '').startswith('text/javascript') and TYPES.get('woff2') == 'font/woff2', TYPES)
    shipped = {f.suffix[1:] for f in pathlib.Path(args.dist).rglob('*') if f.is_file()}
    check('it serves every type of file in the build', shipped <= set(TYPES), shipped - set(TYPES))
    check('the build holds lazy chunks', len(list(pathlib.Path(args.dist).glob('chunk-*.js'))) > 6)

    # Serves the build as WebHost.kt does: under a secret path, with those types, and nothing outside it.
    TOKEN = 'Zk3_secret-path'; served = []
    class Host(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a, **k): pass
        def do_GET(self):
            path = self.path.split('?')[0]; rel = path.removeprefix(f'/{TOKEN}/').lstrip('/') or 'index.html'
            file = pathlib.Path(args.dist) / rel
            found = path.startswith(f'/{TOKEN}/') and file.is_file(); served.append((self.path, found))
            body = file.read_bytes() if found else b'Not found'
            self.send_response(200 if found else 404); self.send_header('Content-Type', TYPES.get(rel.rsplit('.', 1)[-1], 'application/octet-stream') if found else 'text/plain')
            self.send_header('Cache-Control', 'no-store'); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Host)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    URL = f'http://127.0.0.1:{srv.server_address[1]}/{TOKEN}/index.html'

STATE = {'ide': 'Test IDE', 'activeWorkspaceId': 'w1', 'tasks': [], 'workspaces': [{'id': 'w1', 'name': 'Real workspace', 'repos': []}],
         'hooks': {'installed': False, 'disabledBySettings': False, 'configFile': '', 'copilotExe': '', 'claudeAcp': '', 'claudeExe': '', 'ideMcpUrl': ''}}
CONNECT = """window.switchyardNative = { post: (text) => { const m = JSON.parse(text); setTimeout(() => window.__switchyardReceive({ id: m.id, ok: true, result: m.type === 'getState' ? %s : null })); } };
if (window.__switchyardReady) window.__switchyardReady();""" % json.dumps(STATE)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=args.chrome, args=['--no-sandbox']) if args.chrome else p.chromium.launch()
    pg = b.new_page(); pg.clock.install()
    lost = pg.get_by_role('heading', name="Can't reach the IDE"); real = pg.get_by_role('heading', name='Real workspace')

    pg.goto(URL); pg.clock.run_for(9000)
    check('it is still trying at 9 seconds, and says it is loading', lost.count() == 0 and 'Loading' in pg.get_by_role('status').inner_text())
    pg.clock.run_for(2000)
    check('after 10 seconds it says it cannot reach the IDE', lost.count() == 1)
    check('it shows no board and no fake data', pg.get_by_role('button', name='New task').count() == 0 and 'TB-' not in pg.locator('body').inner_text())
    check('the page has no test hook', pg.evaluate("'__mock' in window") is False)

    pg.evaluate(CONNECT); pg.clock.run_for(1000)
    check('a late connection brings up the real state by itself', lost.count() == 0 and real.count() == 1)

    pg.goto(URL); pg.clock.run_for(11000)
    with pg.expect_navigation(): pg.get_by_role('button', name='Retry').click()
    pg.clock.run_for(500)
    check('Retry loads the page again', lost.count() == 0)
    pg.evaluate(CONNECT); pg.clock.run_for(1000)
    check('the IDE can connect after Retry', real.count() == 1)

    # Connected, but the first request for the state fails.
    pg.goto(URL); pg.evaluate(CONNECT.replace('ok: true, result:', "ok: !window.refuse, error: 'The registry is locked', result:").replace('window.switchyardNative', 'window.refuse = true; window.switchyardNative', 1)); pg.clock.run_for(1000)
    check('a failed first load says why', 'The registry is locked' in pg.get_by_role('alert').inner_text())
    pg.evaluate('window.refuse = false'); pg.get_by_role('button', name='Retry').click(); pg.clock.run_for(1000)
    check('Retry then loads the state', real.count() == 1 and pg.get_by_role('alert').count() == 0)

    # Pages have addresses of their own, and load when they are first opened. The IDE may take its time, so nothing is called missing before the first state.
    def connect(state=STATE): pg.evaluate(CONNECT.replace(json.dumps(STATE), json.dumps(state))); pg.clock.run_for(1000)
    base = urllib.parse.urljoin(URL, '.')
    heading = lambda name: pg.get_by_role('heading', level=1, name=name)
    pg.goto('about:blank'); pg.goto(URL); connect(); heading('Real workspace').wait_for()
    check('the app starts on the board, and keeps the path it is served from', pg.url == base + '#/board', pg.url)
    if not args.url: at_start = len([p for p, _ in served if 'chunk-' in p])
    for button, address, title in (('Project stats', '#/stats', 'Stats'), ('Reviews', '#/reviews', 'Reviews'), ('Dashboard', '#/dashboard', 'Dashboard')):
        pg.get_by_role('navigation', name='Pages').get_by_role('button', name=button, exact=True).click(); heading(title).wait_for()
        check(f'{button} opens at {address}', pg.url == base + address, pg.url)
    if not args.url: check('pages load when they are opened, not before', len([p for p, _ in served if 'chunk-' in p]) > at_start)
    pg.go_back(); heading('Reviews').wait_for(); check('Back returns to the page before', pg.url == base + '#/reviews', pg.url)
    pg.reload(); connect(); heading('Reviews').wait_for(); check('a reload stays on the page', pg.url == base + '#/reviews', pg.url)
    pg.get_by_role('button', name='Settings', exact=True).click(); pg.get_by_role('dialog', name='Settings').wait_for()
    check('a dialog loads when it is opened', True)
    pg.goto('about:blank'); pg.goto(base + '#/tasks/gone'); pg.clock.run_for(3000)
    check('an unknown Task is not called missing before the first state', 'no longer exists' not in pg.locator('body').inner_text() and pg.url.endswith('#/tasks/gone'), pg.url)
    connect(); heading('Real workspace').wait_for()
    check('after it the board shows, with a message', pg.url == base + '#/board' and 'That Task no longer exists.' in pg.locator('sy-messages').inner_text(), pg.url)
    if not args.url: check('every file the page asked for was served', all(ok for p, ok in served if p != '/favicon.ico'), [p for p, ok in served if not ok])
    b.close()

print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
