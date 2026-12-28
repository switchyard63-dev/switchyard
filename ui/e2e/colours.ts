/**
 * Contrast sums that run inside the page. Playwright sends these functions to the browser as text, so each must stand
 * alone: everything it needs is on `window.colours`, which `installColours` puts there.
 */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}
export interface Colours {
  parse: (css: string) => Rgba;
  over: (top: Rgba, under: Rgba) => Rgba;
  contrast: (one: Rgba, two: Rgba) => number;
  /** What is behind the contents of an element, with every see-through layer mixed in. */
  behind: (el: Element | null) => Rgba;
  /** A short way to find an element again when a check names it. */
  name: (el: Element) => string;
}
declare global {
  interface Window {
    colours: Colours;
  }
}

export function installColours(): void {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No canvas to read colours with');

  const parse = (css: string): Rgba => {
    const numbers = /^rgba?\(([^)]+)\)$/.exec(css)?.[1];
    if (numbers) {
      const [r = NaN, g = NaN, b = NaN, a = 1] = numbers.split(/[ ,/]+/).map(Number);
      return { r, g, b, a };
    }
    // color-mix() is reported as color(srgb ...), which the canvas can turn into plain numbers.
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = css;
    context.fillRect(0, 0, 1, 1);
    const [r = NaN, g = NaN, b = NaN, a = NaN] = context.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a: a / 255 };
  };
  const over = (top: Rgba, under: Rgba): Rgba => ({
    r: top.r * top.a + under.r * (1 - top.a),
    g: top.g * top.a + under.g * (1 - top.a),
    b: top.b * top.a + under.b * (1 - top.a),
    a: 1,
  });
  const luminance = ({ r, g, b }: Rgba): number => {
    const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  };

  window.colours = {
    parse,
    over,
    contrast: (one, two) => {
      const both = [luminance(one), luminance(two)];
      return (Math.max(...both) + 0.05) / (Math.min(...both) + 0.05);
    },
    behind: (el) => {
      const layers: Rgba[] = [];
      for (let e = el; e; e = e.parentElement) {
        const colour = parse(getComputedStyle(e).backgroundColor);
        if (colour.a) layers.push(colour);
        if (colour.a === 1) break;
      }
      return layers.reduceRight((under, top) => over(top, under), { r: 0, g: 0, b: 0, a: 1 });
    },
    name: (el) =>
      [el.parentElement, el]
        .map((e) => (e ? e.tagName.toLowerCase() + [...e.classList].map((c) => `.${c}`).join('') : ''))
        .join(' > ') + ` "${(el.getAttribute('title') ?? el.textContent).trim().slice(0, 40)}"`,
  };
}
