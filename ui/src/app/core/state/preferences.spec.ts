import { TestBed } from '@angular/core/testing';
import { LayoutNode, leaf } from '../models/layout-node';
import { Preferences } from './preferences';

const split: LayoutNode = { t: 'split', dir: 'h', ratio: 0.5, a: leaf('t1'), b: leaf('t2') };

const read = (p: Preferences) => ({
  theme: p.theme(),
  toolView: p.toolView(),
  changesView: p.changesView(),
  agent: p.agent(),
  panelWidth: p.panelWidth(),
  openTabs: p.openTabs(),
  paneTree: p.paneTree(),
});

const DEFAULTS = {
  theme: 'neon',
  toolView: 'summary',
  changesView: 'tree',
  agent: 'copilot',
  panelWidth: 392,
  openTabs: [],
  paneTree: null,
};

/** What earlier versions wrote. Changing a key or a format here loses people's settings. */
const SAVED = {
  'switchyard.theme': 'classic',
  'switchyard.toolView': 'timeline',
  'switchyard.changesView': 'status',
  'switchyard.agent': 'claude',
  'switchyard.panelW': '512',
  'switchyard.tabs': '["t1","t2"]',
  'switchyard.tree': JSON.stringify(split),
};

const CHOSEN = {
  theme: 'classic',
  toolView: 'timeline',
  changesView: 'status',
  agent: 'claude',
  panelWidth: 512,
  openTabs: ['t1', 't2'],
  paneTree: split,
};

function choose(p: Preferences): void {
  p.setTheme('classic');
  p.setToolView('timeline');
  p.setChangesView('status');
  p.setAgent('claude');
  p.setPanelWidth(512);
  p.setOpenTabs(['t1', 't2']);
  p.setPaneTree(split);
}

describe('Preferences', () => {
  afterEach(() => vi.restoreAllMocks());

  it('start at the defaults', () => expect(read(TestBed.inject(Preferences))).toEqual(DEFAULTS));

  it('come back as earlier versions saved them', () => {
    Object.entries(SAVED).forEach(([key, value]) => localStorage.setItem(key, value));
    expect(read(TestBed.inject(Preferences))).toEqual(CHOSEN);
  });

  it('are saved under the same keys and in the same formats', () => {
    const p = TestBed.inject(Preferences);
    choose(p);
    expect(read(p)).toEqual(CHOSEN);
    expect({ ...localStorage }).toEqual(SAVED);
  });

  it.each(['', '{', 'null', '42', '"x"', '[1,{}]', '{"t":"leaf"}'])('are the defaults when %j is saved', (junk) => {
    Object.keys(SAVED).forEach((key) => localStorage.setItem(key, junk));
    expect(read(TestBed.inject(Preferences))).toEqual(DEFAULTS);
  });

  it.each(['299', '1001', 'wide', 'Infinity'])('ignore a panel width of %s', (width) => {
    localStorage.setItem('switchyard.panelW', width);
    expect(TestBed.inject(Preferences).panelWidth()).toBe(392);
  });

  it('keep the tabs that make sense', () => {
    localStorage.setItem('switchyard.tabs', '["t1",7,null,"t2"]');
    expect(TestBed.inject(Preferences).openTabs()).toEqual(['t1', 't2']);
  });

  it('ignore a layout with more panes than fit', () => {
    const five = ['t2', 't3', 't4', 't5'].reduce<LayoutNode>((a, id) => ({ ...split, a, b: leaf(id) }), leaf('t1'));
    localStorage.setItem('switchyard.tree', JSON.stringify(five));
    expect(TestBed.inject(Preferences).paneTree()).toBeNull();
  });

  it('still work for this window when storage is unavailable', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Denied', 'SecurityError');
    });
    const p = TestBed.inject(Preferences);
    expect(read(p)).toEqual(DEFAULTS);
    choose(p);
    expect(read(p)).toEqual(CHOSEN);
  });

  it('put the theme on the page, at the start and when it changes', () => {
    localStorage.setItem('switchyard.theme', 'classic');
    const p = TestBed.inject(Preferences);
    expect(document.documentElement.getAttribute('data-theme')).toBe('classic');
    p.setTheme('neon');
    expect(document.documentElement.getAttribute('data-theme')).toBe('neon');
  });
});
