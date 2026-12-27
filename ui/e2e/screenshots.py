"""
Product-page screenshots (1280x800) taken from the mock build with its fake data, so no real code, paths or names appear.

    cd ui && npm run build:mock
    python e2e/screenshots.py --out ../marketplace/screenshots [--chrome /usr/bin/google-chrome]
"""
import re, argparse, functools, http.server, os, socketserver, threading
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(); ap.add_argument('--chrome'); ap.add_argument('--out', default='../marketplace/screenshots')
ap.add_argument('--dist', default=os.path.join(os.path.dirname(__file__), '..', 'dist', 'mock', 'browser'))
args = ap.parse_args(); os.makedirs(args.out, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a, **k): pass
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=os.path.abspath(args.dist)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_address[1]}'

def shot(pg, name): pg.add_style_tag(content='footer.status{visibility:hidden}'); pg.wait_for_timeout(500); pg.screenshot(path=os.path.join(args.out, name)); print('saved', name)
def fresh(b):
    pg = b.new_page(viewport={'width': 1280, 'height': 800}); pg.goto(URL); pg.wait_for_timeout(3800); return pg

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=args.chrome, args=['--no-sandbox']) if args.chrome else p.chromium.launch()
    pg = fresh(b); shot(pg, '1-board.png'); pg.close()

    pg = fresh(b); pg.get_by_text('Order export').first.click(); pg.wait_for_timeout(1800); shot(pg, '2-task-chat.png'); pg.close()

    pg = fresh(b); pg.get_by_text('Order export').first.click(); pg.wait_for_timeout(1500)
    pg.locator('button').filter(has_text=re.compile(r'^Review\s*\d*$')).first.click(); pg.wait_for_timeout(600); shot(pg, '3-review.png'); pg.close()

    pg = fresh(b); pg.locator('nav.rail button[title^="Reviews"]').click(); pg.wait_for_timeout(800); shot(pg, '4-merge-requests.png'); pg.close()

    pg = fresh(b); pg.get_by_role('button', name='New task').click(); pg.wait_for_timeout(500)
    pg.get_by_placeholder('TB-101').fill('TB-103'); pg.get_by_placeholder('Add checkout page').fill('Add order history page'); pg.wait_for_timeout(300)
    shot(pg, '5-new-task.png'); pg.close()

    pg = fresh(b); pg.locator('button[title="Project stats"]').click(); pg.wait_for_timeout(1500)
    pg.locator('main sy-segmented label', has_text='Weekly').click(); pg.locator('main sy-segmented label', has_text='Line').click(); pg.wait_for_timeout(400)
    pg.get_by_role('heading', name='Usage over time').scroll_into_view_if_needed(); shot(pg, '6-stats.png'); pg.close()

    pg = fresh(b); pg.get_by_text('Order export').first.click(); pg.wait_for_timeout(1500)
    pg.locator('button').filter(has_text=re.compile(r'^Models$')).first.click(); pg.wait_for_timeout(1500); shot(pg, '7-models.png'); pg.close()
    b.close()
