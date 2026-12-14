import { SvgStoreError } from './model.js';

export const SVG_NS = 'http://www.w3.org/2000/svg';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/';
export const XLINK_NS = 'http://www.w3.org/1999/xlink';
const XML_SPACE = /[\t\n\r ]/;
const XML_NONSPACE = /[^\t\n\r ]/;
export const INVALID_XML_CHAR = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;
const XML_NAME_START =
  ':A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}';
const XML_NAME = new RegExp(
  '[' +
    XML_NAME_START +
    '](?:[' +
    XML_NAME_START +
    '.0-9\\u00B7\\u203F-\\u2040-]|[\\u0300-\\u036F])*',
  'uy'
);
const XML_ENTITY = /&(?:(amp|lt|gt|quot|apos)|#([0-9]+)|#x([0-9a-fA-F]+));/y;
const XML_DECLARATION =
  /^[\t\n\r ]+version[\t\n\r ]*=[\t\n\r ]*(?:"1\.[0-9]+"|'1\.[0-9]+')(?:[\t\n\r ]+encoding[\t\n\r ]*=[\t\n\r ]*(?:"[A-Za-z][A-Za-z0-9._-]*"|'[A-Za-z][A-Za-z0-9._-]*'))?(?:[\t\n\r ]+standalone[\t\n\r ]*=[\t\n\r ]*(?:"(?:yes|no)"|'(?:yes|no)'))?[\t\n\r ]*$/;
const XML_EXTERNAL_ID =
  /(?:SYSTEM[\t\n\r ]+(?:"[^"]*"|'[^']*')|PUBLIC[\t\n\r ]+(?:"[ \r\n\w'()+,./:=?;!*#@$_%-]*"|'[ \r\n\w()+,./:=?;!*#@$_%-]*')[\t\n\r ]+(?:"[^"]*"|'[^']*'))/y;
const XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

export interface XmlSpan {
  start: number;
  end: number;
}

export interface XmlAttribute extends XmlSpan {
  value: string;
  localName: string;
  namespace: string;
}

export interface XmlElement extends XmlSpan {
  name: string;
  localName: string;
  namespace: string;
  attrs: ReadonlyMap<string, XmlAttribute>;
  openEnd: number;
  closeStart: number;
  selfClosing: boolean;
  parent?: XmlElement;
  text?: string[];
  filterPrimitives?: number;
  hasCdata?: boolean;
}

export interface SvgXml {
  root: XmlElement;
  elements: XmlElement[];
  omitted: XmlSpan[];
  layerParentNamespaces?: ReadonlyMap<string, string>;
}

export function invalidSvg(message: string): never {
  throw new SvgStoreError(message, 400, 'INVALID_SVG');
}

function readXmlName(source: string, start: number): string | undefined {
  XML_NAME.lastIndex = start;
  return XML_NAME.exec(source)?.[0];
}

function splitXmlName(name: string): [prefix: string, local: string] {
  const colon = name.indexOf(':');
  if (colon < 0) return ['', name];
  const local = name.slice(colon + 1);
  if (colon === 0 || local.includes(':') || readXmlName(local, 0) !== local) {
    invalidSvg('SVG 文档包含非法的命名空间限定名。');
  }
  return [name.slice(0, colon), local];
}

function skipXmlSpace(source: string, start: number): number {
  while (start < source.length && XML_SPACE.test(source[start])) start += 1;
  return start;
}

function decodeXmlText(text: string, attribute = false): string {
  // XML normalizes physical line ends before resolving character references.
  const normalized = attribute ? text.replace(/\r\n|[\t\n\r]/g, ' ') : text.replace(/\r\n?/g, '\n');
  if (!normalized.includes('&')) return normalized;
  const parts: string[] = [];
  let start = 0;
  for (let amp = normalized.indexOf('&'); amp !== -1; amp = normalized.indexOf('&', start)) {
    XML_ENTITY.lastIndex = amp;
    const match = XML_ENTITY.exec(normalized);
    if (!match) invalidSvg('SVG 文档包含未定义或非法的 XML 实体引用。');
    const [, named, decimal, hex] = match;
    let char: string;
    if (named) char = XML_ENTITIES[named];
    else {
      const code = decimal ? Number.parseInt(decimal, 10) : Number.parseInt(hex, 16);
      if (code > 0x10ffff) invalidSvg('SVG 文档包含非法的数字字符引用。');
      char = String.fromCodePoint(code);
      if (INVALID_XML_CHAR.test(char)) invalidSvg('SVG 文档包含非法的数字字符引用。');
    }
    parts.push(normalized.slice(start, amp), char);
    start = amp + match[0].length;
  }
  parts.push(normalized.slice(start));
  return parts.join('');
}

function readXmlComment(source: string, start: number): number {
  const firstDoubleDash = source.indexOf('--', start + 4);
  if (firstDoubleDash < 0 || source[firstDoubleDash + 2] !== '>') {
    invalidSvg('SVG 包含未闭合或非法的 XML 注释。');
  }
  return firstDoubleDash + 3;
}

function readXmlDoctype(source: string, start: number): { name: string; end: number } {
  let pos = skipXmlSpace(source, start + 9);
  const name = readXmlName(source, pos);
  if (pos === start + 9 || !name) invalidSvg('SVG DOCTYPE 声明格式无效。');
  splitXmlName(name);
  pos += name.length;
  const beforeSpace = pos;
  pos = skipXmlSpace(source, pos);
  XML_EXTERNAL_ID.lastIndex = pos;
  if (pos > beforeSpace && XML_EXTERNAL_ID.exec(source))
    pos = skipXmlSpace(source, XML_EXTERNAL_ID.lastIndex);
  if (source[pos] === '[') {
    pos = skipXmlSpace(source, pos + 1);
    while (source.startsWith('<!--', pos)) pos = skipXmlSpace(source, readXmlComment(source, pos));
    if (source[pos] !== ']') {
      // Custom declarations can change how another XML reader interprets the same source.
      throw new SvgStoreError('不支持包含 XML 实体或其他内部声明的 SVG 文件。', 400, 'UNSAFE_SVG');
    }
    pos = skipXmlSpace(source, pos + 1);
  }
  if (source[pos] !== '>') invalidSvg('SVG 包含未闭合或非法的 DOCTYPE 声明。');
  return { name, end: pos + 1 };
}

function readXmlAttributes(
  source: string,
  start: number
): {
  attrs: Map<string, XmlAttribute>;
  end: number;
  selfClosing: boolean;
} {
  const attrs = new Map<string, XmlAttribute>();
  for (let pos = start; pos < source.length; ) {
    const attributeStart = pos;
    pos = skipXmlSpace(source, pos);
    if (source.startsWith('/>', pos)) return { attrs, end: pos + 2, selfClosing: true };
    if (source[pos] === '>') return { attrs, end: pos + 1, selfClosing: false };
    const name = readXmlName(source, pos);
    if (!name || attributeStart === pos) break;
    if (attrs.has(name)) invalidSvg('SVG 元素包含重复属性 "' + name + '"。');
    const [, localName] = splitXmlName(name);
    pos = skipXmlSpace(source, pos + name.length);
    if (source[pos] !== '=') break;
    pos = skipXmlSpace(source, pos + 1);
    const quote = source[pos];
    if (quote !== '"' && quote !== "'") break;
    const end = source.indexOf(quote, pos + 1);
    if (end < 0) break;
    const raw = source.slice(pos + 1, end);
    if (raw.includes('<')) break;
    pos = end + 1;
    attrs.set(name, {
      value: decodeXmlText(raw, true),
      localName,
      namespace: '',
      start: attributeStart,
      end: pos,
    });
  }
  return invalidSvg('SVG 元素包含格式无效的属性或未闭合的标签。');
}

function namespaceFor(bindings: ReadonlyMap<string, string>, prefix: string): string {
  const namespace = bindings.get(prefix);
  if (prefix && namespace === undefined) invalidSvg('SVG XML 前缀 "' + prefix + '" 未声明。');
  return namespace ?? '';
}

function applyXmlNamespaces(
  attrs: Map<string, XmlAttribute>,
  bindings: Map<string, string>
): Map<string, string | undefined> {
  const previous = new Map<string, string | undefined>();
  for (const [name, attr] of attrs) {
    if (name !== 'xmlns' && !name.startsWith('xmlns:')) continue;
    const prefix = name === 'xmlns' ? '' : attr.localName;
    const ns = attr.value;
    if (
      prefix === 'xmlns' ||
      ns === XMLNS_NS ||
      (prefix === 'xml') !== (ns === XML_NS) ||
      (prefix !== '' && ns === '') ||
      XML_SPACE.test(ns)
    ) {
      invalidSvg('SVG 命名空间声明 "' + name + '" 无效。');
    }
    previous.set(prefix, bindings.get(prefix));
    bindings.set(prefix, ns);
    attr.namespace = XMLNS_NS;
  }
  const expandedNames = new Set<string>();
  for (const [name, attr] of attrs) {
    if (attr.namespace === XMLNS_NS) continue;
    const [prefix] = splitXmlName(name);
    attr.namespace = prefix ? namespaceFor(bindings, prefix) : '';
    const expanded = attr.namespace + '\0' + attr.localName;
    if (expandedNames.has(expanded)) invalidSvg('SVG 元素包含重复命名空间属性 "' + name + '"。');
    expandedNames.add(expanded);
  }
  return previous;
}

function restoreXmlNamespaces(
  bindings: Map<string, string>,
  previous: Map<string, string | undefined>
): void {
  for (const [prefix, namespace] of previous) {
    if (namespace === undefined) bindings.delete(prefix);
    else bindings.set(prefix, namespace);
  }
}

/** XML validation, source spans and namespace resolution share a single lexical traversal. */
export function parseSvgXml(source: string, targetLayerStart?: number): SvgXml {
  if (INVALID_XML_CHAR.test(source)) invalidSvg('SVG 文档包含非法的 XML 字符。');
  const stack: Array<{
    element: XmlElement;
    namespaces: Map<string, string | undefined>;
    text?: XmlElement;
  }> = [];
  const bindings = new Map<string, string>([['xml', XML_NS]]);
  const elements: XmlElement[] = [];
  const omitted: XmlSpan[] = [];
  let root: XmlElement | undefined;
  let layerParentNamespaces: ReadonlyMap<string, string> | undefined;
  let doctype: string | undefined;
  const start = source.charCodeAt(0) === 0xfeff ? 1 : 0;

  for (let pos = start; pos < source.length; ) {
    const frame = stack[stack.length - 1];
    const element = frame?.element;
    const textTarget = frame?.text;
    if (source[pos] !== '<') {
      const nextTag = source.indexOf('<', pos);
      const end = nextTag < 0 ? source.length : nextTag;
      const plain = source.slice(pos, end);
      if (!element && XML_NONSPACE.test(plain)) invalidSvg('SVG 根元素之外包含非法文本内容。');
      if (plain.includes(']]>')) invalidSvg('SVG 文本包含非法的 CDATA 结束标记。');
      const text = decodeXmlText(plain);
      textTarget?.text?.push(text);
      pos = end;
      continue;
    }
    if (source.startsWith('<!--', pos)) {
      const end = readXmlComment(source, pos);
      omitted.push({ start: pos, end });
      pos = end;
      continue;
    }
    if (source.startsWith('<![CDATA[', pos)) {
      if (!element) invalidSvg('SVG 根元素之外不允许出现 CDATA 区块。');
      const end = source.indexOf(']]>', pos + 9);
      if (end < 0) invalidSvg('SVG 包含未闭合的 CDATA 区块。');
      if (textTarget) {
        textTarget.hasCdata = true;
        textTarget.text?.push(source.slice(pos + 9, end).replace(/\r\n?/g, '\n'));
      }
      pos = end + 3;
      continue;
    }
    if (source.startsWith('<?', pos)) {
      const target = readXmlName(source, pos + 2);
      const end = source.indexOf('?>', pos + 2);
      if (!target || end < 0) invalidSvg('SVG 包含未闭合或非法的处理指令。');
      const dataStart = pos + 2 + target.length;
      if (target.toLowerCase() === 'xml') {
        if (
          pos !== start ||
          target !== 'xml' ||
          !XML_DECLARATION.test(source.slice(dataStart, end))
        ) {
          invalidSvg('XML 声明格式无效或未出现在文档开头。');
        }
      } else if (dataStart !== end && !XML_SPACE.test(source[dataStart])) {
        invalidSvg('SVG 处理指令格式无效。');
      }
      omitted.push({ start: pos, end: end + 2 });
      pos = end + 2;
      continue;
    }
    if (source.startsWith('<!DOCTYPE', pos)) {
      if (root || doctype) invalidSvg('DOCTYPE 仅允许在根元素之前出现一次。');
      const declaration = readXmlDoctype(source, pos);
      doctype = declaration.name;
      omitted.push({ start: pos, end: declaration.end });
      pos = declaration.end;
      continue;
    }
    if (source.startsWith('</', pos)) {
      const name = readXmlName(source, pos + 2);
      if (!name || element?.name !== name) invalidSvg('SVG 标签闭合不匹配。');
      const end = skipXmlSpace(source, pos + 2 + name.length);
      if (source[end] !== '>') invalidSvg('SVG 闭合标签格式无效。');
      element.closeStart = pos;
      element.end = end + 1;
      restoreXmlNamespaces(bindings, stack.pop()!.namespaces);
      pos = end + 1;
      continue;
    }

    const name = readXmlName(source, pos + 1);
    if (!name) invalidSvg('SVG 文档包含非法或未闭合的 XML 标记。');
    if (element?.localName === 'style') invalidSvg('SVG <style> 只能包含文本或 CDATA。');
    const [prefix, localName] = splitXmlName(name);
    const { attrs, end, selfClosing } = readXmlAttributes(source, pos + 1 + name.length);
    if (pos === targetLayerStart) {
      layerParentNamespaces = new Map(bindings);
    }
    const namespaces = applyXmlNamespaces(attrs, bindings);
    const namespace = namespaceFor(bindings, prefix);
    const opened: XmlElement = {
      name,
      localName,
      namespace,
      attrs,
      start: pos,
      end,
      openEnd: end,
      closeStart: end,
      selfClosing,
      parent: element,
    };
    if (!element) {
      if (root) invalidSvg('SVG 文档只能包含一个根元素。');
      if (localName !== 'svg') invalidSvg('文件内容不是有效的 SVG 文档。');
      if (namespace !== SVG_NS && (prefix || attrs.has('xmlns'))) {
        invalidSvg(
          'SVG 根节点 ' + (prefix ? 'xmlns:' + prefix : 'xmlns') + ' 必须为 ' + SVG_NS + '。'
        );
      }
      if (doctype && doctype !== name) invalidSvg('SVG DOCTYPE 与根元素名称不匹配。');
      root = opened;
    } else {
      if (
        element.filterPrimitives !== undefined &&
        /^fe[A-Z]/.test(localName) &&
        namespace === element.namespace
      ) {
        element.filterPrimitives += 1;
      }
    }
    if (localName === 'filter') opened.filterPrimitives = 0;
    elements.push(opened);
    if (selfClosing) restoreXmlNamespaces(bindings, namespaces);
    else {
      if (['style', 'metadata', 'text'].includes(localName)) opened.text = [];
      stack.push({ element: opened, namespaces, text: opened.text ? opened : textTarget });
    }
    pos = end;
  }
  if (!root || stack.length) invalidSvg('SVG 文档存在未闭合或无效的 XML 标记。');
  return { root, elements, omitted, layerParentNamespaces };
}

export function isSvgElement(element: XmlElement, root: XmlElement): boolean {
  return element.namespace === SVG_NS || (root.namespace === '' && element.namespace === '');
}

export function xmlValue(element: XmlElement, name: string): string | undefined {
  return element.attrs.get(name)?.value;
}
