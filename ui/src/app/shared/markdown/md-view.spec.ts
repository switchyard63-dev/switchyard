import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, queryByRole, within } from '@testing-library/dom';
import { settle } from '../../../testing/fake-bridge';
import { MdView } from './md-view';

describe('MdView', () => {
  let fixture: ComponentFixture<MdView>;
  let page: HTMLElement;

  async function show(text: string): Promise<void> {
    fixture = TestBed.createComponent(MdView);
    fixture.componentRef.setInput('text', text);
    page = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  }

  it('loads nothing from anywhere to show a link', async () => {
    await show('See [the ticket](https://gitlab.internal/x/1) and https://a.dev/y');
    expect(getAllByRole(page, 'link')).toHaveLength(2);
    // A link's own href is only followed when it is clicked; a src or an SVG reference is fetched at once.
    expect(page.querySelectorAll('img, iframe, [src], [srcset], use, image')).toHaveLength(0);
  });

  it('gives each link the same icon, hidden from screen readers', async () => {
    await show('See [the ticket](https://gitlab.internal/x/1) and https://a.dev/y');
    const icons = getAllByRole(page, 'link').map((link) => link.querySelector('svg'));
    expect(icons.map((icon) => icon?.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
    expect(icons[0]?.innerHTML).toBe(icons[1]?.innerHTML);
    expect(getByRole(page, 'link', { name: 'the ticket' })).toBeTruthy();
    expect(queryByRole(page, 'img')).toBeNull();
  });

  it('hands over the address of a clicked link, and does not follow it', async () => {
    await show('[the ticket](https://gitlab.internal/x/1)');
    const opened: string[] = [];
    fixture.componentInstance.linkClicked.subscribe((url) => opened.push(url));
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    getByRole(page, 'link', { name: 'the ticket' }).dispatchEvent(click);
    await settle(fixture);
    expect(click.defaultPrevented).toBe(true);
    expect(opened).toEqual(['https://gitlab.internal/x/1']);
  });

  const outline = () =>
    getAllByRole(page, 'heading').map((heading) => heading.tagName + ' ' + heading.textContent?.trim());

  it('starts headings under the page title, whatever level the agent starts at', async () => {
    await show('### Plan\n\ntext\n\n### Result');
    expect(outline()).toEqual(['H2 Plan', 'H2 Result']);
  });

  it('never skips a heading level', async () => {
    await show('# A\n### B\n###### C\n### D\n## E\n# F');
    expect(outline()).toEqual(['H2 A', 'H3 B', 'H4 C', 'H3 D', 'H3 E', 'H2 F']);
  });

  it('puts a list inside the item it belongs to', async () => {
    await show('- one\n  - deeper\n- two');
    const [outer, inner] = getAllByRole(page, 'list') as [HTMLElement, HTMLElement];
    expect(outer.tagName).toBe('UL');
    expect([...outer.children].map((li) => li.tagName)).toEqual(['LI', 'LI']);
    expect(outer.children[0]!.contains(inner)).toBe(true);
    expect(within(inner).getAllByRole('listitem')).toHaveLength(1);
  });

  it('tells numbered lists from bulleted ones, and keeps the numbers', async () => {
    await show('- a\n3. c\n4. d');
    const lists = getAllByRole(page, 'list');
    expect(lists.map((list) => list.tagName)).toEqual(['UL', 'OL']);
    expect(within(lists[1]!).getAllByRole('listitem')[0]!.textContent).toContain('3.');
  });

  it('says whether a ticked item is done', async () => {
    await show('- [x] Route\n- [ ] Button');
    const names = getAllByRole(page, 'img').map((box) => box.getAttribute('aria-label'));
    expect(names).toEqual(['Done', 'Not done']);
  });

  it('marks up quotes', async () => {
    await show('> Careful');
    expect(getByRole(page, 'blockquote').textContent?.trim()).toBe('Careful');
  });
});
