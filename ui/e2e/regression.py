"""
Browser regression checks for the Switchyard UI, run against the mock build, the only one with fake data.

    cd ui && npm run build:mock
    pip install playwright && playwright install chromium
    python e2e/regression.py            # serves dist/mock/browser itself
    python e2e/regression.py --chrome /usr/bin/google-chrome

Every check pins something that broke once. Add one whenever a UI bug is fixed.
"""
import argparse, functools, re, http.server, os, socketserver, sys, threading
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(); ap.add_argument('--chrome'); ap.add_argument('--dist', default=os.path.join(os.path.dirname(__file__), '..', 'dist', 'mock', 'browser'))
args = ap.parse_args()

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a, **k): pass
handler = functools.partial(Quiet, directory=os.path.abspath(args.dist))
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.TCPServer(('127.0.0.1', 0), handler); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_address[1]}'

failures, errors, external = [], [], []
def check(name, cond, detail=''):
    print(('ok   ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail and not cond else ''))
    if not cond: failures.append(name)

def note_external(url):
    # Only the server above, and data held in the page itself, are not "outside".
    if not url.startswith((URL + '/', 'data:', 'blob:', 'about:')): external.append(url)

def fresh(b, w=1500, h=900):
    pg = b.new_page(viewport={'width': w, 'height': h}); pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.context.on('request', lambda r: note_external(r.url)); pg.on('websocket', lambda ws: note_external(ws.url))
    pg.goto(URL); pg.wait_for_timeout(3800); return pg

def set_tool_view(pg, name):
    pg.get_by_role('button', name='Settings').first.click(); pg.wait_for_timeout(150)
    pg.locator('.dlg .ps-seg button').filter(has_text=re.compile('^' + name + '$')).first.click(); pg.wait_for_timeout(100)
    pg.get_by_role('button', name='Close', exact=True).last.click(); pg.wait_for_timeout(250)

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
    # A status looks the same on the dashboard and in the Task list. A misspelt colour variable would leave the dot see-through.
    dots = pg.evaluate("[...document.querySelectorAll('.db-card header .ps-dot')].map(e => getComputedStyle(e).backgroundColor)")
    listed = pg.evaluate("[...document.querySelectorAll('.trow .dot.WAITING, .trow .dot.READY')].map(e => getComputedStyle(e).backgroundColor)")
    check('dashboard dots have a colour, shared with the task list', 'rgba(0, 0, 0, 0)' not in dots and len(listed) > 0 and set(listed) <= set(dots), f'{dots} {listed}')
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

    # Agent replies render as real Markdown: checkboxes, tables, links with a bundled icon that open through the bridge.
    pg = fresh(b); open_task(pg, 'Order export'); pg.wait_for_timeout(1500)
    check('markdown table renders as a table', pg.locator('.amsg table.md-t tr').count() == 3, pg.locator('.amsg table.md-t tr').count())
    check('markdown task list shows checkboxes', pg.locator('.amsg .md-box').count() == 2 and pg.locator('.amsg .md-box.on').count() == 1)
    links = pg.locator('.amsg').get_by_role('link')
    check('markdown links are clickable and carry an icon', links.count() == 2 and links.locator('svg').count() == 2 and links.locator('svg').first.bounding_box()['width'] == 14 and 'trolley.co.uk' in (links.first.get_attribute('href') or ''))
    check('the link icon is hidden from screen readers', links.locator('svg[aria-hidden="true"]').count() == 2 and links.locator('img').count() == 0)
    pg.evaluate("() => { const m = window.__mock, was = m.handle.bind(m); window.__opened = []; m.handle = (type, p) => { if (type === 'openLink') window.__opened.push(p.url); return was(type, p); }; }")
    href = links.first.get_attribute('href'); links.first.click(); pg.wait_for_timeout(300)
    check('a link is handed to the system browser and the app stays put', pg.evaluate('window.__opened') == [href] and pg.url.startswith(URL) and len(pg.context.pages) == 1, (pg.evaluate('window.__opened'), pg.url))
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
    pg.locator('.rn-ta').nth(1).fill('ng serve'); pg.get_by_role('button', name='Save').first.click(); pg.wait_for_timeout(300)
    pg.get_by_role('button', name='Start').first.click(); pg.wait_for_timeout(500)
    addr = pg.locator('.rn input[placeholder^="for example http"]').first.input_value()
    check('a running command with no saved address shows its live address', addr.startswith('http://localhost:'), addr)
    pg.close()

    # Markdown tables: short cells and headers never wrap mid-word, even when a wide text column competes for space.
    pg = fresh(b); open_task(pg, 'Add login'); pg.wait_for_timeout(400)
    wrapped = pg.evaluate("""() => [...document.querySelectorAll('.md-t th, .md-t td.nw')].filter(e => e.getBoundingClientRect().height > parseFloat(getComputedStyle(e).lineHeight || '20') * 1.9 + 14).map(e => e.textContent)""")
    check('table headers and short cells do not wrap', not wrapped, wrapped)
    check('table has short cells marked no-wrap', pg.locator('.md-t td.nw').count() >= 1)
    pg.close()

    # Run: an auto-filled command can be started straight away, without pressing Save first, and can still be edited.
    pg = fresh(b); open_task(pg, 'Add login'); pg.get_by_role('button', name='Run').first.click(); pg.wait_for_timeout(600)
    cmd0 = pg.locator('.rn-ta').nth(1)
    check('the command is auto-filled', cmd0.input_value().strip() != '', cmd0.input_value())
    check('Start is enabled for an auto-filled command without saving', pg.get_by_role('button', name='Start').first.is_enabled())
    check('the note says it can be edited then started', 'Edit it if needed' in pg.locator('.rn .mu').last.inner_text() or 'Edit it if needed' in pg.locator('.rp, .rn').first.inner_text())
    cmd0.fill('npm run dev:custom'); pg.wait_for_timeout(100)
    check('an edited auto-filled command keeps Start enabled', pg.get_by_role('button', name='Start').first.is_enabled())
    pg.get_by_role('button', name='Start').first.click(); pg.wait_for_timeout(500)
    check('starting an auto-filled command runs it and saves the edit', pg.locator('.rn .mu', has_text='running').count() >= 1 and pg.locator('.rn-ta').nth(1).input_value() == 'npm run dev:custom')
    pg.close()

    # Tool calls in the chat: four views (classic, summary, timeline, chips) over the same runs, with the choice remembered.
    pg = fresh(b); open_task(pg, 'Add login'); pg.wait_for_timeout(400)
    check('the chat defaults to the Summary view with a run card', pg.locator('.trun').count() >= 1)
    run = pg.locator('.trun').filter(has_text='ran 1 command').first
    head = run.locator('.trh').inner_text()
    check('a run card says what happened in plain English', 'Explored' in head and 'changed' in head and 'ran' in head, head)
    was = run.get_attribute('class') or ''
    run.locator('.trh').click(); pg.wait_for_timeout(150)
    check('clicking the header opens or closes the run', (run.get_attribute('class') or '') != was)
    if 'open' not in (run.get_attribute('class') or ''): run.locator('.trh').click(); pg.wait_for_timeout(150)
    steps = run.locator('.stp').all_inner_texts()
    check('steps use plain verbs and targets', any('Edited' in t and 'csv.ts' in t for t in steps) and any('Created' in t and 'export.ts' in t for t in steps) and any('Searched' in t and 'requireAuth' in t and '-n' not in t for t in steps), steps)
    check('the command view switch is not in the composer any more', pg.locator('.tv-seg').count() == 0)
    pg.get_by_role('button', name='Settings').first.click(); pg.wait_for_timeout(150)
    check('Settings offers the four command views', pg.locator('.dlg .ps-seg button').all_inner_texts() == ['Classic', 'Summary', 'Timeline', 'Chips'])
    check('the current view is marked and explained', 'on' in (pg.locator('.dlg .ps-seg button').nth(1).get_attribute('class') or '') and 'card per run' in pg.locator('.dlg').inner_text())
    pg.get_by_role('button', name='Close', exact=True).last.click(); pg.wait_for_timeout(150)
    hdr = run.locator('.trh'); hb = hdr.bounding_box(); pg.mouse.move(hb['x'] + 40, hb['y'] + 8); pg.mouse.down()
    pressed = hdr.evaluate('e => getComputedStyle(e).transform'); pg.mouse.up(); pg.wait_for_timeout(100)
    check('pressing a Summary header does not shrink it', pressed == 'none', pressed)
    set_tool_view(pg, 'Timeline')
    check('Timeline shows a rail with the same steps and no cards', pg.locator('.ttl').count() >= 1 and pg.locator('.trun').count() == 0 and pg.locator('.ttl .stp').count() >= 5)
    geo = pg.evaluate('''() => { const t = document.querySelector('.ttl'), tr = t.getBoundingClientRect(), cs = getComputedStyle(t); const railX = tr.left + parseFloat(cs.borderLeftWidth) / 2;
      return [...t.querySelectorAll('.stp')].slice(0, 6).map(s => { const b = s.querySelector('.stpb'), dot = getComputedStyle(b, '::before'), r = b.getBoundingClientRect(); const dl = r.left + parseFloat(dot.left), dt = r.top + parseFloat(dot.top), dw = parseFloat(dot.width);
        const tx = b.querySelector('.stg, .sv'), lr = tx.getBoundingClientRect(); return { dx: dl + dw / 2 - railX, dy: dt + dw / 2 - (lr.top + lr.height / 2) }; }); }''')
    check('every Timeline dot sits on the rail', all(abs(g['dx']) <= 1 for g in geo), str(geo))
    check('every Timeline dot lines up with its text line', all(abs(g['dy']) <= 2.5 for g in geo), str(geo))
    set_tool_view(pg, 'Chips')
    check('Chips shows a count per kind', pg.locator('.chip2').count() >= 3 and 'Edited' in pg.locator('.tch .chips').first.inner_text())
    pg.locator('.chip2.k-edit').first.click(); pg.wait_for_timeout(150)
    bgs = pg.locator('.chip2').evaluate_all('els => els.map(e => getComputedStyle(e).backgroundColor)')
    check('chips are tinted per kind, not all the same grey', len(set(bgs)) >= 3, str(bgs))
    check('clicking a chip lists just those steps', pg.locator('.tcl .stp').count() >= 1 and all('Edited' in t or 'Created' in t for t in pg.locator('.tcl .stp .stpb').all_inner_texts()))
    set_tool_view(pg, 'Classic')
    check('Classic keeps one row per command', pg.locator('.trun, .ttl, .tch').count() == 0 and pg.locator('.tool').count() >= 4)
    check('the chosen view is remembered', pg.evaluate("localStorage.getItem('switchyard.toolView')") == 'classic')
    w = pg.locator('.working .spin')
    if w.count() and pg.locator('.tool .ts').count():
        wb, tb = w.first.bounding_box(), pg.locator('.tool .ts').last.bounding_box()
        check('the Working indicator lines up with the dots of the command rows', abs((wb['x'] + wb['width'] / 2) - (tb['x'] + tb['width'] / 2)) <= 3, (wb, tb))
    pg.close()

    # Changes tab: five layouts, files always under their own repo, filter, collapse, remembered.
    pg = fresh(b); open_task(pg, 'Add login'); pg.wait_for_timeout(400)
    seg = lambda name: pg.locator('.chv-tools .ps-seg button').filter(has_text=re.compile('^' + name + '$')).first
    under_repo = "() => { const fr = [...document.querySelectorAll('.fr')]; return fr.length > 0 && fr.every(e => e.closest('.chv-repo')); }"
    repo_of = lambda text: pg.locator('.chv-repo').filter(has=pg.locator('.chv-rh b', has_text=text)).first
    check('the Changes tab opens in the Folders layout with one section per repo', pg.locator('.chv-node').count() >= 1 and pg.locator('.chv-repo').count() == 2)
    for v in ['List', 'Change', 'Type', 'Kind', 'Folders']:
        seg(v).click(); pg.wait_for_timeout(150)
        check(f'{v}: every file is under its own repo', pg.evaluate(under_repo))
        check(f'{v}: the API files appear only under orders-api', 'ExportController' in repo_of('orders-api').inner_text() and 'ExportController' not in repo_of('web-ui').inner_text())
    seg('Change').click(); pg.wait_for_timeout(150)
    labs = repo_of('web-ui').locator('.chv-gh b').all_inner_texts()
    check('Change groups files into Added, Modified and Deleted', labs == ['Added', 'Modified', 'Deleted'], labs)
    check('a deleted file is struck through', repo_of('web-ui').locator('.fr.gone').count() >= 1)
    seg('Type').click(); pg.wait_for_timeout(150)
    check('Type groups by language per repo', 'TypeScript' in repo_of('web-ui').inner_text() and 'C#' in repo_of('orders-api').inner_text() and 'C#' not in repo_of('web-ui').inner_text())
    seg('Kind').click(); pg.wait_for_timeout(150)
    def group_text(repo, lab): return repo_of(repo).locator('.chv-g', has=pg.locator('.chv-gh b', has_text=lab)).first.inner_text()
    check('Kind puts spec and test files under Tests', 'export.component.spec.ts' in group_text('web-ui', 'Tests') and 'CsvWriterTests.cs' in group_text('orders-api', 'Tests'))
    check('Kind puts markdown under Documentation and package.json under Config', 'exporting.md' in group_text('web-ui', 'Documentation') and 'package.json' in group_text('web-ui', 'Config'))
    check('Kind keeps ordinary source under Code', 'ExportController.cs' in group_text('orders-api', 'Code'))
    seg('Folders').click(); pg.wait_for_timeout(150)
    check('Folders joins single-child folders', 'src/Orders.Api/' in repo_of('orders-api').inner_text())
    check('Folders shows only folders with changes', 'node_modules' not in pg.locator('.chv-tree').first.inner_text())
    check('the expand and collapse buttons are labelled', pg.locator('.chv-b[title^="Open"]').inner_text().strip() == 'Expand all' and pg.locator('.chv-b[title^="Close"]').inner_text().strip() == 'Collapse all')
    check('they sit on the summary line, not under the layout switch', pg.locator('.chv-top .chv-act .chv-b').count() == 2)
    pg.locator('.chv-b[title^="Close"]').click(); pg.wait_for_timeout(150)
    check('Collapse all closes the folders', pg.locator('.chv-kids .fr').count() == 0)
    pg.locator('.chv-b[title^="Open"]').click(); pg.wait_for_timeout(150)
    check('Expand all opens them again', pg.locator('.chv-kids .fr').count() >= 5)
    pg.locator('.chv-q').fill('spec'); pg.wait_for_timeout(150)
    rows = pg.locator('.fr .fn').all_inner_texts()
    check('the filter keeps only matching files, still under their repos', rows and all('spec' in r for r in rows) and pg.evaluate(under_repo) and pg.locator('.chv-repo').count() == 1, rows)
    pg.locator('.chv-q').fill('zzzz'); pg.wait_for_timeout(150)
    check('a filter with no match says so', 'No changed files match' in pg.locator('.empty').first.inner_text())
    pg.locator('.chv-q').fill(''); pg.wait_for_timeout(100)
    check('the chosen layout is remembered', pg.evaluate("localStorage.getItem('switchyard.changesView')") == 'tree')
    repo_of('web-ui').locator('.chv-rh').click(); pg.wait_for_timeout(100)
    check('a repo section can be closed', repo_of('web-ui').locator('.fr').count() == 0 and repo_of('orders-api').locator('.fr').count() >= 1)
    pg.close()

    # Run: a "set up once" box and several run-every-time commands, each in its own labelled box.
    pg = fresh(b); open_task(pg, 'Add login'); pg.get_by_role('button', name='Run').first.click(); pg.wait_for_timeout(600)
    labels = pg.locator('.rn-l').first.evaluate("e => [...e.parentElement.querySelectorAll('.rn-l')].map(x => x.textContent)")
    check('the run card has labelled Set up once, Run every time and Browser address boxes', len(labels) >= 3 and 'Set up once' in labels[0] and 'Run every time' in labels[1] and 'Browser address' in labels[2], labels)
    check('both command boxes start at least three lines tall so the hint is readable', pg.locator('.rn-ta').nth(0).evaluate('e => e.rows') >= 3 and pg.locator('.rn-ta').nth(1).evaluate('e => e.rows') >= 3 and pg.locator('.rn-ta').nth(0).bounding_box()['height'] >= 50, str(pg.locator('.rn-ta').nth(0).bounding_box()))
    check('the commands boxes are multi-line', pg.locator('.rn-ta').count() >= 2 and pg.locator('.rn-ta').nth(1).evaluate('e => e.tagName') == 'TEXTAREA')
    pg.locator('.rn-ta').nth(0).fill('pnpm install'); pg.locator('.rn-ta').nth(1).fill('pnpm build\npnpm run dev'); pg.wait_for_timeout(150)
    check('typing in the boxes offers Save', pg.get_by_role('button', name='Save').count() >= 1)
    check('the run box grows to show every command', pg.locator('.rn-ta').nth(1).evaluate('e => e.rows') >= 2)
    pg.get_by_role('button', name='Start').first.click(); pg.wait_for_timeout(600)
    check('starting saves both boxes', pg.locator('.rn-ta').nth(0).input_value() == 'pnpm install' and pg.locator('.rn-ta').nth(1).input_value() == 'pnpm build\npnpm run dev')
    check('after the first start the card offers to run set up again', pg.get_by_role('button', name='Stop').count() >= 1)
    pg.close()

    # Composer: it stays one line tall after a long message is sent (it used to keep the big size until the next keystroke).
    pg = fresh(b); open_task(pg, 'Fix footer')
    ta = pg.locator('.pbox2 textarea').first
    one_line = ta.bounding_box()['height']
    ta.fill('\n'.join(f'line {i}' for i in range(8))); pg.wait_for_timeout(200)
    tall = ta.bounding_box()['height']
    check('a long message makes the box taller', tall > one_line + 60, f'{one_line} -> {tall}')
    ta.press('Enter'); pg.wait_for_timeout(300)
    check('after sending, the box is back to one line straight away', ta.input_value() == '' and ta.bounding_box()['height'] <= one_line + 2, f"{ta.bounding_box()['height']} vs {one_line}")
    ta.fill('a\nb\nc\nd\ne'); pg.wait_for_timeout(150)
    ta.fill(''); pg.wait_for_timeout(200)
    check('and when the text is deleted', ta.bounding_box()['height'] <= one_line + 2)
    pg.close()

    # Slash commands: in queued messages (the agent is busy) and in the middle of a message.
    pg = fresh(b); open_task(pg, 'Add login')
    ta = pg.locator('.pbox2 textarea').first
    menu = pg.locator('.slash button .mono')
    check('the agent is busy in this chat', 'working' in ta.get_attribute('placeholder').lower())
    ta.fill('/'); pg.wait_for_timeout(150)
    check('the command menu opens while the agent is working', {'/compact', '/review', '/init'} <= set(menu.all_inner_texts()))
    ta.fill('/comp'); pg.wait_for_timeout(100)
    check('and filters as you type', menu.all_inner_texts() == ['/compact'])
    ta.press('Tab'); pg.wait_for_timeout(100)
    check('Tab completes it', ta.input_value() == '/compact ' and pg.locator('.slash').count() == 0)
    ta.press('Enter'); pg.wait_for_timeout(200)
    q = pg.locator('.queue .qt')
    check('a command can be queued behind the running turn', q.all_inner_texts() == ['/compact'] and ta.input_value() == '')
    ta.fill('/review'); pg.wait_for_timeout(100); ta.press('Enter'); pg.wait_for_timeout(200)
    check('a fully typed command is queued, not re-completed', q.all_inner_texts() == ['/compact', '/review'])
    ta.fill('please do this /c'); pg.wait_for_timeout(150)
    check('the menu also opens in the middle of a message', menu.all_inner_texts() == ['/compact'])
    ta.press('Tab'); pg.wait_for_timeout(150)
    check('completing there keeps the text before it', ta.input_value() == 'please do this /compact ')
    ta.fill('check /re and then fix the tests'); pg.wait_for_timeout(100)
    ta.evaluate("el => { el.focus(); el.setSelectionRange(9, 9); el.dispatchEvent(new KeyboardEvent('keyup', {bubbles: true})); }"); pg.wait_for_timeout(150)
    check('it follows the cursor, not the end of the message', menu.all_inner_texts() == ['/review'])
    ta.press('Tab'); pg.wait_for_timeout(200)
    check('completing in the middle keeps the text after it', ta.input_value() == 'check /review and then fix the tests', ta.input_value())
    check('and the cursor lands after the command', ta.evaluate("el => el.selectionStart") == len('check /review '))
    ta.fill('hi /mod'); pg.wait_for_timeout(150)
    check("Switchyard's own commands are not offered mid-message", pg.locator('.slash').count() == 0)
    ta.fill('/mod'); pg.wait_for_timeout(150)
    check('but are at the start of a message', menu.all_inner_texts() == ['/model'])
    ta.fill('hello /c'); pg.wait_for_timeout(150); ta.press('Escape'); pg.wait_for_timeout(150)
    check('Escape closes the menu without throwing the message away', pg.locator('.slash').count() == 0 and ta.input_value() == 'hello /c')
    ta.press_sequentially('o'); pg.wait_for_timeout(150)
    check('typing again brings it back', menu.all_inner_texts() == ['/compact'])
    ta.fill('open src/app and /usr/bin'); pg.wait_for_timeout(150)
    check('paths are not mistaken for commands', pg.locator('.slash').count() == 0)
    pg.close()

    # A queued /clear waits for the agent instead of wiping the conversation in the middle of a turn, and is not sent as text.
    pg = fresh(b); open_task(pg, 'Add login')
    ta = pg.locator('.pbox2 textarea').first
    ta.fill('/clear'); pg.wait_for_timeout(100); ta.press('Enter'); pg.wait_for_timeout(250)
    check('/clear while the agent works is queued', pg.locator('.queue .qt').all_inner_texts() == ['/clear'] and pg.locator('.umsg', has_text='/clear').count() == 0)
    pg.locator('.queue .qm').first.get_by_role('button', name='Send now').click(); pg.wait_for_timeout(900)
    check('it runs once the agent is ready, and is not sent to the agent as a message', pg.locator('.queue .qm').count() == 0 and pg.locator('.umsg', has_text='/clear').count() == 0)
    pg.close()

    # The lines under the tool chips line up with the chips and the message text.
    pg = fresh(b); open_task(pg, 'Add login'); set_tool_view(pg, 'Chips'); pg.wait_for_timeout(300)
    # A turning spinner's box moves by up to 2.3px with its angle, so stand the spinners upright before measuring.
    # styles.css sets both spinners 2px in from the text on purpose; take that off, so that everything here should be level.
    xs = pg.evaluate("""(() => {
      document.getAnimations().filter((a) => a.effect.target.matches('.spin')).forEach((a) => a.cancel());
      const L = (q, inset = 0) => { const e = document.querySelector(q); return e ? Math.round((e.getBoundingClientRect().left - inset) * 10) / 10 : null; };
      return { text: L('.amsg sy-md'), chips: L('.tch .chip2'), now: L('.tnow .spin', 2), working: L('.working .spin', 2) };
    })()""")
    got = [v for v in (xs['chips'], xs['now'], xs['working']) if v is not None]
    check('the chips, the current-step line and the Working line start at the same place', xs['working'] is not None and len(got) >= 2 and max(got) - min(got) <= 0.5, str(xs))
    check('and that is where the message text starts', xs['text'] is not None and abs(xs['text'] - xs['working']) <= 0.5, str(xs))
    pg.close()

    # Add repo: a folder with no git, or a git repo with no commits, can be set up right there instead of failing.
    pg = fresh(b)
    asked = lambda: pg.evaluate("window.__mock.prepared")
    def add_dialog():
        pg.get_by_role('button', name='Add repo').first.click(); pg.wait_for_timeout(250)
        return pg.locator('.dlg')
    dlg = add_dialog()
    check('Add repo offers an existing folder or a new project', dlg.locator('.ps-seg button').all_inner_texts() == ['Existing folder', 'New project'])
    dlg.get_by_placeholder('Folder path').fill('C:/src/ready-app'); dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(400)
    check('a normal repo is added straight away, nothing is changed in it', pg.locator('.dlg').count() == 0 and asked()[-1] == {'path': 'C:/src/ready-app', 'includeFiles': False, 'prepare': False})
    dlg = add_dialog()
    dlg.get_by_placeholder('Folder path').fill('C:/src/nogit-app'); dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(300)
    check('a folder with no git asks first instead of failing', dlg.locator('.rd-prep').count() == 1 and 'not a git repository yet' in dlg.locator('.rd-prep').inner_text() and not dlg.locator('.err').count())
    check('nothing was added or changed while it asks', len(asked()) == 1)
    check('the button now says what will happen', dlg.get_by_role('button', name='Create repository and add').count() == 1)
    check('it offers to include the 12 files, ticked, and explains the starter .gitignore', dlg.locator('.rd-chk input').is_checked() and '12 files and folders' in dlg.locator('.rd-chk').inner_text() and 'starter .gitignore' in dlg.locator('.rd-chk').inner_text())
    dlg.get_by_placeholder('Folder path').fill('C:/src/nogit-ignored'); pg.wait_for_timeout(150)
    check('changing the folder clears the question', dlg.locator('.rd-prep').count() == 0 and dlg.get_by_role('button', name='Add', exact=True).count() == 1)
    dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(300)
    check('an existing .gitignore is said to be respected', 'respected' in dlg.locator('.rd-chk').inner_text() and 'starter' not in dlg.locator('.rd-chk').inner_text())
    dlg.locator('.rd-chk input').uncheck(); dlg.get_by_role('button', name='Create repository and add').click(); pg.wait_for_timeout(400)
    check('confirming creates the repository without the files when unticked, and adds the repo', pg.locator('.dlg').count() == 0 and asked()[-1] == {'path': 'C:/src/nogit-ignored', 'includeFiles': False, 'prepare': True})
    dlg = add_dialog()
    dlg.get_by_placeholder('Folder path').fill('C:/src/nogit-app'); dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(300)
    dlg.get_by_role('button', name='Create repository and add').click(); pg.wait_for_timeout(400)
    check('ticked, the files go into the first commit', asked()[-1] == {'path': 'C:/src/nogit-app', 'includeFiles': True, 'prepare': True})
    dlg = add_dialog()
    dlg.get_by_placeholder('Folder path').fill('C:/src/empty-repo'); dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(300)
    check('a repo with no commits is explained, not an error about HEAD', 'has no commits yet' in dlg.locator('.rd-prep').inner_text() and 'HEAD' not in dlg.inner_text() and dlg.get_by_role('button', name='Make first commit and add').count() == 1)
    dlg.get_by_role('button', name='Make first commit and add').click(); pg.wait_for_timeout(400)
    check('and it is added after the first commit', pg.locator('.dlg').count() == 0 and asked()[-1]['path'] == 'C:/src/empty-repo' and asked()[-1]['prepare'] is True)
    dlg = add_dialog()
    dlg.get_by_placeholder('Folder path').fill('C:/src/nogit-bare'); dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(300)
    check('an empty folder has no files to include, so no tick box', dlg.locator('.rd-prep').count() == 1 and dlg.locator('.rd-chk').count() == 0)
    dlg.get_by_placeholder('Folder path').fill('C:/src/missing-folder'); dlg.get_by_role('button', name='Create repository and add').or_(dlg.get_by_role('button', name='Add', exact=True)).first.click(); pg.wait_for_timeout(300)
    check('a folder that does not exist says so', 'does not exist' in dlg.locator('.err').inner_text())
    dlg.get_by_role('button', name='New project').click(); pg.wait_for_timeout(150)
    create = dlg.get_by_role('button', name='Create project')
    check('New project needs a name and a folder first', create.is_disabled())
    dlg.get_by_placeholder('my-new-app').fill('my-app'); dlg.get_by_placeholder(re.compile('Parent folder')).fill('C:\\Projects')
    check('it shows exactly where the project will be made', dlg.locator('.mono').first.inner_text() == 'C:\\Projects\\my-app' and create.is_enabled())
    dlg.get_by_placeholder('my-new-app').fill('bad/name'); create.click(); pg.wait_for_timeout(300)
    check('a bad project name is refused with a reason', 'cannot contain' in dlg.locator('.err').inner_text() and pg.locator('.dlg').count() == 1)
    dlg.get_by_placeholder('my-new-app').fill('my-app'); create.click(); pg.wait_for_timeout(400)
    names = pg.evaluate("window.__mock.s.workspaces[0].repos.map(r => r.name)")
    check('a new project is created and added to the workspace', pg.locator('.dlg').count() == 0 and 'my-app' in names and asked()[-1]['path'] == 'C:\\Projects/my-app')
    check('the repos from all of the above ended up in the workspace', {'ready-app', 'nogit-ignored', 'nogit-app', 'empty-repo'} <= set(names), str(names))
    pg.close()

    # Bug: a repo that was already added (saved with base branch "HEAD" while it had no commits) could not be repaired, only refused as already added.
    pg = fresh(b)
    dlg = add_dialog()
    dlg.get_by_placeholder('Folder path').fill('C:/src/empty-old'); dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(300)
    dlg.get_by_role('button', name='Make first commit and add').click(); pg.wait_for_timeout(400)
    n_before = pg.evaluate("window.__mock.s.workspaces[0].repos.length")
    dlg = add_dialog()
    dlg.get_by_placeholder('Folder path').fill('C:/src/empty-old'); dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(300)
    check('a repo that is already added but has no commits offers to repair it, not an error', 'is already in this workspace, but it has no commits yet' in dlg.locator('.rd-prep').inner_text() and dlg.locator('.err').count() == 0)
    check('the button says it will not add it twice', dlg.get_by_role('button', name='Make first commit', exact=True).count() == 1 and dlg.get_by_role('button', name=re.compile('and add')).count() == 0)
    dlg.get_by_role('button', name='Make first commit', exact=True).click(); pg.wait_for_timeout(400)
    check('repairing closes the dialog and does not add a duplicate', pg.locator('.dlg').count() == 0 and pg.evaluate("window.__mock.s.workspaces[0].repos.length") == n_before)
    dlg = add_dialog()
    dlg.get_by_placeholder('Folder path').fill('C:/src/ready-app'); dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(400)
    dlg = add_dialog()
    dlg.get_by_placeholder('Folder path').fill('C:/src/ready-app'); dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(300)
    check('a healthy repo that is already added is told so, plainly', 'already in this workspace as ready-app' in dlg.locator('.err').inner_text() and dlg.locator('.rd-prep').count() == 0)
    pg.close()

    # New task: a repo that has no commits explains itself and can be fixed there, instead of failing with a git error.
    pg = fresh(b)
    pg.locator('.wsm-b').click(); pg.wait_for_timeout(150); pg.locator('.wsm-i').nth(1).click(); pg.wait_for_timeout(300)
    pg.get_by_role('button', name='New task').click(); pg.wait_for_timeout(300)
    row = pg.locator('.nt-repo', has_text='admin-portal')
    check('a repo that is not picked does not nag', pg.locator('.nt-empty').count() == 0)
    row.get_by_role('button', name='Edit', exact=True).click(); pg.wait_for_timeout(400)
    note = pg.locator('.nt-empty')
    check('picking a repo with no commits shows why it cannot start', note.count() == 1 and 'admin-portal has no commits yet' in note.inner_text())
    check('it offers a first commit with or without the files', note.get_by_role('button', name='Make first commit with its 4 files').count() == 1 and note.get_by_role('button', name='Make an empty first commit').count() == 1)
    pg.get_by_placeholder('TB-101').fill('TB-9')
    check('Create stays off until that is fixed', pg.get_by_role('button', name=re.compile('^Create and start')).is_disabled())
    note.get_by_role('button', name='Make an empty first commit').click(); pg.wait_for_timeout(500)
    check('after the first commit the notice goes and Create is available', pg.locator('.nt-empty').count() == 0 and pg.get_by_role('button', name=re.compile('^Create and start')).is_enabled())
    check('the first commit was asked for on that repo, without files', pg.evaluate("window.__mock.prepared").pop() == {'path': 'r9', 'includeFiles': False, 'prepare': True})
    pg.close()

    # Reviews page: scrolls when it is taller than the window, and lists changed files in the same five layouts as the Changes tab.
    pg = fresh(b, 1200, 520); pg.evaluate("localStorage.removeItem('switchyard.changesView')")
    pg.locator('nav.rail button[title^="Reviews"]').click(); pg.wait_for_timeout(700)
    dims = pg.evaluate("(() => { const e = document.querySelector('sy-reviews .page'); return { sh: e.scrollHeight, ch: e.clientHeight, ov: getComputedStyle(e).overflowY, body: document.body.scrollHeight, win: innerHeight }; })()")
    check('the Reviews page is taller than the window and scrolls inside itself', dims['sh'] > dims['ch'] + 50 and dims['ov'] in ('auto', 'scroll') and dims['body'] <= dims['win'], str(dims))
    pg.evaluate("document.querySelector('sy-reviews .page').scrollTop = 99999"); pg.wait_for_timeout(250)
    push = pg.locator('.rvw').last.get_by_role('button', name=re.compile('Push')).bounding_box()
    check('scrolled to the end, the last task\'s Push button is on screen', push is not None and push['y'] + push['height'] <= dims['win'] and push['y'] >= 0, str(push))
    pg.evaluate("document.querySelector('sy-reviews .page').scrollTop = 0"); pg.wait_for_timeout(150)
    rcard = pg.locator('.rvw', has_text='Add login')
    check('every repo with changes has the five layouts', rcard.locator('.chv-tools .ps-seg').first.inner_text().split() == ['List', 'Change', 'Type', 'Kind', 'Folders'])
    check('the repo header appears once per repo, not twice', rcard.locator('.rvw-rh b', has_text='web-ui').count() == 1 and rcard.locator('.chv-rh').count() == 0)
    rseg = lambda name: rcard.locator('.chv-tools .ps-seg button').filter(has_text=re.compile('^' + name + '$')).first
    rseg('List').click(); pg.wait_for_timeout(200)
    check('List shows full paths, flat', rcard.locator('.fr').count() >= 3 and rcard.locator('.chv-g, .chv-node').count() == 0 and any('/' in t for t in rcard.locator('.fr .nm').all_inner_texts()))
    rseg('Change').click(); pg.wait_for_timeout(200)
    check('Change groups by added, modified, deleted', rcard.locator('.chv-g').count() >= 2 and 'Added' in rcard.inner_text())
    rseg('Type').click(); pg.wait_for_timeout(200)
    check('Type groups by file type', rcard.locator('.chv-g').count() >= 2 and 'TypeScript' in rcard.inner_text())
    rseg('Kind').click(); pg.wait_for_timeout(200)
    check('Kind groups by code, tests, docs', rcard.locator('.chv-g').count() >= 1 and any(k in rcard.inner_text() for k in ('Code', 'Tests', 'Documentation')))
    rseg('Folders').click(); pg.wait_for_timeout(200)
    check('Folders shows the folder tree', rcard.locator('.chv-node').count() >= 1)
    check('Expand all and Collapse all are offered outside List', rcard.get_by_role('button', name='Expand all').count() >= 1 and rcard.get_by_role('button', name='Collapse all').count() >= 1)
    rseg('Change').click(); pg.wait_for_timeout(200)
    rr = rcard.locator('.rvw-r', has_text='web-ui').first
    n_groups = rr.locator('.chv-g').count()
    rr.get_by_role('button', name='Collapse all').first.click(); pg.wait_for_timeout(200)
    check('Collapse all closes every group of that repo on the Reviews page', n_groups >= 2 and rr.locator('.chv-g.shut').count() == n_groups and rr.locator('.fr').count() == 0)
    rr.get_by_role('button', name='Expand all').first.click(); pg.wait_for_timeout(200)
    check('Expand all opens them again', rr.locator('.chv-g.shut').count() == 0 and rr.locator('.fr').count() >= 3)
    rr.locator('.chv-q').first.fill('zzz-nothing'); pg.wait_for_timeout(200)
    check('the filter works on Reviews too', rr.locator('.fr').count() == 0)
    rr.locator('.chv-q').first.fill(''); pg.wait_for_timeout(150)
    # Totals: the whole task across all repos, and the repo's own total.
    tot = re.sub(r'\s+', ' ', rcard.locator('.rvw-tot').first.inner_text())
    check('each task on Reviews shows its total git changes across all repos', re.search(r'\d+ files?', tot) and re.search(r'\+\d+', tot) and re.search(r'-\d+|−\d+', tot) and 'repo' in tot, tot)
    sums = [int(m) for m in re.findall(r'(\d+) files?', re.sub(r'\s+', ' ', ' '.join(rcard.locator('.chv-sum').all_inner_texts())))]
    check('the task total equals the sum of its repos', int(re.search(r'(\d+) files?', tot).group(1)) == sum(sums), f'{tot} vs {sums}')
    check('the Changes summary separates the total from the breakdown', rr.locator('.chv-sum .chv-tot').count() == 1 and rr.locator('.chv-sum .chv-st').count() == 1)
    rseg('Kind').click(); pg.wait_for_timeout(200)
    check('the Commit message box is full width', rcard.locator('.rvw-f2 input.w').bounding_box()['width'] > 300)
    pg.locator('nav.rail button[title^="Board"], nav.rail button').first.click(); pg.wait_for_timeout(100)
    open_task(pg, 'Add login'); pg.wait_for_timeout(500)
    on_btn = pg.locator('.chv-tools .ps-seg button.on').first.inner_text().strip()
    check('the layout picked on Reviews is the one the Changes tab uses', on_btn == 'Kind', on_btn)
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
    check('a new ghost chat is called "New chat" until you ask something', 'New chat' in pg.locator('.grow').first.inner_text() and 'New chat' in pg.locator('.ghosthd b').inner_text())
    pg.locator('.ghostview textarea').fill('How do I rebase a branch onto main without losing my local commits?'); pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
    gname = pg.locator('.grow .gn').first.inner_text()
    check('a ghost chat is named after its first question', gname.startswith('👻 How do I rebase a branch'), gname)
    check('a long first question is shortened with an ellipsis', gname.endswith('…') and len(gname) <= 40, gname)
    check('the ghost header shows the same name', 'How do I rebase' in pg.locator('.ghosthd b').inner_text())
    check('the ghost row still says which agent it is', 'Copilot' in pg.locator('.grow .gl').first.inner_text())
    pg.get_by_role('button', name='Claude', exact=True).click(); pg.get_by_role('button', name='👻 Ghost chat').click(); pg.wait_for_timeout(500)
    check('a second ghost starts with its own name, so two are told apart', pg.locator('.grow').count() == 2 and 'New chat' in pg.locator('.grow').nth(1).inner_text())
    pg.locator('.ghostview textarea').fill('Explain git stash'); pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
    check('each ghost keeps its own name', 'How do I rebase' in pg.locator('.grow .gn').nth(0).inner_text() and 'Explain git stash' in pg.locator('.grow .gn').nth(1).inner_text())
    pg.locator('.grow .x').nth(1).click(); pg.wait_for_timeout(300)
    pg.locator('.grow .x').click(); pg.wait_for_timeout(300)
    check('closing a ghost removes it and leaves the chat view', pg.locator('.grow').count() == 0 and pg.locator('.ghostview').count() == 0)
    pg.close()

    # Progress from files: with no agent plan, tickets or a spec checklist in the worktree fill the tab.
    pg = fresh(b)
    open_task(pg, 'Add login')
    pg.get_by_role('button', name='Progress').first.click(); pg.wait_for_timeout(400)
    check('an agent plan is still used when there is one', "Follows the agent's own plan" in pg.locator('.side, body').first.inner_text() and pg.locator('.pg-step').count() == 5)
    check('an agent plan is not labelled as read from files', 'Read from' not in pg.locator('body').inner_text())
    open_task(pg, 'Fix footer')
    pg.get_by_role('button', name='Progress').first.click(); pg.wait_for_timeout(1200)
    check('with no agent plan the tab shows the ticket files as steps', pg.locator('.pg-step').count() == 3, str(pg.locator('.pg-step').count()))
    check('the tickets keep their own state', pg.locator('.pg-step.dn').count() == 1 and pg.locator('.pg-step.cur').count() == 1)
    check('the tab says where the steps came from', 'Read from' in pg.locator('body').inner_text() and '.scratch/footer' in pg.locator('body').inner_text())
    check('the tab badge counts the ticket progress', '1/3' in pg.get_by_role('button', name='Progress').first.inner_text())
    check('there is no time estimate for ticket files', 'Time estimate appears' not in pg.locator('body').inner_text() and 'left' not in pg.locator('.pg-eta').all_inner_texts().__str__())
    check('a step can be clicked to open its file', pg.locator('.pg-step.lnk').count() == 3 and 'footer/1-links.md' in (pg.locator('.pg-step.lnk').first.get_attribute('title') or ''))
    pg.locator('.pg-step.lnk').first.click(); pg.wait_for_timeout(300)
    check('opening a step raises no error', pg.locator('.toast').count() == 0 or pg.locator('.toast').inner_text().strip() == '')
    pg.close()

    # Repos tab: aligned cards with label/value rows and even padding.
    pg = fresh(b, 900, 900)
    open_task(pg, 'Add login')
    pg.get_by_role('button', name='Repos').first.click(); pg.wait_for_timeout(400)
    check('the Repos tab shows one card per repo plus design folder and task cards', pg.locator('.rc').count() >= 5, str(pg.locator('.rc').count()))
    ks = pg.locator('.rc').first.locator('.kv .k').evaluate_all('els => els.map(e => Math.round(e.getBoundingClientRect().left))')
    vs = pg.locator('.rc').first.locator('.kv .v').evaluate_all('els => els.map(e => Math.round(e.getBoundingClientRect().left))')
    check('labels line up, and so do the values', len(set(ks)) == 1 and len(set(vs)) == 1 and vs[0] > ks[0] + 40, str((ks, vs)))
    pad = pg.locator('.rc').first.evaluate('e => { const r = e.getBoundingClientRect(), c = e.firstElementChild.getBoundingClientRect(); return [c.left - r.left, r.right - c.right] }')
    check('cards have even side padding', all(10 <= x <= 16 for x in pad) and abs(pad[0] - pad[1]) < 3, str(pad))
    lefts = pg.locator('.rc').evaluate_all('els => els.map(e => Math.round(e.getBoundingClientRect().left))')
    widths = pg.locator('.rc').evaluate_all('els => els.map(e => Math.round(e.getBoundingClientRect().width))')
    check('every card is the same width and starts at the same edge', len(set(lefts)) == 1 and len(set(widths)) == 1, str((lefts, widths)))
    check('the repo actions sit in the card header', pg.locator('.rc').first.locator('.rc-h button').count() == 3)
    check('the design folder card has its Attach or Change button in the header', pg.locator('.rc', has_text='Design folder').locator('.rc-h button.out').count() == 1)
    check('Discard task is still offered', pg.get_by_role('button', name='Discard task').count() == 1)
    pg.close()

    # Discarding: one view serves every task, so a discard begun on one task must never carry over to the next. The confirmation says which task it is for.
    pg = fresh(b); open_task(pg, 'Add login')
    pg.evaluate("() => { const h = __mock.handle.bind(__mock); window.__sent = []; __mock.handle = (t, p) => { if (t === 'discardTask') { __sent.push(p.taskId); if (window.__refuse) throw new Error(window.__refuse); } return h(t, p); }; }")
    first, second = pg.evaluate("['Add login', 'Order export'].map((n) => __mock.s.tasks.find((t) => t.title.includes(n)))")
    ask = lambda t: pg.get_by_role('dialog', name=f"Discard {t['ticket']} {t['title']}?", exact=True)
    start = pg.get_by_role('button', name=re.compile('^(Discard task|Click again)'))
    pg.locator('.rt').get_by_role('button', name='Repos').click(); start.click(); pg.wait_for_timeout(300)
    check('discarding asks first and names the task', ask(first).count() == 1 and 'unmerged work will be lost' in ask(first).inner_text())
    check('the discard confirmation starts on Cancel', pg.evaluate("document.activeElement.textContent.trim()") == 'Cancel')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    check('Escape cancels the discard and returns to its button', pg.get_by_role('dialog').count() == 0 and pg.evaluate("document.activeElement.textContent.trim()") == 'Discard task')
    open_task(pg, 'Order export'); start.click(); pg.wait_for_timeout(300)
    check('a discard begun on one task is not armed on the next', pg.evaluate('__sent') == [] and ask(second).count() == 1, str(pg.evaluate('__sent')))
    if ask(second).count():
        pg.evaluate("window.__refuse = 'The worktree is locked'")
        ask(second).get_by_role('button', name='Discard', exact=True).click(); pg.wait_for_timeout(400)
        check('a failed discard shows why and stays on the task', 'The worktree is locked' in pg.locator('.toast').inner_text() and start.count() == 1)
        pg.evaluate("window.__refuse = ''; __sent.length = 0")
        start.click(); ask(second).get_by_role('button', name='Discard', exact=True).dblclick(); pg.wait_for_timeout(400)
        check('confirming sends one discard, for the named task', pg.evaluate('__sent') == [second['id']], str(pg.evaluate('__sent')))
        check('after a discard the board is shown', pg.locator('.cols .col').count() == 4)
    pg.close()

    # Dialogs: with real keys and focus, which jsdom does not have. Each is opened with the keyboard from its button, and focus has to come back to that button.
    pg = fresh(b); open_task(pg, 'Order export')
    pg.locator('.rt').get_by_role('button', name='Repos').click(); pg.wait_for_timeout(300)
    focus = lambda: pg.evaluate("() => { const e = document.activeElement; return (e.labels?.[0]?.textContent || e.getAttribute('aria-label') || e.title || e.textContent).trim(); }")
    held = "() => !!document.activeElement.closest('dialog[open]')"
    question = pg.get_by_role('dialog', name='Discard your changes?', exact=True)
    first_picture = pg.locator('.thumbs .th').first
    for name, opener, first, typed in (
        ('New Workspace', pg.get_by_title('New Workspace', exact=True), 'Name', 'Name'),
        ('New task', pg.get_by_role('button', name='New task', exact=True).first, 'Ticket id or short name', 'Title (becomes the branch name)'),
        ('Add repo', pg.get_by_title('Add a repo to this Workspace', exact=True), 'Folder path', 'Name (optional)'),
        ('Repo instructions', pg.get_by_role('button', name='Repo instructions', exact=True).first, 'web-ui', 'web-ui'),
        ('Settings', pg.get_by_role('button', name='Settings', exact=True).first, None, 'Copilot CLI command'),
        (re.compile('^Discard .* Order export'), pg.get_by_role('button', name='Discard task'), 'Cancel', None),
        ('Image preview', first_picture, 'Close', None),
    ):
        said = name if isinstance(name, str) else 'Discard'
        box = pg.get_by_role('dialog', name=name)
        opener.focus(); mark = pg.evaluate("() => { document.querySelectorAll('[data-opener]').forEach(e => e.removeAttribute('data-opener')); document.activeElement.setAttribute('data-opener', ''); return document.activeElement !== document.body; }")
        returned = lambda: mark and pg.get_by_role('dialog').count() == 0 and pg.evaluate("document.activeElement.hasAttribute('data-opener')")
        pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        check(f'{said}: opens from the keyboard, named by its heading', box.count() == 1)
        check(f'{said}: starts on its first field', pg.evaluate(held) and (first is None or focus() == first), focus())
        start = pg.evaluate_handle('document.activeElement')
        for key in ('Tab', 'Shift+Tab'):
            inside = True; came_round = False
            for _ in range(60):
                pg.keyboard.press(key); inside = inside and pg.evaluate(held)
                if pg.evaluate('(e) => e === document.activeElement', start): came_round = True; break
            check(f'{said}: {key} goes round and never leaves', inside and came_round)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        check(f'{said}: Escape closes it and focus returns to the opener', returned(), focus())
        opener.press('Enter'); pg.wait_for_timeout(300); pg.mouse.click(4, 4); pg.wait_for_timeout(200)
        check(f'{said}: a click outside closes it and focus returns to the opener', returned(), focus())
        if not typed: continue
        opener.press('Enter'); pg.wait_for_timeout(300)
        field = box.get_by_label(typed, exact=True); field.fill('half written')
        # Chrome lets a page refuse only one Escape in a row, so more of them must not get through either.
        for _ in range(2):
            pg.keyboard.press('Escape'); pg.wait_for_timeout(150); asked = question.count() == 1 and focus() == 'Keep editing'
            pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        check(f'{said}: Escape asks before losing typing, and again next time', asked and question.count() == 0 and field.input_value() == 'half written')
        check(f'{said}: keeping it goes back to the field', focus() == typed, focus())
        r = field.bounding_box(); pg.mouse.move(r['x'] + 20, r['y'] + 8); pg.mouse.down(); pg.mouse.move(4, 4, steps=4); pg.mouse.up(); pg.wait_for_timeout(150)
        check(f'{said}: selecting text past its edge does not count as a click outside', question.count() == 0 and box.count() == 1)
        box.get_by_role('heading', name=name).click(); pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        check(f'{said}: Escape works after a click on plain text', question.count() == 1)
        pg.get_by_role('button', name='Keep editing').click(); pg.wait_for_timeout(150)
        pg.mouse.click(4, 4); pg.wait_for_timeout(150)
        check(f'{said}: a click outside asks too', question.count() == 1)
        pg.get_by_role('button', name='Discard changes').click(); pg.wait_for_timeout(200)
        check(f'{said}: discarding closes both and returns to the opener', returned(), focus())
    # A message has to be readable while the dialog that caused it is still open.
    pg.get_by_role('button', name='Settings', exact=True).first.click(); pg.wait_for_timeout(200)
    pg.get_by_role('button', name='Save', exact=True).first.click(); pg.wait_for_timeout(300)
    check('a message shows above an open dialog, in its corner', pg.evaluate("() => { const t = document.querySelector('.toast'), r = t.getBoundingClientRect(); return t.matches(':popover-open') && Math.round(innerWidth - r.right) === 16 && Math.round(innerHeight - r.bottom) === 36; }"))
    pg.close()

    # Themes: Spectrum Neon is the default, Classic is one click away, the choice is remembered and applied before first paint.
    pg = fresh(b)
    check('the app starts in Spectrum Neon', pg.evaluate("document.documentElement.getAttribute('data-theme')") == 'neon')
    neon_bg = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    check('Neon paints the near-black base', neon_bg == 'rgb(7, 7, 10)', neon_bg)
    open_task(pg, 'Add login')
    neon_rows = pg.evaluate("[...document.querySelectorAll('.sec')].map(e => getComputedStyle(e).color)")
    check('Neon colour-codes the task groups (needs you, in progress, done differ)', len(set(neon_rows)) >= 3, str(neon_rows))
    pg.get_by_role('button', name='Settings').first.click(); pg.wait_for_timeout(200)
    cards = pg.locator('.theme-c')
    check('Settings lists both themes with swatches', cards.count() == 2 and cards.nth(0).locator('.theme-sw i').count() >= 4 and 'Spectrum Neon' in cards.nth(1).inner_text() and 'Classic' in cards.nth(0).inner_text())
    check('the current theme is marked', cards.nth(1).get_attribute('aria-checked') == 'true' and cards.nth(0).get_attribute('aria-checked') == 'false' and 'on' in (cards.nth(1).get_attribute('class') or ''))
    cards.nth(0).click(); pg.wait_for_timeout(250)
    check('picking Classic switches the app at once', pg.evaluate("document.documentElement.getAttribute('data-theme')") == 'classic')
    classic_bg = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    check('Classic goes back to the plain base', classic_bg == 'rgb(10, 10, 10)' and classic_bg != neon_bg, classic_bg)
    check('the picker follows the choice', pg.locator('.theme-c').nth(0).get_attribute('aria-checked') == 'true')
    check('the choice is saved', pg.evaluate("localStorage.getItem('switchyard.theme')") == 'classic')
    pg.get_by_role('button', name='Close', exact=True).last.click(); pg.wait_for_timeout(150)
    classic_rows = pg.evaluate("[...document.querySelectorAll('.sec')].map(e => getComputedStyle(e).color)")
    check('Classic keeps the group headings plain', len(set(classic_rows)) == 1, str(classic_rows))
    pg.reload(); pg.wait_for_timeout(3500)
    check('the theme is remembered after a reload', pg.evaluate("document.documentElement.getAttribute('data-theme')") == 'classic' and pg.evaluate("getComputedStyle(document.body).backgroundColor") == 'rgb(10, 10, 10)')
    pg.evaluate("localStorage.setItem('switchyard.theme', 'nonsense')"); pg.reload(); pg.wait_for_timeout(3500)
    check('an unknown saved theme falls back to Neon instead of breaking', pg.evaluate("document.documentElement.getAttribute('data-theme')") == 'neon')
    pg.get_by_role('button', name='Settings').first.click(); pg.wait_for_timeout(200)
    pg.locator('.theme-c').nth(0).click(); pg.get_by_role('button', name='Close', exact=True).last.click(); pg.wait_for_timeout(150)
    pg.get_by_role('button', name='Settings').first.click(); pg.wait_for_timeout(200)
    pg.locator('.theme-c').nth(1).click(); pg.wait_for_timeout(250)
    check('switching back to Neon restores it', pg.evaluate("document.documentElement.getAttribute('data-theme')") == 'neon' and pg.evaluate("getComputedStyle(document.body).backgroundColor") == neon_bg)
    pg.close()

    # Workspace menu: a styled list, not the browser's plain dropdown.
    pg = fresh(b)
    check('the workspace picker is not a plain browser select', pg.locator('.sbh select').count() == 0 and pg.locator('.wsm-b').count() == 1)
    check('the picker shows the current Workspace', 'Shop' in pg.locator('.wsm-b').inner_text())
    pg.locator('.wsm-b').click(); pg.wait_for_timeout(200)
    check('opening it lists every Workspace', pg.locator('.wsm-i').count() == 2)
    check('the current Workspace is marked', 'on' in (pg.locator('.wsm-i').nth(0).get_attribute('class') or '') and pg.locator('.wsm-i').nth(0).get_attribute('aria-selected') == 'true')
    bg = pg.locator('.wsm-l').evaluate('e => getComputedStyle(e).backgroundColor')
    check('the list has the app background and a border, not transparent', bg not in ('rgba(0, 0, 0, 0)', 'transparent') and pg.locator('.wsm-l').evaluate('e => parseFloat(getComputedStyle(e).borderTopWidth)') >= 1, bg)
    pg.locator('.wsm-i').nth(1).click(); pg.wait_for_timeout(300)
    check('picking another Workspace closes the list and switches', pg.locator('.wsm-l').count() == 0 and 'Internal tools' in pg.locator('.wsm-b').inner_text())
    pg.locator('.wsm-b').click(); pg.wait_for_timeout(150); pg.mouse.click(900, 600); pg.wait_for_timeout(200)
    check('clicking elsewhere closes the list', pg.locator('.wsm-l').count() == 0)
    pg.close()

    # Every screen once, so that the check on outside requests below covers all of them whatever the checks above happen to open.
    pg = fresh(b)
    for title in ('Board', 'Project stats', 'Reviews', 'Dashboard'):
        pg.locator(f'nav.rail button[title^="{title}"]').click(); pg.wait_for_timeout(700)
        check('tour: ' + title + ' opens', 'on' in (pg.locator(f'nav.rail button[title^="{title}"]').get_attribute('class') or ''))
    for opener in ('New Workspace', 'New task', 'Add a repo to this Workspace', 'Repo instructions', 'Settings'):
        pg.locator(f'button[title="{opener}"]').or_(pg.get_by_role('button', name=opener, exact=True)).first.click(); pg.wait_for_timeout(500)
        check('tour: ' + opener + ' opens its dialog', pg.locator('.dlg').count() == 1, pg.locator('.dlg').count())
        pg.locator('.dlg').get_by_role('button', name=re.compile('^(Cancel|Close)$')).last.click(); pg.wait_for_timeout(150)
    pg.get_by_role('button', name='Ghost chat').first.click(); pg.wait_for_timeout(700)
    check('tour: a ghost chat opens', pg.locator('textarea').count() == 1, pg.locator('textarea').count())
    open_task(pg, 'Order export')
    for tab in ('Progress', 'Changes', 'Review', 'Repos', 'Documents', 'Run', 'Models', 'Agents', 'Stats'):
        t = pg.locator('.rt button').filter(has_text=re.compile(r'^\s*' + tab + r'\s*\d*(/\d+)?\s*$')).first
        t.click(); pg.wait_for_timeout(700)
        check('tour: the ' + tab + ' tab opens', 'on' in (t.get_attribute('class') or ''))
    pg.close()

    b.close()

check('no script errors on any page', not errors, errors[:2])
check('no screen contacts an outside site', not external, sorted(set(external))[:5])
print(f'\n{len(failures)} failed' if failures else '\nall passed'); sys.exit(1 if failures else 0)
