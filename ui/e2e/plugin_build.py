"""
Checks the build that ships in the plugin: it talks only to the IDE, says so when it cannot, and holds no fake data.

    cd ui && npm run build
    python e2e/plugin_build.py [--chrome /usr/bin/google-chrome]
    python e2e/plugin_build.py --url http://localhost:4200      # the same connection checks against `npm run start:plugin`

There is no IDE here: this file plays the plugin's side of the bridge the way WebHost.kt does.
"""
import argparse, functools, http.server, json, os, pathlib, socketserver, sys, threading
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

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a, **k): pass
    srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=os.path.abspath(args.dist)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    URL = f'http://127.0.0.1:{srv.server_address[1]}'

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
    b.close()

print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
