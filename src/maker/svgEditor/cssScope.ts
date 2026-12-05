const CSS_NAME_CHAR = /[\w\u0080-\uFFFF-]/;
const CSS_SPACE = /[\t\n\f\r ]/;
const CSS_NEWLINE = /[\n\r\f]/;
const CSS_IDENT = /(?:[\w\u0080-\uFFFF-]|\\(?:[0-9a-f]{1,6}(?:\r\n|[\t\n\f\r ])?|[^\n\f\r]))+/iy;
const CSS_ESCAPE = /\\(?:[0-9a-f]{1,6}(?:\r\n|[\t\n\f\r ])?|\r\n|[\s\S])?/iy;

function readCssName(css: string, start: number): string | undefined {
  CSS_IDENT.lastIndex = start;
  return CSS_IDENT.exec(css)?.[0];
}

export function decodeCssEscapes(raw: string): string {
  return raw.replace(
    /\\([0-9a-f]{1,6})(?:\r\n|[\t\n\f\r ])?|\\(?:\r\n|[\n\f\r]|([^\n\f\r]))/gi,
    (_match, hex: string | undefined, char: string | undefined) => {
      if (hex === undefined) return char ?? '';
      const code = Number.parseInt(hex, 16);
      return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)
        ? '\uFFFD'
        : String.fromCodePoint(code);
    }
  );
}

export function asciiLower(value: string): string {
  return value.replace(/[A-Z]/g, (char) => char.toLowerCase());
}

export function escapeCssIdentifier(id: string): string {
  return [...id]
    .map((char, index) => {
      if (char === '\0') return '\uFFFD';
      const code = char.codePointAt(0)!;
      if (
        code < 0x20 ||
        code === 0x7f ||
        (/^[0-9]$/.test(char) && (index === 0 || (index === 1 && id[0] === '-')))
      ) {
        return '\\' + code.toString(16) + ' ';
      }
      return CSS_NAME_CHAR.test(char[0]) && id !== '-' ? char : '\\' + char;
    })
    .join('');
}

function skipCssEscape(css: string, index: number): number {
  CSS_ESCAPE.lastIndex = index;
  CSS_ESCAPE.exec(css);
  return CSS_ESCAPE.lastIndex;
}

function scanCssString(css: string, start: number): { end: number; closed: boolean } {
  const quote = css[start];
  let i = start + 1;
  while (i < css.length && !CSS_NEWLINE.test(css[i])) {
    if (css[i] === quote) return { end: i + 1, closed: true };
    i = css[i] === '\\' ? skipCssEscape(css, i) : i + 1;
  }
  return { end: i, closed: false };
}

function skipCssToken(css: string, index: number): number {
  const ch = css[index];
  if (ch === '/' && css[index + 1] === '*') {
    const end = css.indexOf('*/', index + 2);
    return end < 0 ? css.length : end + 2;
  }
  if (ch === '\\') return skipCssEscape(css, index);
  if (ch === '"' || ch === "'") return scanCssString(css, index).end;
  return index;
}

function skipCssTrivia(css: string, start = 0): number {
  let i = start;
  while (i < css.length) {
    if (CSS_SPACE.test(css[i])) i += 1;
    else if (css.startsWith('/*', i)) i = skipCssToken(css, i);
    else break;
  }
  return i;
}

function skipCssComponentToken(css: string, start: number): number {
  const nameStart = css[start] === '#' || css[start] === '@' ? start + 1 : start;
  const name = readCssName(css, nameStart);
  if (!name) return skipCssToken(css, start);
  const end = nameStart + name.length;
  if (nameStart === start && css[end] === '(' && decodeCssEscapes(name).toLowerCase() === 'url') {
    const url = readCssUrl(css, end);
    if (url) return url.close + 1;
  }
  return end;
}

const CSS_GROUP_END: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' };

function skipCssGroup(css: string, start: number): number {
  const stack = [CSS_GROUP_END[css[start]]];
  for (let i = start + 1; i < css.length; ) {
    const next = skipCssComponentToken(css, i);
    if (next > i) {
      i = next;
      continue;
    }
    const ch = css[i++];
    if (CSS_GROUP_END[ch]) stack.push(CSS_GROUP_END[ch]);
    else if (ch === stack[stack.length - 1]) {
      stack.pop();
      if (!stack.length) return i;
    }
  }
  return css.length;
}

function* topLevelCssDelimiters(css: string, delimiters: string): Generator<number, void> {
  for (let i = 0; i < css.length; ) {
    const next = skipCssComponentToken(css, i);
    if (next > i) {
      i = next;
      continue;
    }
    const ch = css[i];
    if (delimiters.includes(ch)) yield i;
    i = CSS_GROUP_END[ch] ? skipCssGroup(css, i) : i + 1;
  }
}

function cssPropertyName(prelude: string): string | undefined {
  const start = skipCssTrivia(prelude);
  const name = readCssName(prelude, start);
  if (name && skipCssTrivia(prelude, start + name.length) === prelude.length) {
    return decodeCssEscapes(name).toLowerCase();
  }
}

type CssIdMapper = (id: string) => string | undefined;
/** Maps an ASCII-folded ID to all final IDs that matched before the rewrite. */
export type CssCaseInsensitiveIdMapper = (asciiLowerId: string) => readonly string[] | undefined;
type CssDeclarationMapper = (name: string, value: string) => string;

function rewriteCssDeclaration(
  declaration: string,
  mapUrlId?: CssIdMapper,
  mapValue?: CssDeclarationMapper
): string {
  const colon = topLevelCssDelimiters(declaration, ':').next().value;
  if (colon === undefined) return declaration;
  const name = cssPropertyName(declaration.slice(0, colon));
  if (name === undefined) return declaration;
  const value = declaration.slice(colon + 1);
  const rewritten = mapUrlId ? rewriteCssUrlIds(value, mapUrlId) : value;
  return declaration.slice(0, colon + 1) + (mapValue?.(name, rewritten) ?? rewritten);
}

/** Transform individual inline declarations, preserving other CSS and its separators. */
export function rewriteInlineCssDeclarations(
  css: string,
  mapDeclaration: (declaration: string, name: string | undefined) => string | undefined
): string {
  const output: string[] = [];
  let start = 0;
  for (const end of topLevelCssDelimiters(css, ';')) {
    const declaration = css.slice(start, end);
    const colon = topLevelCssDelimiters(declaration, ':').next().value;
    const updated = mapDeclaration(
      declaration,
      colon === undefined ? undefined : cssPropertyName(declaration.slice(0, colon))
    );
    if (updated !== undefined) output.push(updated, ';');
    start = end + 1;
  }
  const declaration = css.slice(start);
  const colon = topLevelCssDelimiters(declaration, ':').next().value;
  const updated = mapDeclaration(
    declaration,
    colon === undefined ? undefined : cssPropertyName(declaration.slice(0, colon))
  );
  if (updated !== undefined) output.push(updated);
  return output.join('');
}

export function rewriteInlineCssValues(
  css: string,
  mapUrlId: CssIdMapper,
  mapValue: CssDeclarationMapper
): string {
  return rewriteInlineCssDeclarations(css, (declaration) =>
    rewriteCssDeclaration(declaration, mapUrlId, mapValue)
  );
}

function skipCssWhitespace(css: string, start: number): number {
  let i = start;
  while (i < css.length && CSS_SPACE.test(css[i])) i += 1;
  return i;
}

function readUnquotedCssUrl(css: string, start: number): number {
  let i = start;
  while (i < css.length && !/[\t\n\f\r "'()]/.test(css[i])) {
    i = css[i] === '\\' ? skipCssEscape(css, i) : i + 1;
  }
  return i;
}

/** Locate the content of a URL token while preserving the spelling of its surrounding trivia. */
function readCssUrl(
  css: string,
  open: number
): { start: number; end: number; close: number } | undefined {
  const afterTrivia = skipCssTrivia(css, open + 1);
  const quote = css[afterTrivia];
  const quoted = quote === '"' || quote === "'";
  const valueStart = quoted ? afterTrivia : skipCssWhitespace(css, open + 1);
  const token = quoted ? scanCssString(css, valueStart) : undefined;
  if (token?.closed === false) return undefined;
  const valueEnd = token?.end ?? readUnquotedCssUrl(css, valueStart);
  const close = quoted ? skipCssTrivia(css, valueEnd) : skipCssWhitespace(css, valueEnd);
  if (css[close] !== ')') return undefined;
  const quoteLength = quoted ? 1 : 0;
  return { start: valueStart + quoteLength, end: valueEnd - quoteLength, close };
}

/** Rewrite fragment URLs in CSS component values, including attribute and inline style values. */
export function rewriteCssUrlIds(css: string, mapId: CssIdMapper): string {
  const output: string[] = [];
  let start = 0;
  for (let i = 0; i < css.length; ) {
    const ch = css[i];
    const name = readCssName(css, i);
    if (name) {
      const open = i + name.length;
      i = open;
      if (decodeCssEscapes(name).toLowerCase() !== 'url' || css[open] !== '(') continue;
      const url = readCssUrl(css, open);
      if (!url) {
        i = skipCssGroup(css, open);
        continue;
      }
      i = url.close + 1;
      const fragment = decodeCssEscapes(css.slice(url.start, url.end));
      if (!fragment.startsWith('#')) continue;
      const id = fragment.slice(1);
      const next = mapId(id);
      if (next === undefined) continue;
      output.push(css.slice(start, url.start), '#', escapeCssIdentifier(next));
      start = url.end;
    } else {
      const end = skipCssToken(css, i);
      // A hash or at-keyword consumes the following name as part of its own token.
      i =
        end > i
          ? end
          : i + (ch === '#' || ch === '@' ? 1 + (readCssName(css, i + 1)?.length ?? 0) : 1);
    }
  }
  output.push(css.slice(start));
  return output.join('');
}

function escapeCssString(value: string, quote: string): string {
  return [...value]
    .map((char) => {
      if (char === quote || char === '\\') return '\\' + char;
      const code = char.charCodeAt(0);
      return code < 0x20 || code === 0x7f ? escapeCssIdentifier(char) : char;
    })
    .join('');
}

function rewriteCssIdAttribute(
  css: string,
  start: number,
  end: number,
  mapId: CssIdMapper,
  mapCaseInsensitiveId?: CssCaseInsensitiveIdMapper
): string | undefined {
  const first = skipCssTrivia(css, start + 1);
  const nameStart = css[first] === '|' ? first + 1 : first;
  const name = readCssName(css, nameStart);
  if (!name) return undefined;
  const attributeName = decodeCssEscapes(name);
  if (asciiLower(attributeName) !== 'id') return undefined;
  const operator = skipCssTrivia(css, nameStart + name.length);
  if (css[operator] !== '=') return undefined;

  const valueStart = skipCssTrivia(css, operator + 1);
  const quote = css[valueStart];
  const quoted = quote === '"' || quote === "'";
  let valueEnd: number;
  if (quoted) {
    const token = scanCssString(css, valueStart);
    if (!token.closed) return undefined;
    valueEnd = token.end;
  } else {
    const value = readCssName(css, valueStart);
    if (!value || /^(?:-?[0-9]|-$)/.test(value)) return undefined;
    valueEnd = valueStart + value.length;
  }

  let close = skipCssTrivia(css, valueEnd);
  let flag: string | undefined;
  if (css[close] !== ']') {
    const token = readCssName(css, close);
    if (!token) return undefined;
    flag = asciiLower(decodeCssEscapes(token));
    if (flag !== 'i' && flag !== 's') return undefined;
    close = skipCssTrivia(css, close + token.length);
  }
  if (close !== end - 1 || css[close] !== ']') return undefined;

  const contentStart = valueStart + (quoted ? 1 : 0);
  const contentEnd = valueEnd - (quoted ? 1 : 0);
  const id = decodeCssEscapes(css.slice(contentStart, contentEnd));
  if (flag === 'i' && mapCaseInsensitiveId) {
    if (attributeName !== 'id') return undefined;
    const targets = [...new Set(mapCaseInsensitiveId(asciiLower(id)))];
    if (targets.length === 0) {
      const mapped = mapId(id);
      if (mapped === undefined) return undefined;
      targets.push(mapped);
    }
    const prefix = css.slice(start, valueStart);
    const selectors = targets.map((target) => prefix + '"' + escapeCssString(target, '"') + '"]');
    return selectors.length === 1 ? selectors[0] : ':is(' + selectors.join(', ') + ')';
  }
  const mapped = mapId(id);
  if (mapped === undefined) return undefined;
  const replacement = quoted ? escapeCssString(mapped, quote) : escapeCssIdentifier(mapped);
  return css.slice(start, contentStart) + replacement + css.slice(contentEnd, end);
}

/** Rewrite ID selectors and exact ID attribute matches inside selector preludes. */
export function rewriteCssSelector(
  css: string,
  mapId: CssIdMapper,
  mapCaseInsensitiveId?: CssCaseInsensitiveIdMapper
): string {
  const output: string[] = [];
  let start = 0;
  for (let i = 0; i < css.length; ) {
    const next = skipCssToken(css, i);
    if (next > i) {
      i = next;
      continue;
    }
    if (css[i] === '[') {
      const end = skipCssGroup(css, i);
      const rewritten = rewriteCssIdAttribute(css, i, end, mapId, mapCaseInsensitiveId);
      if (rewritten !== undefined) {
        output.push(css.slice(start, i), rewritten);
        start = end;
      }
      i = end;
      continue;
    }
    if (css[i] === '#') {
      const name = readCssName(css, i + 1);
      const mapped = name === undefined ? undefined : mapId(decodeCssEscapes(name));
      if (mapped !== undefined) {
        output.push(css.slice(start, i + 1), escapeCssIdentifier(mapped));
        start = i + 1 + name!.length;
      }
      i += 1 + (name?.length ?? 0);
    } else {
      i += 1;
    }
  }
  output.push(css.slice(start));
  return output.join('');
}

function rewriteCssNameToken(token: string, mapName: CssIdMapper): string {
  const quote = token[0] === '"' || token[0] === "'" ? token[0] : '';
  const name = decodeCssEscapes(quote ? token.slice(1, -1) : token);
  const updated = mapName(name);
  return updated === undefined ? token : quote + escapeCssIdentifier(updated) + quote;
}

export function rewriteCssKeyframeName(prelude: string, mapName: CssIdMapper): string {
  const at = skipCssTrivia(prelude);
  const keyword = readCssName(prelude, at + 1);
  if (!keyword) return prelude;
  const start = skipCssTrivia(prelude, at + 1 + keyword.length);
  const quote = prelude[start];
  const nameEnd =
    quote === '"' || quote === "'"
      ? skipCssToken(prelude, start)
      : start + (readCssName(prelude, start)?.length ?? 0);
  if (start === nameEnd || skipCssTrivia(prelude, nameEnd) !== prelude.length) return prelude;
  return (
    prelude.slice(0, start) +
    rewriteCssNameToken(prelude.slice(start, nameEnd), mapName) +
    prelude.slice(nameEnd)
  );
}

const CSS_NUMBER = /[+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?/y;

export function rewriteCssAnimationValue(value: string, mapName: CssIdMapper): string {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < value.length; ) {
    const ch = value[i];
    CSS_NUMBER.lastIndex = i;
    if (CSS_NUMBER.exec(value)) {
      const end = CSS_NUMBER.lastIndex;
      i = end + (readCssName(value, end)?.length ?? 0);
      continue;
    }
    const name = readCssName(value, i);
    const quoted = ch === '"' || ch === "'";
    let end = i + (name?.length ?? 0);
    if (name && value[end] === '(') {
      i = skipCssGroup(value, end);
      continue;
    }
    if (!name) end = skipCssToken(value, i);
    if (name || (quoted && value[end - 1] === ch && end > i + 1)) {
      const token = value.slice(i, end);
      const replaced = rewriteCssNameToken(token, mapName);
      if (replaced !== token) {
        parts.push(value.slice(start, i), replaced);
        start = end;
      }
    }
    i = end > i ? end : i + 1;
  }
  parts.push(value.slice(start));
  return parts.join('');
}

function rewriteSupportsSelectors(
  prelude: string,
  rewriteSelector: (selector: string) => string
): string {
  const output: string[] = [];
  let start = 0;
  for (let i = 0; i < prelude.length; ) {
    const name = readCssName(prelude, i);
    if (!name) {
      const end = skipCssToken(prelude, i);
      if (end > i) {
        i = end;
      } else if (prelude[i] === '(') {
        const first = skipCssTrivia(prelude, i + 1);
        const property = readCssName(prelude, first);
        const colon = property ? skipCssTrivia(prelude, first + property.length) : first;
        i = property && prelude[colon] === ':' ? skipCssGroup(prelude, i) : i + 1;
      } else {
        i += 1;
      }
      continue;
    }
    const open = i + name.length;
    i = open;
    if (prelude[open] !== '(') continue;
    const end = skipCssGroup(prelude, open);
    if (decodeCssEscapes(name).toLowerCase() === 'selector' && prelude[end - 1] === ')') {
      output.push(
        prelude.slice(start, open + 1),
        rewriteSelector(prelude.slice(open + 1, end - 1))
      );
      start = end - 1;
    }
    i = end;
  }
  output.push(prelude.slice(start));
  return output.join('');
}

interface CssRuleTransforms {
  atRule?: (name: string, prelude: string) => string;
  declaration?: CssDeclarationMapper;
  mapCaseInsensitiveId?: CssCaseInsensitiveIdMapper;
}

type CssBlock = 'rules' | 'mixed' | 'declarations' | 'keyframes';
const CASCADING_RULES = new Set([
  'media',
  'supports',
  'layer',
  'container',
  'scope',
  'document',
  'starting-style',
]);
const DECLARATION_RULES = new Set([
  'font-face',
  'property',
  'page',
  'counter-style',
  'font-palette-values',
]);

/**
 * Shared structural CSS rewriter for preview scoping and layer ID renaming.
 * Qualified rules in a mixed block can follow declarations, as in CSS Nesting.
 */
export function rewriteCssSelectorIds(
  css: string,
  mapSelectorId: CssIdMapper,
  mapUrlId?: CssIdMapper,
  transforms: CssRuleTransforms = {}
): string {
  const blocks: CssBlock[] = ['rules'];
  const output: string[] = [];
  const rewriteSelector = (selector: string) =>
    rewriteCssSelector(selector, mapSelectorId, transforms.mapCaseInsensitiveId);
  let start = 0;
  const declaration = (end: number, mode: CssBlock) => {
    const chunk = css.slice(start, end);
    return mode === 'mixed' || mode === 'declarations'
      ? rewriteCssDeclaration(chunk, mapUrlId, transforms.declaration)
      : chunk;
  };

  for (let i = 0; i < css.length; ) {
    const tokenEnd = skipCssComponentToken(css, i);
    if (tokenEnd > i) {
      i = tokenEnd;
      continue;
    }
    const ch = css[i];
    const mode = blocks[blocks.length - 1];
    if (ch === '(' || ch === '[') {
      i = skipCssGroup(css, i);
      continue;
    }
    if (ch === '{') {
      const prelude = css.slice(start, i);
      const first = skipCssTrivia(prelude);
      const colon =
        mode === 'mixed' || mode === 'declarations'
          ? topLevelCssDelimiters(prelude, ':').next().value
          : undefined;
      if (colon !== undefined && cssPropertyName(prelude.slice(0, colon))?.startsWith('--')) {
        i = skipCssGroup(css, i);
        continue;
      }
      if (prelude[first] === '@') {
        const name = decodeCssEscapes(readCssName(prelude, first + 1) ?? '').toLowerCase();
        let rewritten = prelude;
        if (name === 'scope') rewritten = rewriteSelector(prelude);
        if (name === 'supports') rewritten = rewriteSupportsSelectors(prelude, rewriteSelector);
        output.push(transforms.atRule?.(name, rewritten) ?? rewritten);
        if (name === 'keyframes' || name === '-webkit-keyframes') blocks.push('keyframes');
        else if (CASCADING_RULES.has(name)) blocks.push(mode === 'mixed' ? 'mixed' : 'rules');
        else if (DECLARATION_RULES.has(name)) blocks.push('declarations');
        else blocks.push(mode === 'declarations' ? 'declarations' : 'rules');
      } else if (mode === 'rules' || mode === 'mixed') {
        output.push(rewriteSelector(prelude));
        blocks.push('mixed');
      } else {
        output.push(prelude);
        blocks.push('declarations');
      }
      output.push(ch);
      start = i + 1;
    } else if (ch === ';' || ch === '}') {
      output.push(declaration(i, mode), ch);
      if (ch === '}' && blocks.length > 1) blocks.pop();
      start = i + 1;
    }
    i += 1;
  }
  output.push(declaration(css.length, blocks[blocks.length - 1]));
  return output.join('');
}
