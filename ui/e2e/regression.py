"""
Browser regression checks for the Switchyard UI, run against the built UI with its built-in mock data.

    cd ui && npm run build
    pip install playwright && playwright install chromium
    python e2e/regression.py            # serves dist/switchyard/browser itself
    python e2e/regression.py --chrome /usr/bin/google-chrome

Every check pins something that broke once. Add one whenever a UI bug is fixed.
"""
import argparse, functools, http.server, os, socketserver, sys, threading
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(); ap.add_argument('--chrome'); ap.add_argument('--dist', default=os.path.join(os.path.dirname(__file__), '..', 'dist', 'switchyard', 'browser'))
args = ap.parse_args()

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a, **k): pass
handler = functools.partial(Quiet, directory=os.path.abspath(args.dist))
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.TCPServer(('127.0.0.1', 0), handler); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_address[1]}'

failures, errors = [], []
def check(name, cond, detail=''):
    print(('ok   ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail and not cond else ''))
    if not cond: failures.append(name)

def fresh(b, w=1500, h=900):
    pg = b.new_page(viewport={'width': w, 'height': h}); pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(3800); return pg

def open_task(pg, title='Add login'):
    pg.get_by_text(title).first.click(); pg.wait_for_timeout(1500)

def drag(pg, a, tx, ty):
    pg.mouse.move(a['x'], a['y']); pg.mouse.down()
    for i in range(1, 10): pg.mouse.move(a['x'] + i * 15, a['y'] + i * 5)
    pg.mouse.move(tx, ty, steps=10); pg.wait_for_timeout(150)
    hint = pg.locator('.snapprev').count(); pg.mouse.up(); pg.wait_for_timeout(400); return hint

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=args.chrome, args=['--no-sandbox']) if args.chrome else p.chromium.launch()

    # Board: lanes use the whole width, in one row when there is room, wrapping only when narrow.
    pg = fresh(b, 1900, 700)
    lanes = pg.locator('.cols .col'); boxes = [lanes.nth(i).bounding_box() for i in range(lanes.count())]
    check('board has four lanes', len(boxes) == 4, len(boxes))
    check('board lanes share one row on a wide window', len({round(x['y']) for x in boxes}) == 1)
    check('board lanes fill the page width', boxes[-1]['x'] + boxes[-1]['width'] > 1800, boxes[-1])
    pg.set_viewport_size({'width': 1000, 'height': 700}); pg.wait_for_timeout(300)
    check('board lanes wrap on a narrow window', len({round(lanes.nth(i).bounding_box()['y']) for i in range(4)}) > 1)
    pg.close()

    # Footer pickers: opening one closes the other, and the second stays clickable.
    pg = fresh(b); open_task(pg, 'Order export'); pg.get_by_text('Allow once').first.click(); pg.wait_for_timeout(2500)
    pk = pg.locator('sy-pick'); check('footer has model and effort pickers', pk.count() == 2, pk.count())
    if pk.count() == 2:
        pk.nth(0).locator('button').first.click(); pg.wait_for_timeout(250)
        pk.nth(1).locator('button').first.click(); pg.wait_for_timeout(250)
        check('only one picker menu is open at a time', pg.locator('.pk-m').count() == 1, pg.locator('.pk-m').count())
    pg.close()

    # Dashboard: nothing spills out of its card, and a card without a reply has no stray gap.
    pg = fresh(b); pg.locator('button[title^="Dashboard"]').click(); pg.wait_for_timeout(2500)
    cards = pg.locator('.db-card'); check('dashboard shows a card per ongoing task', cards.count() >= 2, cards.count())
    ok = True
    for i in range(cards.count()):
        c = cards.nth(i).bounding_box(); n = cards.nth(i).locator('.db-now').bounding_box()
        ok &= n['x'] + n['width'] <= c['x'] + c['width'] + 1
    check('dashboard status line stays inside its card', ok)
    pg.close()

    # Project stats: per-day section with a graph and a table.
    pg = fresh(b, 1500, 1300); pg.locator('button[title="Project stats"]').click(); pg.wait_for_timeout(1500)
    check('stats has a by-day table', pg.locator('.ps-day').count() > 3, pg.locator('.ps-day').count())
    check('stats has a 30-day graph', pg.locator('rect.grow').count() == 30, pg.locator('rect.grow').count())
    check('graphs have date labels', pg.locator('.st-xl span').count() >= 8 and pg.locator('.st-xl').first.inner_text().strip() != '', pg.locator('.st-xl span').count())
    check('daily graph spans several separate days', pg.locator('rect.grow').evaluate_all('r => r.filter(x => +x.getAttribute("height") > 0).length') >= 15)
    for lab, n in (('Weekly', 12), ('Monthly', 12), ('Yearly', 5)):
        pg.locator('.ps-seg button', has_text=lab).click(); pg.wait_for_timeout(250)
        check('zoom ' + lab + ' gives ' + str(n) + ' buckets', pg.locator('rect.grow').count() == n, pg.locator('rect.grow').count())
        check('zoom ' + lab + ' labels the axis', pg.locator('.st-xl').nth(1).inner_text().strip() != '')
    pg.locator('.ps-seg button', has_text='Line').click(); pg.wait_for_timeout(250)
    check('line mode draws lines on both graphs', pg.locator('polyline.st-l1').count() >= 2 and pg.locator('polyline.st-l2').count() == 1, pg.locator('polyline').count())
    pg.locator('.ps-seg button', has_text='Bars').click(); pg.locator('.ps-seg button', has_text='Daily').click(); pg.wait_for_timeout(250)
    pg.close()

    # Split screen by dragging with the pointer, from a sidebar row and from a pane header.
    pg = fresh(b); open_task(pg)
    src = pg.locator('.trow', has_text='Order export').first.bounding_box(); pane = pg.locator('[data-pane]').first.bounding_box()
    hint = drag(pg, {'x': src['x'] + 40, 'y': src['y'] + 10}, pane['x'] + pane['width'] - 30, pane['y'] + 400)
    check('dragging a task to a pane edge shows a drop hint and splits', hint == 1 and pg.locator('[data-pane]').count() == 2, (hint, pg.locator('[data-pane]').count()))
    h0 = pg.locator('.phead').nth(0).bounding_box(); p1 = pg.locator('[data-pane]').nth(1).bounding_box()
    check('dragging a pane header shows a drop hint', drag(pg, {'x': h0['x'] + 60, 'y': h0['y'] + 8}, p1['x'] + p1['width'] - 20, p1['y'] + 300) == 1)
    pg.close()

    # Chat: a long paste becomes a chip instead of filling the box.
    pg = fresh(b); open_task(pg)
    big = '\n'.join(f'line {i} some text here' for i in range(300))
    pg.evaluate("""(t)=>{const el=document.querySelector('textarea');el.focus();const dt=new DataTransfer();dt.setData('text/plain',t);el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));}""", big)
    pg.wait_for_timeout(300)
    check('long paste is held as a chip', pg.locator('.pastes .pst').count() == 1)
    check('long paste does not fill the message box', pg.locator('textarea').first.input_value() == '')
    check('a collapsed paste shows no text, only its line count and Expand', pg.locator('.pastes .pprev').count() == 0 and pg.locator('.pastes .pbody').count() == 0)
    pg.get_by_text('View', exact=True).first.click(); pg.wait_for_timeout(200)
    check('the pasted chip can be expanded', pg.locator('.pastes .pbody').count() == 1)
    # Documents tab lists what the agent made and what was attached.
    pg.get_by_role('button', name='Documents').click(); pg.wait_for_timeout(1500)
    check('documents tab lists agent and attached files', pg.locator('.doc').count() == 5, pg.locator('.doc').count())
    check('documents mark who made each file', pg.locator('.doc .src.ag').count() == 2)
    pg.close()

    # Agent replies render as real Markdown: checkboxes, tables, links with icons that open through the bridge.
    pg = fresh(b); open_task(pg, 'Order export'); pg.wait_for_timeout(1500)
    check('markdown table renders as a table', pg.locator('.amsg table.md-t tr').count() == 3, pg.locator('.amsg table.md-t tr').count())
    check('markdown task list shows checkboxes', pg.locator('.amsg .md-box').count() == 2 and pg.locator('.amsg .md-box.on').count() == 1)
    check('markdown links are clickable and carry an icon', pg.locator('.amsg a.md-a').count() == 2 and pg.locator('.amsg a.md-a img.md-fav').count() == 2 and 'trolley.co.uk' in (pg.locator('.amsg a.md-a').first.get_attribute('href') or ''))
    check('no raw markdown characters are left', '](http' not in pg.locator('.amsg').nth(1).inner_text() and '|---' not in pg.locator('.amsg').nth(1).inner_text())
    check('each agent message has its own ask-in-thread button beside it', pg.locator('.amsg > .act button').count() == pg.locator('.amsg').count())
    pg.close()

    # Clicking an image thumbnail opens a full-size preview that shows the picture, and closes by click, the X or Esc.
    pg = fresh(b); open_task(pg, 'Order export'); pg.wait_for_timeout(1200)
    pg.locator('.thumbs .th').first.click(); pg.wait_for_timeout(500)
    bx = pg.locator('.zoomv img').bounding_box()
    check('image preview shows the picture large and visible', bx is not None and bx['width'] > 300 and bx['height'] > 200 and pg.evaluate("document.querySelector('.zoomv img').complete && document.querySelector('.zoomv img').naturalWidth > 0"), bx)
    pg.locator('.zoomv .zclose').click(); pg.wait_for_timeout(200); check('the X closes the image preview', pg.locator('.zoomv').count() == 0)
    pg.locator('.thumbs .th').first.click(); pg.wait_for_timeout(300); pg.keyboard.press('Escape'); pg.wait_for_timeout(200); check('Esc closes the image preview', pg.locator('.zoomv').count() == 0)
    pg.locator('.thumbs .th').first.click(); pg.wait_for_timeout(300); pg.mouse.click(5, 5); pg.wait_for_timeout(200); check('clicking outside closes the image preview', pg.locator('.zoomv').count() == 0)
    pg.close()

    # Side threads: branch off an agent message, ask twice, pin an answer, and it goes back to the main chat with the next message.
    pg = fresh(b); open_task(pg, 'Order export'); pg.get_by_text('Allow once').first.click(); pg.wait_for_timeout(2500)
    msg = pg.locator('.amsg').first
    msg.hover(); pg.wait_for_timeout(150)
    check('an agent message offers "Ask in thread" on hover', msg.locator('.act button').is_visible())
    msg.locator('.act button').click(); pg.wait_for_timeout(200)
    check('opening a thread shows its inline box under the message', pg.locator('.inl').count() == 1)
    pg.locator('.inl input').fill('what about dates?'); pg.keyboard.press('Enter'); pg.wait_for_timeout(900)
    pg.locator('.inl input').fill('why an escaper?'); pg.keyboard.press('Enter'); pg.wait_for_timeout(900)
    check('both questions and both answers are in the thread', pg.locator('.inl .rep').count() == 4, pg.locator('.inl .rep').count())
    check('the main chat does not get the thread messages', pg.locator('.umsg', has_text='what about dates?').count() == 0)
    check('"Add to main" is offered once the thread has an answer', pg.get_by_role('button', name='Add to main').is_enabled())
    pg.get_by_role('button', name='Add to main').click(); pg.get_by_role('button', name='Short summary').click(); pg.wait_for_timeout(200)
    check('exporting a thread pins every question and answer', pg.locator('.sctx').count() == 2, pg.locator('.sctx').count())
    pg.get_by_role('button', name='Remove').first.click(); pg.get_by_role('button', name='Remove').first.click(); pg.wait_for_timeout(100)
    pg.locator('.inl .rep .pin').first.evaluate('e=>e.click()'); pg.wait_for_timeout(200)
    check('pinning shows a context card in the main chat', pg.locator('.sctx').count() == 1 and 'next message' in pg.locator('.sctx').inner_text())
    pg.get_by_role('button', name='Collapse').first.click(); pg.wait_for_timeout(200)
    check('a collapsed thread leaves a one-line summary', pg.locator('.sum').count() == 1 and '2 questions' in pg.locator('.sum').inner_text())
    pg.locator('.sum').click(); pg.wait_for_timeout(200)
    check('the summary expands the thread again', pg.locator('.inl').count() == 1)
    pg.locator('textarea').first.fill('Go ahead'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    check('after the next message the pinned card shows as sent', 'sent with your last message' in pg.locator('.sctx').inner_text())
    pg.close()

    # Run: starting a command with no saved browser address fills in the address it is really running on.
    pg = fresh(b); open_task(pg, 'Add login'); pg.get_by_role('button', name='Run').first.click(); pg.wait_for_timeout(300)
    pg.locator('input[placeholder^="Command"]').first.fill('ng serve'); pg.get_by_role('button', name='Save').first.click(); pg.wait_for_timeout(300)
    pg.get_by_role('button', name='Start').first.click(); pg.wait_for_timeout(500)
    addr = pg.locator('input[placeholder^="Browser address"]').first.input_value()
    check('a running command with no saved address shows its live address', addr.startswith('http://localhost:'), addr)
    pg.close()

    # Reviews: push a task for a merge request, follow it, and the task finishes only once it has merged.
    pg = fresh(b)
    pg.locator('nav.rail button[title^="Reviews"]').click(); pg.wait_for_timeout(600)
    check('the Reviews page lists open tasks with their branch', pg.locator('.rvw').count() >= 1 and pg.locator('.rvw .rvw-h .mono').first.inner_text().strip() != '')
    card = pg.locator('.rvw', has_text='Add login')
    check('an unpushed repo is shown as Not pushed', 'Not pushed' in card.inner_text())
    check('Check merge status needs something pushed first', card.get_by_role('button', name='Check merge status').is_disabled())
    card.get_by_role('button', name='Push for review').click(); pg.wait_for_timeout(700)
    check('pushing shows the merge request link', card.get_by_role('button', name='Open merge request').count() >= 1)
    check('the task is now In review', 'In review' in card.inner_text())
    check('a repo with no changes is skipped, not pushed', 'No changes' in card.inner_text())
    card.get_by_role('button', name='Check merge status').click(); pg.wait_for_timeout(700)
    check('once merged the task leaves the open list', pg.locator('.rvw', has_text='Add login').count() == 0)
    pg.close()

    # New task: the branch is named from the title, and each repo can start from another base.
    pg = fresh(b)
    pg.get_by_role('button', name='New task').click(); pg.wait_for_timeout(300)
    pg.get_by_placeholder('TB-101').fill('PROJ-7'); pg.get_by_placeholder('Add checkout page').fill('Add CSV export!'); pg.wait_for_timeout(200)
    pg.locator('.nt-repo').first.get_by_role('button', name='Edit').click(); pg.wait_for_timeout(600)
    check('a repo being edited offers a base branch picker', pg.locator('.nt-base').count() >= 1)
    check('the base picker lists origin branches', 'origin/release/2.4' in pg.locator('.nt-base').first.inner_text())
    pg.locator('.nt-base').first.select_option('release/2.4'); pg.wait_for_timeout(400)
    check('the preview shows the title as the branch name', 'Add-CSV-export' in pg.locator('.nt-plan').inner_text(), pg.locator('.nt-plan').inner_text())
    check('the preview says the branch is fixed', 'fixed once' in pg.locator('.nt-plan').inner_text())
    pg.close()

    # Ghost chat: a throwaway chat with no repos, no context and no side panels; closing it removes it.
    pg = fresh(b)
    check('the sidebar offers a Ghost chat button', pg.get_by_role('button', name='Ghost chat').count() >= 1)
    pg.get_by_role('button', name='👻 Ghost chat').click(); pg.wait_for_timeout(500)
    check('a ghost chat opens as a plain chat with a message box', pg.locator('.ghostview textarea').count() == 1)
    check('a ghost chat has no side panels', pg.locator('.ghostview .side, .ghostview .sidepanel, .ghostview [data-tab]').count() == 0)
    check('a ghost chat is not offered the Ask-in-thread branching', pg.locator('.ghostview .act button').count() == 0)
    check('the open ghost is listed in the sidebar', pg.locator('.grow').count() == 1)
    pg.locator('.grow .x').click(); pg.wait_for_timeout(300)
    check('closing a ghost removes it and leaves the chat view', pg.locator('.grow').count() == 0 and pg.locator('.ghostview').count() == 0)
    pg.close()

    b.close()

check('no script errors on any page', not errors, errors[:2])
print(f'\n{len(failures)} failed' if failures else '\nall passed'); sys.exit(1 if failures else 0)
