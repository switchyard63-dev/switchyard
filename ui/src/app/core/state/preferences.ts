import { DOCUMENT, Service, inject, signal } from '@angular/core';
import { ChangeView, isChangeView } from '../models/change-view';
import { LayoutNode, isPaneTree } from '../models/layout-node';
import { DEFAULT_THEME, ThemeId, isTheme } from '../models/themes';
import { ToolView, isToolView } from '../models/tool-view';

export type AgentId = 'copilot' | 'claude';

export const DEFAULT_PANEL_WIDTH = 392;

/** Turns saved text back into a value. Undefined means it makes no sense, and the default is used. */
type Read<Value> = (text: string) => Value | undefined;

const oneOf =
  <Value extends string>(known: (value: unknown) => value is Value): Read<Value> =>
  (text) =>
    known(text) ? text : undefined;

const isAgent = (value: unknown): value is AgentId => value === 'copilot' || value === 'claude';

const panelWidth: Read<number> = (text) => {
  const width = Number(text);
  return width >= 300 && width <= 1000 ? width : undefined;
};

const tabs: Read<string[]> = (text) => {
  const value: unknown = JSON.parse(text);
  return Array.isArray(value) ? value.filter((tab) => typeof tab === 'string') : undefined;
};

const paneTree: Read<LayoutNode> = (text) => {
  const value: unknown = JSON.parse(text);
  return isPaneTree(value) ? value : undefined;
};

/** One value kept in the browser's storage. The keys and formats are what people already have saved, so they must not change. */
class Saved<Value> {
  private readonly current;
  readonly value;

  constructor(
    private readonly key: string,
    fallback: Value,
    read: Read<Value>,
    private readonly write: (value: Value) => string = String,
  ) {
    this.current = signal<Value>(this.load(read) ?? fallback);
    this.value = this.current.asReadonly();
  }

  set(value: Value): void {
    this.current.set(value);
    try {
      localStorage.setItem(this.key, this.write(value));
    } catch {
      /* storage can be full or unavailable: the choice still holds until the window closes */
    }
  }

  private load(read: Read<Value>): Value | undefined {
    try {
      const text = localStorage.getItem(this.key);
      return text === null ? undefined : read(text);
    } catch {
      return undefined; // unavailable, or not the JSON it should be
    }
  }
}

/** Every choice remembered in this browser. Nothing else touches localStorage. */
@Service()
export class Preferences {
  private readonly page = inject(DOCUMENT).documentElement;

  private readonly savedTheme = new Saved<ThemeId>('switchyard.theme', DEFAULT_THEME, oneOf(isTheme));
  private readonly savedToolView = new Saved<ToolView>('switchyard.toolView', 'summary', oneOf(isToolView));
  private readonly savedChangesView = new Saved<ChangeView>('switchyard.changesView', 'tree', oneOf(isChangeView));
  private readonly savedAgent = new Saved<AgentId>('switchyard.agent', 'copilot', oneOf(isAgent));
  private readonly savedPanelWidth = new Saved<number>('switchyard.panelW', DEFAULT_PANEL_WIDTH, panelWidth);
  private readonly savedTabs = new Saved<string[]>('switchyard.tabs', [], tabs, JSON.stringify);
  private readonly savedTree = new Saved<LayoutNode | null>('switchyard.tree', null, paneTree, JSON.stringify);

  /** The colour theme. It is set on <html> so the stylesheet can switch. */
  readonly theme = this.savedTheme.value;
  /** How runs of commands are drawn in every chat. */
  readonly toolView = this.savedToolView.value;
  /** How changed files are laid out, on the Changes tab and on the Reviews page. */
  readonly changesView = this.savedChangesView.value;
  /** The agent picked last for a new Task. */
  readonly agent = this.savedAgent.value;
  /** The width of a Task's side panel, in pixels. */
  readonly panelWidth = this.savedPanelWidth.value;
  /** Task IDs shown as tabs, in tab order. */
  readonly openTabs = this.savedTabs.value;
  /** The tiling layout of the task view. Null until a Task is opened. */
  readonly paneTree = this.savedTree.value;

  constructor() {
    this.showTheme();
  }

  setTheme(theme: ThemeId): void {
    this.savedTheme.set(theme);
    this.showTheme();
  }
  setToolView(view: ToolView): void {
    this.savedToolView.set(view);
  }
  setChangesView(view: ChangeView): void {
    this.savedChangesView.set(view);
  }
  setAgent(agent: AgentId): void {
    this.savedAgent.set(agent);
  }
  setPanelWidth(width: number): void {
    this.savedPanelWidth.set(width);
  }
  setOpenTabs(ids: string[]): void {
    this.savedTabs.set(ids);
  }
  setPaneTree(tree: LayoutNode | null): void {
    this.savedTree.set(tree);
  }

  private showTheme(): void {
    this.page.setAttribute('data-theme', this.theme());
  }
}
