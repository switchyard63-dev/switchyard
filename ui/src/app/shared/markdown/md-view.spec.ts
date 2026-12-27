import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, queryByRole } from '@testing-library/dom';
import { settle } from '../../../testing/fake-bridge';
import { MdView } from './md-view';

describe('MdView links', () => {
  let fixture: ComponentFixture<MdView>;
  let page: HTMLElement;

  async function show(text: string): Promise<void> {
    fixture = TestBed.createComponent(MdView);
    fixture.componentRef.setInput('text', text);
    page = fixture.nativeElement;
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
    const icons = getAllByRole(page, 'link').map((a) => a.querySelector('svg'));
    expect(icons.map((i) => i?.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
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
});
