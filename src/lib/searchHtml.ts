/**
 * Google Search Suggestions: Google requires apps that use Grounding with Google Search to show
 * the snippet it returns (renderedContent). It's shown inside a shadow root (as Google suggests),
 * after removing anything that could run code, as a precaution.
 */
const ALLOWED = new Set(['STYLE', 'DIV', 'SPAN', 'A', 'P', 'B', 'I', 'BR', 'SVG', 'G', 'PATH', 'CIRCLE', 'RECT', 'ELLIPSE', 'LINE', 'POLYLINE', 'POLYGON', 'DEFS', 'LINEARGRADIENT', 'RADIALGRADIENT', 'STOP', 'USE', 'TITLE']);

export function sanitizeSuggestions(html: string): string {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html');
  const walk = (el: Element) => {
    for (const child of [...el.children]) {
      if (!ALLOWED.has(child.tagName.toUpperCase())) {
        child.remove();
        continue;
      }
      for (const attr of [...child.attributes]) {
        const name = attr.name.toLowerCase();
        const value = attr.value.trim();
        if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') child.removeAttribute(attr.name);
        else if ((name === 'href' || name === 'xlink:href' || name === 'src') && !/^(https:\/\/|#)/i.test(value)) child.removeAttribute(attr.name);
      }
      if (child.tagName.toUpperCase() === 'A') {
        child.setAttribute('target', '_blank');
        child.setAttribute('rel', 'noopener noreferrer');
      }
      walk(child);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
