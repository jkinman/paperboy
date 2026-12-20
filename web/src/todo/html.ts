const STRUCK = '~~';

const VOID_TAGS = new Set(['br', 'img', 'col', 'meta', 'link', 'input', 'hr', 'wbr', 'base', 'source']);

const SKIPPED_TAGS = new Set(['head', 'style', 'script', 'title', 'th', 'noscript']);

const LINE_TAGS = new Set(['p', 'li', 'tr', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'br', 'hr']);

const CELL_TAGS = new Set(['td']);

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

interface OpenTag {
  readonly name: string;
  readonly struck: boolean;
  readonly skipped: boolean;
}

export function documentHtmlToText(html: string): string {
  const struckClasses = lineThroughClasses(html);
  const stack: OpenTag[] = [];
  const lines: string[] = [];
  let line = '';
  let cellStarted = false;

  const breakLine = () => {
    if (stack.some((open) => CELL_TAGS.has(open.name))) {
      line += ' ';
      return;
    }
    const finished = tidy(line);
    if (finished !== '') {
      lines.push(finished);
    }
    line = '';
    cellStarted = false;
  };

  const token = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!doctype[^>]*>|<\/?([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</gi;
  for (const match of html.matchAll(token)) {
    const [whole, rawName, attributes, text] = match;
    const top = stack.at(-1);
    if (text !== undefined || whole === '<') {
      if (top?.skipped) {
        continue;
      }
      const decoded = decodeEntities(text ?? whole).replace(/\s+/g, ' ');
      if (decoded.trim() === '') {
        line += decoded === '' ? '' : ' ';
        continue;
      }
      line += top?.struck ? `${STRUCK}${decoded.trim()}${STRUCK}${/\s$/.test(decoded) ? ' ' : ''}` : decoded;
      continue;
    }
    if (rawName === undefined) {
      continue;
    }
    const name = rawName.toLowerCase();
    const closing = whole.startsWith('</');
    if (closing) {
      const index = findLastIndex(stack, (open) => open.name === name);
      if (index === -1) {
        continue;
      }
      const skipped = stack[index]!.skipped;
      stack.length = index;
      if (!skipped && LINE_TAGS.has(name)) {
        breakLine();
      }
      continue;
    }
    const skipped = (top?.skipped ?? false) || SKIPPED_TAGS.has(name);
    if (!skipped && CELL_TAGS.has(name)) {
      if (cellStarted) {
        line += ' | ';
      }
      cellStarted = true;
    }
    if (!skipped && name === 'br') {
      breakLine();
    }
    if (VOID_TAGS.has(name) || whole.endsWith('/>')) {
      continue;
    }
    stack.push({
      name,
      skipped,
      struck: (top?.struck ?? false) || isStruck(attributes ?? '', struckClasses),
    });
  }
  breakLine();
  return lines.join('\n');
}

function lineThroughClasses(html: string): ReadonlySet<string> {
  const classes = new Set<string>();
  for (const style of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const rule of style[1]!.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      if (!/line-through/i.test(rule[2]!)) {
        continue;
      }
      for (const selector of rule[1]!.split(',')) {
        const last = /\.([\w-]+)\s*$/.exec(selector.trim());
        if (last !== null) {
          classes.add(last[1]!);
        }
      }
    }
  }
  return classes;
}

function isStruck(attributes: string, struckClasses: ReadonlySet<string>): boolean {
  const style = attributeValue(attributes, 'style');
  if (style !== null && /text-decoration[^;]*line-through/i.test(style)) {
    return true;
  }
  const classNames = attributeValue(attributes, 'class');
  if (classNames === null) {
    return false;
  }
  return classNames.split(/\s+/).some((name) => struckClasses.has(name));
}

function attributeValue(attributes: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(
    attributes,
  );
  if (match === null) {
    return null;
  }
  return decodeEntities(match[1] ?? match[2] ?? match[3] ?? '');
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      return safeCodePoint(Number.parseInt(entity.slice(2), 16), whole);
    }
    if (entity.startsWith('#')) {
      return safeCodePoint(Number.parseInt(entity.slice(1), 10), whole);
    }
    return ENTITIES[entity.toLowerCase()] ?? whole;
  });
}

function safeCodePoint(code: number, fallback: string): string {
  return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : fallback;
}

function tidy(line: string): string {
  return line
    .replaceAll(`${STRUCK}${STRUCK}`, '')
    .replaceAll(`${STRUCK} ${STRUCK}`, ' ')
    .replace(/\s+/g, ' ')
    .replace(/(?:\s*\|\s*){2,}/g, ' | ')
    .replace(/^(?:\s*\|\s*)+|(?:\s*\|\s*)+$/g, '')
    .trim();
}

function findLastIndex<T>(items: readonly T[], test: (item: T) => boolean): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (test(items[index]!)) {
      return index;
    }
  }
  return -1;
}
