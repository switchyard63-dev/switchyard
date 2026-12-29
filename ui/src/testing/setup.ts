// Newer Node versions have a localStorage of their own, which is missing without --localstorage-file and hides the one jsdom provides.
// Then the tests get a plain in-memory one, which is all the app asks of it.
/** The items are its own properties, as a real Storage shows them when it is spread into an object. */
class MemoryStorage implements Storage {
  [name: string]: unknown;
  get length(): number {
    return Object.keys(this).length;
  }
  clear(): void {
    for (const key of Object.keys(this)) delete this[key];
  }
  getItem(key: string): string | null {
    return Object.hasOwn(this, key) ? (this[key] as string) : null;
  }
  key(index: number): string | null {
    return Object.keys(this)[index] ?? null;
  }
  removeItem(key: string): void {
    delete this[key];
  }
  setItem(key: string, value: string): void {
    this[key] = String(value);
  }
}
const usable = (): boolean => {
  try {
    return typeof localStorage?.clear === 'function';
  } catch {
    return false;
  }
};
if (!usable()) {
  const storage = new MemoryStorage();
  for (const target of [globalThis, globalThis.window]) {
    if (target) Object.defineProperty(target, 'localStorage', { value: storage, configurable: true, writable: true });
  }
}

// Spec files can share one page, and the app remembers choices in localStorage, so nothing saved by one test may reach the next.
beforeEach(() => localStorage.clear());

// jsdom does no layout.
if (!('checkVisibility' in HTMLElement.prototype))
  Object.assign(HTMLElement.prototype, { checkVisibility: () => true });

// jsdom has the dialog element but not its methods. This is the part of the browser's behaviour the app relies on; the browser suite checks the real thing.
const openers = new WeakMap<HTMLDialogElement, Element | null>();
if (!('showModal' in HTMLDialogElement.prototype))
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      openers.set(this, document.activeElement);
      this.open = true;
      const first =
        this.querySelector<HTMLElement>('[autofocus]') ?? this.querySelector<HTMLElement>('button, input, textarea');
      first?.focus();
    },
    close(this: HTMLDialogElement) {
      if (!this.open) return;
      this.open = false;
      const opener = openers.get(this);
      if (opener instanceof HTMLElement) opener.focus();
      setTimeout(() => this.dispatchEvent(new Event('close')));
    },
  });

// jsdom lays nothing out, so there is nothing to scroll.
if (!('scrollIntoView' in Element.prototype)) Object.assign(Element.prototype, { scrollIntoView: () => {} });

// jsdom hides popovers but has no way to show them. What being on top means is checked in a real browser.
if (!('showPopover' in HTMLElement.prototype))
  Object.assign(HTMLElement.prototype, {
    showPopover(this: HTMLElement) {
      this.style.display = 'block';
    },
    hidePopover(this: HTMLElement) {
      this.style.display = 'none';
    },
  });
