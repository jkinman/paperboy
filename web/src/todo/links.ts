export type TodoLinkKind = 'sheet' | 'doc';

export interface NormalisedTodoLink {
  readonly url: string;
  readonly kind: TodoLinkKind;
}

export function normaliseTodoUrl(raw: string): NormalisedTodoLink | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  if (parsed.hostname !== 'docs.google.com') {
    return null;
  }
  const segments = parsed.pathname.split('/').filter((part) => part !== '');
  if (segments[0] === 'spreadsheets') {
    return sheetLink(parsed, segments);
  }
  if (segments[0] === 'document') {
    return docLink(parsed, segments);
  }
  return null;
}

function sheetLink(parsed: URL, segments: readonly string[]): NormalisedTodoLink | null {
  if (segments[1] !== 'd') {
    return null;
  }
  if (segments[2] === 'e' && segments[3] !== undefined) {
    return { kind: 'sheet', url: publishedUrl('spreadsheets', parsed, segments[3], 'csv') };
  }
  if (segments[2] === undefined || segments[2] === '') {
    return null;
  }
  const gid = gidOf(parsed) ?? '0';
  return {
    kind: 'sheet',
    url: `https://docs.google.com/spreadsheets/d/${segments[2]}/export?format=csv&gid=${gid}`,
  };
}

function docLink(parsed: URL, segments: readonly string[]): NormalisedTodoLink | null {
  if (segments[1] !== 'd') {
    return null;
  }
  if (segments[2] === 'e' && segments[3] !== undefined) {
    return { kind: 'doc', url: publishedUrl('document', parsed, segments[3], 'txt') };
  }
  if (segments[2] === undefined || segments[2] === '') {
    return null;
  }
  return {
    kind: 'doc',
    url: `https://docs.google.com/document/d/${segments[2]}/export?format=txt`,
  };
}

function publishedUrl(
  kindPath: 'spreadsheets' | 'document',
  parsed: URL,
  pubId: string,
  output: string,
): string {
  const url = new URL(`https://docs.google.com/${kindPath}/d/e/${pubId}/pub`);
  const gid = gidOf(parsed);
  if (kindPath === 'spreadsheets' && gid !== null) {
    url.searchParams.set('gid', gid);
  }
  url.searchParams.set('output', output);
  return url.toString();
}

function gidOf(parsed: URL): string | null {
  const fromQuery = parsed.searchParams.get('gid');
  if (fromQuery !== null && fromQuery !== '') {
    return fromQuery;
  }
  const match = /(?:^|&)gid=([^&]+)/.exec(parsed.hash.replace(/^#/, ''));
  return match?.[1] ?? null;
}
