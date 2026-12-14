import { composeAssemblySvg } from '../compose.js';
import {
  embedSvgSpec,
  extractInlineSvgSpec,
  stripInlineSvgSpec,
  type SvgAssetSpec,
} from '../controls.js';
import {
  asciiLower,
  rewriteCssSelector,
  rewriteCssSelectorIds,
  rewriteCssUrlIds,
} from '../cssScope.js';
import {
  inspectSvgContent,
  inspectSvgStructure,
  patchSvgLayer,
  sanitizeAndScopeSvg,
} from '../svgInfo.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const svg = (body: string, attrs = '') => '<svg' + attrs + '>' + body + '</svg>';

describe('T6 raw layer paths in sanitized previews', () => {
  test('reserves the raw index of a removed foreignObject before two anonymous groups', () => {
    const source = svg('<foreignObject/><g><rect fill="red"/></g><g><rect fill="blue"/></g>');
    const scoped = sanitizeAndScopeSvg(source, 'test');
    expect(scoped).not.toContain('<foreignObject');
    expect(scoped).toContain(
      '<g data-raw-layer-path="1"><rect fill="red" data-raw-layer-path="1.0"/></g>'
    );
    expect(scoped).toContain(
      '<g data-raw-layer-path="2"><rect fill="blue" data-raw-layer-path="2.0"/></g>'
    );
  });

  test('uses resolved namespaces and strips forged paths from excluded subtrees and the root', () => {
    const source =
      '<s:svg xmlns:s="' +
      SVG_NS +
      '" xmlns:x="urn:other" data-raw-layer-path="forged">' +
      '<s:defs data-raw-layer-path="forged"><s:g data-raw-layer-path="forged"/></s:defs>' +
      '<s:g data-qa-overlay=""><s:rect data-raw-layer-path="forged"/></s:g>' +
      '<x:g><s:g data-raw-layer-path="forged"/></x:g>' +
      '<s:iframe><s:g/></s:iframe>' +
      '<s:g data-raw-layer-path="forged"><s:script/><s:foreignObject/>' +
      '<s:clipPath><s:rect data-raw-layer-path="forged"/></s:clipPath>' +
      '<s:rect data-raw-layer-path="forged"/></s:g>' +
      '<g xmlns=""><rect/></g></s:svg>';
    const scoped = sanitizeAndScopeSvg(source, 'test');
    expect(scoped).not.toMatch(/forged|<s:(?:iframe|script|foreignObject)/);
    expect(scoped).toContain('<s:defs><s:g/></s:defs>');
    expect(scoped).toContain('<s:g data-qa-overlay=""><s:rect/></s:g><x:g><s:g/></x:g>');
    expect(scoped).toContain(
      '<s:g data-raw-layer-path="1"><s:clipPath><s:rect/></s:clipPath>' +
        '<s:rect data-raw-layer-path="1.1"/></s:g>'
    );
    expect(scoped).toContain(
      '<g xmlns="" data-raw-layer-path="2"><rect data-raw-layer-path="2.0"/></g>'
    );
    expect([...scoped.matchAll(/data-raw-layer-path="([^"]*)"/g)].map((match) => match[1])).toEqual(
      ['1', '1.1', '2', '2.0']
    );
  });

  test('can omit preview paths from reusable SVG markup while removing inherited path attributes', () => {
    const source = svg('<g id="body" data-raw-layer-path="8"><rect/></g>');
    const scoped = sanitizeAndScopeSvg(source, 'test', { includeRawLayerPaths: false });
    expect(scoped).toContain('<g id="ab_test_body" data-orig-id="body"><rect/></g>');
    expect(scoped).not.toContain('data-raw-layer-path');
  });

  test('omits source preview paths from the composed SVG while retaining the source artwork', () => {
    const part = { id: 'part', sourceNodeId: '00000000-0000-4000-8000-000000000001', x: 0, y: 0 };
    const rawSvg = svg('<g id="body" data-raw-layer-path="8"><rect fill="red"/></g>');
    const composed = composeAssemblySvg({ width: 32, height: 32, parts: [part] }, [
      { part, title: 'Part', rawSvg, viewBox: { minX: 0, minY: 0, width: 32, height: 32 } },
    ]);
    expect(composed).toContain('id="ab_p0part_body" data-orig-id="body"');
    expect(composed).toContain('<rect fill="red"');
    expect(composed).not.toContain('data-raw-layer-path');
  });
});

describe('T9 XML token boundaries', () => {
  test('accepts a BOM, declaration, prolog/epilog processing instructions, and an inert DOCTYPE', () => {
    const declaration = '\uFEFF<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const stylesheet = '<?xml-stylesheet type="text/css" href="a.css"?>';
    const doctype = '<!DOCTYPE svg SYSTEM "demo>file.dtd" [<!-- ] > -->]>';
    const raw = declaration + '\n' + stylesheet + doctype + svg('<g id="tile"/>') + '<?after?>';
    expect(inspectSvgContent(raw).layers.map((layer) => layer.id)).toEqual(['tile']);
    expect(inspectSvgContent(stylesheet + svg('')).layers).toEqual([]);
    expect(sanitizeAndScopeSvg(raw, 'xml')).toBe(
      '<svg xmlns="' +
        SVG_NS +
        '" viewBox="0 0 256 256" preserveAspectRatio="xMidYMid meet">' +
        '<g id="ab_xml_tile" data-orig-id="tile" data-raw-layer-path="0"/></svg>'
    );
  });

  test.each([
    '<?xml?><svg/>',
    '<?xml ?><svg/>',
    '<?xml encoding="UTF-8"?><svg/>',
    '<?xml version="2.0"?><svg/>',
    '<?xml version="1.0"encoding="UTF-8"?><svg/>',
    '<?xml version="1.0" standalone="maybe"?><svg/>',
    ' <?xml version="1.0"?><svg/>',
    '<!-- note --><?xml version="1.0"?><svg/>',
    '<?XML version="1.0"?><svg/>',
    '<svg><g/><?xml?></svg>',
    '<svg><style><?xml version="1.0"?></style></svg>',
    '<svg/><?xml version="1.0"?>',
    '<??><svg/>',
    '<?1bad?><svg/>',
    '<?pi=value?><svg/>',
    '<?pi<svg/>',
    '\u00A0<svg/>',
    '<svg\u00A0width="3"/>',
    '<svg x="1"x="2"/>',
    '<svg x="1" x="2"/>',
    '<svg x="1<2"/>',
    '<svg x=1/>',
    '<svg><g></G></svg>',
    '<svg><g></g id="x"></svg>',
    '<svg><g/ ></svg>',
    '<svg/><svg/>',
    '<svg/>trailing',
    '<SVG/>',
    '<svg>]]></svg>',
    '<svg><style>@property --angle{syntax:"<number>"}</style></svg>',
    '<svg>\u0000</svg>',
    '<svg>\uD800</svg>',
    '<svg><!-- invalid -- mark --></svg>',
    '<svg><!-- invalid ending ---></svg>',
    '<svg><!-- unclosed</svg>',
    '<![CDATA[text]]><svg/>',
    '<svg><![CDATA[unclosed</svg>',
    '<!doctype svg><svg/>',
    '<!DOCTYPE><svg/>',
    '<!DOCTYPE other><svg/>',
    '<!DOCTYPE svg broken><svg/>',
    '<!DOCTYPE svg><!DOCTYPE svg><svg/>',
    '<svg><!DOCTYPE svg></svg>',
  ])('rejects malformed XML %#', (source) => {
    expect(() => inspectSvgStructure(source)).toThrow(
      expect.objectContaining({ code: 'INVALID_SVG' })
    );
    expect(() => sanitizeAndScopeSvg(source, 'xml')).toThrow(
      expect.objectContaining({ code: 'INVALID_SVG' })
    );
  });

  test.each([
    '<!DOCTYPE svg [<!ENTITY extra "value">]><svg/>',
    '<!DOCTYPE svg [<!ATTLIST svg width CDATA "30">]><svg/>',
  ])('rejects internal declarations that can alter the resulting document %#', (source) => {
    expect(() => inspectSvgStructure(source)).toThrow(
      expect.objectContaining({ code: 'UNSAFE_SVG' })
    );
  });

  test.each([
    '&evil;',
    '&AMP;',
    'a & b',
    '&#;',
    '&#x;',
    '&#0;',
    '&#x1F;',
    '&#xD800;',
    '&#xFFFE;',
    '&#1114112;',
  ])('rejects incorrect entity %# in text, attributes and style text', (entity) => {
    for (const input of [
      svg('<text>' + entity + '</text>'),
      svg('<g data-value="' + entity + '"/>'),
      svg('<style>.a{content:"' + entity + '"}</style>'),
    ]) {
      expect(() => inspectSvgContent(input)).toThrow(/实体|数字字符引用/);
    }
  });

  test('resolves legal references once, preserves literal CDATA, and escapes layer edits', () => {
    const source = svg(
      '<text id="&#x61;&#98;" data-label="&lt;&gt;&amp;&quot;&apos;&#128578;&amp;lt;">' +
        '&lt;g&gt;&#xFFFD;&#9;<![CDATA[&raw;<g>]]></text>'
    );
    const info = inspectSvgContent(source);
    expect(info.layers[0]).toMatchObject({ id: 'ab', label: '<>&"\'🙂&lt;', tag: 'text' });
    expect(info.layers[0].bbox?.width).toBeGreaterThan(50);
    const patched = patchSvgLayer(source, 'ab', { label: 'A & <B> "\nC' });
    expect(patched).toContain('data-label="A &amp; &lt;B&gt; &quot;&#10;C"');
    expect(inspectSvgContent(patched).layers[0].label).toBe('A & <B> "\nC');
    expect(sanitizeAndScopeSvg(patched, 'xml')).toContain('<![CDATA[&raw;<g>]]>');
  });

  test('resolves prefixed root dimensions, group geometry, metadata, style, and edits through serialization', () => {
    const source =
      '<s:svg xmlns:s="http://www.w3.org/2000/sv&#x67;" id="root" width="40" height="20" ' +
      'data-viewBox="untouched" data-width="inside width=&quot;77&quot;">' +
      '<s:metadata id="maker-spec"><![CDATA[{"schema":1,"title":"Prefixed","controls":[]}]]></s:metadata>' +
      '<s:style><![CDATA[#tile { opacity: 0.5; }]]></s:style>' +
      '<s:defs><s:g id="definition"/></s:defs>' +
      '<s:g id="group" transform="translate(2 3)"><s:rect id="tile" width="7" height="5"/></s:g>' +
      '</s:svg>';
    const info = inspectSvgContent(source);
    expect(info.hasExplicitViewBox).toBe(false);
    expect(info.viewBox).toEqual({ minX: 0, minY: 0, width: 40, height: 20 });
    expect(info.spec).toMatchObject({ title: 'Prefixed', source: 'inline' });
    expect(info.layers).toEqual([
      expect.objectContaining({ id: 'group', tag: 'g', bbox: { x: 2, y: 3, width: 7, height: 5 } }),
      expect.objectContaining({ id: 'tile', tag: 'rect', parentId: 'group', depth: 1 }),
    ]);

    const patched = patchSvgLayer(source, 'tile', {
      replaceXml: '<s:circle cx="4" cy="5" r="2"/>',
      label: 'New',
    });
    expect(patched).toContain('<s:circle cx="4" cy="5" r="2" id="tile" data-label="New"/>');
    expect(inspectSvgStructure(patched).layers[1]).toMatchObject({ tag: 'circle', label: 'New' });
    const scoped = sanitizeAndScopeSvg(patched, 'prefix');
    expect(scoped).toContain('<s:svg xmlns:s="http://www.w3.org/2000/sv&#x67;"');
    expect(scoped).toContain('</s:svg>');
    expect(scoped).toContain('data-viewBox="untouched" data-width="inside width=&quot;77&quot;"');
    expect(scoped).toContain('viewBox="0 0 40 20"');
    expect(scoped).toContain('#ab_prefix_tile { opacity: 0.5; }');
    expect(scoped).not.toContain('application/maker-svg-spec+json');
    expect(scoped).not.toContain('s:metadata');
    expect(inspectSvgContent(scoped)).toMatchObject({
      hasExplicitViewBox: true,
      viewBox: info.viewBox,
    });
    expect(patchSvgLayer(scoped, 'tile', { display: 'inline' })).toContain('display="inline"');
    expect(
      patchSvgLayer(source, 'root', {
        replaceXml: '<s:svg xmlns:s="' + SVG_NS + '" viewBox="1 2 3 4"/>',
      })
    ).toContain('viewBox="1 2 3 4" id="root"');
  });

  test.each([
    ['', ''],
    ['', ' xmlns="' + SVG_NS + '"'],
    ['s:', ' xmlns:s="' + SVG_NS + '"'],
  ])(
    'reads, strips and replaces Maker metadata using the SVG namespace %#',
    (prefix, namespace) => {
      const decoy = '<metadata id="maker-spec">invalid decoy</metadata>';
      const untouched = [
        `<!-- ${decoy} -->`,
        `<${prefix}text><![CDATA[${decoy}]]></${prefix}text>`,
        '<foreign:metadata xmlns:foreign="urn:other" id="maker-spec">foreign</foreign:metadata>',
        `<${prefix}metadata id="MAKER-SPEC">case-sensitive</${prefix}metadata>`,
        `<${prefix}metadata data-note="quoted > id=&quot;maker-spec&quot;">license</${prefix}metadata>`,
      ].join('');
      const open = '<' + prefix + 'svg' + namespace + ' viewBox="0 0 9 8">';
      const close = '</' + prefix + 'svg ><!-- epilog -->';
      const metadataOpen = '<' + prefix + 'metadata data-note="1 > 0" id="maker-sp&#101;c">';
      const metadataClose = '</' + prefix + 'metadata >';
      const embedded =
        metadataOpen +
        '{&quot;schema&quot;:1,"title":"first &#38; <![CDATA[<tag>]]><!-- gap -->","controls":[]}' +
        metadataClose;
      const duplicate = `<local:metadata xmlns:local="${SVG_NS}" type="application/maker-svg-spec+&#106;son"/>`;
      const source = open + untouched + embedded + duplicate + close;
      const expected = { schema: 1, title: 'first & <tag>', source: 'inline', controls: [] };
      expect(extractInlineSvgSpec(source)).toEqual(expected);
      expect(inspectSvgContent(source).spec).toEqual(expected);
      expect(stripInlineSvgSpec(source)).toBe(open + untouched + close);
      expect(extractInlineSvgSpec(stripInlineSvgSpec(source))).toBeUndefined();

      const replacement: SvgAssetSpec = {
        schema: 1,
        title: 'literal ]]> & <tag> \uFFFE',
        controls: [],
      };
      const updated = embedSvgSpec(source, replacement);
      expect(updated).toContain(untouched + metadataOpen);
      expect(updated).toContain(metadataClose + close);
      expect(extractInlineSvgSpec(updated)).toEqual({ ...replacement, source: 'inline' });
      expect(inspectSvgContent(updated).spec).toEqual(extractInlineSvgSpec(updated));
      expect(stripInlineSvgSpec(updated)).toBe(open + untouched + close);
    }
  );

  test('inserts metadata in a self-closing prefixed root and replaces a locally bound marker', () => {
    const root = '<s:svg xmlns:s="' + SVG_NS + '" data-note="quoted />" ';
    const epilog = '<!-- <metadata id="maker-spec">invalid decoy</metadata> -->';
    const spec: SvgAssetSpec = { schema: 1, title: 'Inserted', controls: [] };
    const inserted = embedSvgSpec('<?xml version="1.0"?>' + root + '/>' + epilog, spec);
    expect(inserted).toContain(root + '><s:metadata id="maker-spec">');
    expect(stripInlineSvgSpec(inserted)).toBe(
      '<?xml version="1.0"?>' + root + '></s:svg>' + epilog
    );
    expect(inspectSvgContent(inserted).spec).toEqual({ ...spec, source: 'inline' });

    const decoy = '<metadata id="maker-spec">unqualified</metadata>';
    const local = '<m:metadata xmlns:m="' + SVG_NS + '" id="maker-spec" ';
    const source = root + '>' + decoy + local + '/></s:svg>';
    expect(extractInlineSvgSpec(stripInlineSvgSpec(source))).toBeUndefined();
    expect(() => extractInlineSvgSpec(source)).toThrow(
      expect.objectContaining({ code: 'INVALID_SPEC' })
    );
    const updated = embedSvgSpec(source, spec);
    expect(updated).toContain(decoy + local + '><![CDATA[');
    expect(extractInlineSvgSpec(updated)).toEqual({ ...spec, source: 'inline' });
    expect(inspectSvgContent(updated).spec).toEqual(extractInlineSvgSpec(updated));
    expect(stripInlineSvgSpec(updated)).toBe(root + '>' + decoy + '</s:svg>');
  });

  test.each([
    '<s:svg/>',
    '<s:svg xmlns:s="urn:other"/>',
    '<svg xmlns="urn:other"/>',
    '<svg xmlns=""/>',
    '<svg xmlns=" http://www.w3.org/2000/svg "/>',
    '<s::svg xmlns:s="http://www.w3.org/2000/svg"/>',
    '<:svg/>',
    '<svg><s:g/></svg>',
    '<svg><g s:id="x"/></svg>',
    '<svg xmlns:xml="urn:other"/>',
    '<svg xmlns:xmlns="urn:other"/>',
    '<svg xmlns:p=""/>',
    '<svg xmlns:p="http://www.w3.org/2000/xmlns/"/>',
    '<svg xmlns:p="urn:same" xmlns:q="urn:same" p:test="1" q:test="2"/>',
    '<svg><g xmlns:p="urn:scope"/><p:g/></svg>',
    '<p:svg xmlns:p="http://www.w3.org/2000/svg" xmlns:q="http://www.w3.org/2000/svg"></q:svg>',
  ])(
    'rejects invalid namespace declarations, expanded attributes or closing names %#',
    (source) => {
      expect(() => inspectSvgContent(source)).toThrow(
        expect.objectContaining({ code: 'INVALID_SVG' })
      );
    }
  );

  test('joins style character data before rewriting and preserves CDATA markup and entity-looking text', () => {
    const source = svg(
      '<!-- <style>#fake{fill:blue}</style> -->' +
        '<style>.outer { <![CDATA[& #tile { content: "</style> &unknown; <!-- keep -->"; ]]>' +
        'fill: url(&quot;#gr<!-- join -->ad&quot;); } } <![CDATA[/* <?xml?> */]]></style>' +
        '<defs><linearGradient id="grad"/></defs><rect id="tile" width="4" height="2"/>' +
        '<text><![CDATA[<rect id="pretend"/>]]></text>'
    );
    expect(inspectSvgContent(source).layers.map((layer) => layer.id)).toEqual(['tile']);
    const scoped = sanitizeAndScopeSvg(source, 'cdata');
    expect(scoped).toContain('& #ab_cdata_tile { content: "</style> &unknown; <!-- keep -->";');
    expect(scoped).toContain('fill: url("#ab_cdata_grad");');
    expect(scoped).toContain('/* <?xml?> */');
    expect(scoped).toContain('<![CDATA[<rect id="pretend"/>]]>');
    expect(scoped).not.toContain('#fake');
    expect(scoped).not.toContain('<!-- join -->');
    expect(inspectSvgContent(scoped).layers[0].id).toBe('tile');
    expect(() => patchSvgLayer(source, 'pretend', { label: 'No' })).toThrow(
      expect.objectContaining({ code: 'LAYER_NOT_FOUND' })
    );
  });

  test('does not confuse XML markup with attribute strings or text while cleaning an SVG', () => {
    const source =
      '<s:svg xmlns:s="' +
      SVG_NS +
      '" xmlns:r="' +
      XLINK_NS +
      '" onload="sentinel">' +
      '<s:script/><s:foreignObject><s:g id="hidden"/></s:foreignObject><s:script>sentinel</s:script>' +
      '<s:g id="visible" data-path=" a>b " data-copy="onload=&quot;literal&quot; id=&quot;unchanged&quot;" ' +
      'r:href="#visible" onclick="sentinel"/><s:text><![CDATA[<script/> onload="literal"]]></s:text></s:svg>';
    const scoped = sanitizeAndScopeSvg(source, 'clean');
    expect(inspectSvgContent(source).qa.issues.map((issue) => issue.code)).toContain(
      'UNSAFE_MARKUP'
    );
    expect(scoped).toContain('r:href="#ab_clean_visible"');
    expect(scoped).toContain('data-copy="onload=&quot;literal&quot; id=&quot;unchanged&quot;"');
    expect(scoped).toContain('<![CDATA[<script/> onload="literal"]]>');
    expect(scoped).not.toMatch(/<s:script|<s:foreignObject|id="hidden"|sentinel/);
    expect(inspectSvgContent(scoped).qa.issues.map((issue) => issue.code)).not.toContain(
      'UNSAFE_MARKUP'
    );
  });

  test.each([
    '<s:g/><s:g/>',
    '<s:script/>',
    '<s:g onload="sentinel"/>',
    '<s:g>&evil;</s:g>',
    '<unbound:g/>',
    '<s:g><!-- bad -- note --></s:g>',
    '<s:g/><!-- outside the element -->',
  ])('validates replacement fragments under the original namespace bindings %#', (replacement) => {
    const source = '<s:svg xmlns:s="' + SVG_NS + '"><s:g id="layer"/></s:svg>';
    expect(() => patchSvgLayer(source, 'layer', { replaceXml: replacement })).toThrow(
      expect.objectContaining({ code: 'INVALID_LAYER_XML' })
    );
    expect(inspectSvgContent(source).layers[0].id).toBe('layer');
  });
});

describe('T10 shared CSS selector and declaration rewriting', () => {
  const sheet = [
    '/* { } #fff url(#grad) */ @layer reset;',
    '@layer theme {',
    '  @media (min-width: 10px) {',
    '    .outer { color:#fff; --color:#abc123; --theme:{ fg:#fff; inner:{ accent:#abc123; } };',
    '      @supports (color: #fff) and (custom: selector(#grad)) and selector(:is(#fff, #abc123)) {',
    '        fill:#abc123; @container card (width > 100px) {',
    '          & #fff:is(#abc123, [data-selector="#fff"]):has(> #grad) {',
    '            fill:#fff; stroke:url( "#grad" ); content:"url(#grad) } { #abc123";',
    '          }',
    '        }',
    '      }',
    '      & :nth-child(2n of #fff, #abc123) {fill:#abc123;} /* } */',
    '    }',
    '  }',
    '}',
    '@scope (#fff) to (:is(#abc123, [data-selector="#grad"])) { #grad {fill:#abc123} }',
    '@keyframes movement { from { color:#fff; } 50.5%, to { fill:#abc123; mask:url(#grad); } }',
    '@font-face { font-family:"{ #fff }"; src: url("local.woff2#grad"); }',
  ].join('\n');

  test('rewrites selectors, nested conditions and URLs with no declaration or quoted-text corruption', () => {
    const map = (id: string) => (['fff', 'abc123', 'grad'].includes(id) ? 'new_' + id : undefined);
    const expected = sheet
      .replace('selector(:is(#fff, #abc123))', 'selector(:is(#new_fff, #new_abc123))')
      .replace(
        '& #fff:is(#abc123, [data-selector="#fff"]):has(> #grad)',
        '& #new_fff:is(#new_abc123, [data-selector="#fff"]):has(> #new_grad)'
      )
      .replace('url( "#grad" )', 'url( "#new_grad" )')
      .replace(':nth-child(2n of #fff, #abc123)', ':nth-child(2n of #new_fff, #new_abc123)')
      .replace(
        '@scope (#fff) to (:is(#abc123, [data-selector="#grad"])) { #grad',
        '@scope (#new_fff) to (:is(#new_abc123, [data-selector="#grad"])) { #new_grad'
      )
      .replace('mask:url(#grad)', 'mask:url(#new_grad)');
    expect(rewriteCssSelectorIds(sheet, map, map)).toBe(expected);
    expect(rewriteCssSelectorIds(sheet, () => undefined)).toBe(sheet);
  });

  test('scopes escaped and Unicode IDs without partial replacements or altering selector-looking values', () => {
    const source = String.raw`#o\6c d, #old\.dot, #té, .literal\#old, [unquoted=#old], [quoted="#old"] {
      --token: #old; content: "#old"; fill: URL(#old\.dot); stroke: url('#té');
    } #old-long {} #\31 edge {}`;
    const ids = new Map([
      ['old', 'new'],
      ['old.dot', 'new.dot'],
      ['té', '新'],
      ['1edge', '2edge'],
    ]);
    const map = (id: string) => ids.get(id);
    expect(rewriteCssSelectorIds(source, map, map))
      .toBe(String.raw`#new, #new\.dot, #新, .literal\#old, [unquoted=#old], [quoted="#old"] {
      --token: #old; content: "#old"; fill: URL(#new\.dot); stroke: url('#新');
    } #old-long {} #\32 edge {}`);
    expect(
      rewriteCssUrlIds('/* url(#old) */ "url(#old)" paint(url(#old)) url(other.svg#old)', map)
    ).toBe('/* url(#old) */ "url(#old)" paint(url(#new)) url(other.svg#old)');
  });

  test('rewrites only exact ID attribute matches, preserving trivia, flags and other selectors', () => {
    const selectors = [
      ['[id="body"]', '[id="new_body"]'],
      ["[id='body']", "[id='new_body']"],
      ['[id=body]', '[id=new_body]'],
      ['[ id = "body" /*c*/ s ]', '[ id = "new_body" /*c*/ s ]'],
      ['[ /* ] */ ID/**/=/**/body/**/S/**/]', '[ /* ] */ ID/**/=/**/new_body/**/S/**/]'],
      ['[|id="body" i]', '[|id="new_body" i]'],
      [String.raw`[\69 d=\62 ody \73 ]`, String.raw`[\69 d=new_body \73 ]`],
      [String.raw`[i\64 ="b\6f dy"]`, String.raw`[i\64 ="new_body"]`],
      [':is([id="body"], #body)', ':is([id="new_body"], #new_body)'],
    ];
    const unchanged = [
      '[data-id="body"]',
      '[xml|id="body"]',
      '[*|id="body"]',
      '[id="BODY" i]',
      '[id="BODY" s]',
      '[id="body" unknown]',
      '[id="body" i s]',
      '[id]',
      '[id=123]',
      ...['^=', '$=', '*=', '~=', '|='].map((op) => '[id' + op + '"body"]'),
    ];
    const map = (id: string) => (['body', 'fff', '123'].includes(id) ? 'new_' + id : undefined);
    const contents = ' { fill: #fff; --theme:{ref:[id="body"]; nested:{ color:#fff; }}; }';
    const nesting = '.a { & [id="body"] { fill: #fff; } }';
    const css = [...selectors.map(([old]) => old), ...unchanged].join(', ') + contents + nesting;
    const expected =
      [...selectors.map(([, updated]) => updated), ...unchanged].join(', ') +
      contents +
      '.a { & [id="new_body"] { fill: #fff; } }';
    expect(rewriteCssSelectorIds(css, map, map)).toBe(expected);
  });

  test('scopes a single ASCII-insensitive ID match and keeps strict selectors case-sensitive', () => {
    const source = svg(
      '<style>[id="BODY" i] { fill: red; } [id="BODY" s] {fill:blue} [id="BODY"] {fill:green} ' +
        '[id="body" s] {stroke:red} [id="body"] {stroke:blue}</style><g id="body"/>'
    );
    const scoped = sanitizeAndScopeSvg(source, 'test');
    expect(scoped).toContain('<g id="ab_test_body" data-orig-id="body"');
    expect(scoped).toContain(
      '<style>[id="ab_test_body"] { fill: red; } [id="BODY" s] {fill:blue} [id="BODY"] {fill:green} ' +
        '[id="ab_test_body" s] {stroke:red} [id="ab_test_body"] {stroke:blue}</style>'
    );
  });

  test('expands all scoped case variants, with exact namespace, escaped tokens and ASCII-only folding', () => {
    const selectors = String.raw`g[id="BODY" i].cls, [|id='BoDy' I], [id=BoDy i], [id="\42 ODY" \69 ], [id="ÄBC" i], [id="KELVIN" i], [ID="BODY" i]`;
    const source = svg(
      '<style>' +
        selectors +
        ' {fill:red}</style>' +
        '<g id="body"/><g id="Bo&#100;y"/><g id="body"/>' +
        '<g id="Äbc"/><g id="äbc"/><g id="kelvin"/>' +
        '<foreignObject><g id="BODY"/></foreignObject>'
    );
    const scoped = sanitizeAndScopeSvg(source, 'test');
    const body = ':is([id="ab_test_body"], [id="ab_test_Body"])';
    expect(scoped).toContain(
      '<style>g' +
        body +
        '.cls, :is([|id="ab_test_body"], [|id="ab_test_Body"]), ' +
        body +
        ', ' +
        body +
        ', [id="ab_test_Äbc"], [id="KELVIN" i], [ID="BODY" i] {fill:red}</style>'
    );
  });

  test('rewrites a renamed ID in style and standalone selectors without losing existing case variants', () => {
    const originalIds = ['body', 'Body', 'Body', 'Torso'];
    const oldId = 'body';
    const newId = 'torso';
    const mapId = (id: string) => (id === oldId ? newId : undefined);
    const oldKey = asciiLower(oldId);
    const targets = originalIds
      .filter((id) => asciiLower(id) === oldKey)
      .map((id) => mapId(id) ?? id);
    const mapCaseInsensitiveId = (id: string) => (id === oldKey ? targets : undefined);
    const selectors = 'g[id="BODY" i].part:is([id="BODY" s], [id="missing" i])';
    const expanded = ':is([id="torso"], [id="Body"])';
    const expected = 'g' + expanded + '.part:is([id="BODY" s], [id="missing" i])';
    expect(rewriteCssSelector(selectors, mapId, mapCaseInsensitiveId)).toBe(expected);

    const declaration = `content:'[id="BODY" i]'`;
    const css =
      '@supports selector([id="BODY" i]) { @scope ([id="BODY" i]) { ' +
      `#body { & ${selectors} { fill:url(#body); ${declaration} } } } }`;
    expect(rewriteCssSelectorIds(css, mapId, mapId, { mapCaseInsensitiveId })).toBe(
      `@supports selector(${expanded}) { @scope (${expanded}) { ` +
        `#torso { & ${expected} { fill:url(#torso); ${declaration} } } } }`
    );
  });

  test('escapes replacement IDs for the existing quote or identifier syntax', () => {
    const css = `[id="body"], [id='body'], [id=body] {}`;
    const id = '2\'a"b\\c\n.d';
    const escaped = rewriteCssSelectorIds(css, (value) => (value === 'body' ? id : undefined));
    expect(escaped).toBe(
      String.raw`[id="2'a\"b\\c\a .d"], [id='2\'a"b\\c\a .d'], [id=\32 \'a\"b\\c\a \.d] {}`
    );
    expect(rewriteCssSelectorIds(escaped, (value) => (value === id ? 'body' : undefined))).toBe(
      css
    );
  });

  test('preserves comment trivia around quoted URLs and treats unquoted URL contents literally', () => {
    const css = [
      'url("#body" /*comment*/)',
      "url( /* ) */ '#body' /*b*/ )",
      String.raw`U\52 L(/*a*/ "#b\6f dy"/**/)`,
      'url(#body /*c*/)',
      'url(/*c*/ #body)',
      'url(#body/*literal*/)',
      'url(#body/*literal)',
      'url( #body )',
    ].join(' ');
    const ids = new Map([
      ['body', 'new_body'],
      ['body/*literal*/', 'literal'],
      ['body/*literal', 'open_literal'],
    ]);
    const map = (id: string) => ids.get(id);
    expect(rewriteCssUrlIds(css, map)).toBe(
      [
        'url("#new_body" /*comment*/)',
        "url( /* ) */ '#new_body' /*b*/ )",
        String.raw`U\52 L(/*a*/ "#new_body"/**/)`,
        'url(#body /*c*/)',
        'url(/*c*/ #body)',
        'url(#literal)',
        'url(#open_literal)',
        'url( #new_body )',
      ].join(' ')
    );
    expect(rewriteCssUrlIds('url("#body" /* no closing comment )', map)).toBe(
      'url("#body" /* no closing comment )'
    );
    expect(rewriteCssSelectorIds('.a {fill:url(#body/*literal)} [id="body"] {}', map, map)).toBe(
      '.a {fill:url(#open_literal)} [id="new_body"] {}'
    );
  });

  test('scopes exact ID selectors and commented URLs in SVG styles and presentation attributes', () => {
    const source = svg(
      '<style><![CDATA[.a { & :is([id="body"], #body) {' +
        'fill: url(/*a*/ "#body" /*b*/); color: #fff; --theme:{ref:[id="body"]; fg:#fff;}' +
        '} } [data-id="body"], [id^="body"] {stroke:#fff;}]]></style>' +
        '<rect id="body" data-id="body" fill="url(&quot;#body&quot; /*d*/)" ' +
        'style="fill: url(\'#body\' /*c*/)"/><rect id="fff"/>'
    );
    const scoped = sanitizeAndScopeSvg(source, 'attrs');
    expect(scoped).toContain(':is([id="ab_attrs_body"], #ab_attrs_body)');
    expect(scoped).toContain('fill: url(/*a*/ "#ab_attrs_body" /*b*/); color: #fff;');
    expect(scoped).toContain('--theme:{ref:[id="body"]; fg:#fff;}');
    expect(scoped).toContain('[data-id="body"], [id^="body"] {stroke:#fff;}');
    expect(scoped).toContain('data-id="body" fill="url(&quot;#ab_attrs_body&quot; /*d*/)"');
    expect(scoped).toContain('style="fill: url(\'#ab_attrs_body\' /*c*/)"');
  });

  test('applies the same CSS rules in SVG and scopes real definitions and animation names only', () => {
    const source = svg(
      '<style><![CDATA[' +
        sheet +
        '\n' +
        '#fff { animation: 300ms ease-in movement; --note:{animation: movement}; content:"@keyframes movement { }"; }' +
        ']]></style>' +
        '<defs><linearGradient id="gr&#97;d"/></defs>' +
        '<rect id="fff" data-copy="url(#grad)" fill="#fff" stroke="url(#grad)" ' +
        'style="animation-name:movement; --raw:{animation: movement; color:#abc123}; color:#abc123; content:\'url(#grad)\'"/>' +
        '<rect id="abc123" fill="#abc123"/>'
    );
    const scoped = sanitizeAndScopeSvg(source, 'sheet');
    expect(scoped).toContain('selector(:is(#ab_sheet_fff, #ab_sheet_abc123))');
    expect(scoped).toContain(
      'color:#fff; --color:#abc123; --theme:{ fg:#fff; inner:{ accent:#abc123; } };'
    );
    expect(scoped).toContain('[data-selector="#fff"]):has(> #ab_sheet_grad)');
    expect(scoped).toContain(
      '@keyframes ab_sheet_movement { from { color:#fff; } 50.5%, to { fill:#abc123; mask:url(#ab_sheet_grad); } }'
    );
    expect(scoped).toContain(
      'animation: 300ms ease-in ab_sheet_movement; --note:{animation: movement}; content:"@keyframes movement { }";'
    );
    expect(scoped).toContain('data-copy="url(#grad)" fill="#fff" stroke="url(#ab_sheet_grad)"');
    expect(scoped).toContain(
      'style="animation-name:ab_sheet_movement; --raw:{animation: movement; color:#abc123}; color:#abc123; content:\'url(#grad)\'"'
    );
    expect(scoped).toContain('id="ab_sheet_abc123" data-orig-id="abc123" fill="#abc123"');
    expect(inspectSvgContent(scoped).capabilities.animationCount).toBe(1);
  });

  test('decodes XML references in style selectors and URLs before matching the declared ID', () => {
    const input = svg(
      '<style>&#35;&#x61; {fill:url(&quot;#&#97;&quot;); content:"&lt;literal&gt;";}</style><rect id="&#97;"/>'
    );
    const scoped = sanitizeAndScopeSvg(input, 'entity');
    expect(scoped).toContain('#ab_entity_a {fill:url("#ab_entity_a"); content:"&lt;literal>";}');
    expect(inspectSvgContent(scoped).layers[0].id).toBe('a');
  });
});

describe('T13 inline declaration boundaries', () => {
  test.each(['clear', 'inline', 'none'] as const)(
    'isolates all top-level display spellings when patching %s',
    (display) => {
      const groups = String.raw`--theme:{fg:red;display:none;bg:white}; --block:[foo;bar:display]; --mix:paint([x:y;z], {inner:&quot;a;b:c&quot;});`;
      const values = String.raw`background:url(&quot;a;b:c&quot;); --escaped:one\;two\:three; content:&quot;escaped \&quot;;: quote&quot;;`;
      const source = svg(
        '<g id="hero" display="none" style="' +
          groups +
          ' ' +
          values +
          String.raw` /* ; : */ d\69splay /* ;: */: block; DISPLAY:none!important; \64 isplay:inline; color:red"/>`
      );
      const edited = patchSvgLayer(source, 'hero', { display });
      expect(edited).toContain(groups);
      expect(edited).toContain(values);
      expect(edited).toContain('color:red');
      expect(edited).not.toMatch(/d\\69splay|\\64 isplay|DISPLAY:none|display:\s*block/);
      if (display === 'clear') expect(edited).not.toContain(' display=');
      else expect(edited).toContain(' display="' + display + '"');
      expect(inspectSvgContent(edited).layers[0].id).toBe('hero');
    }
  );

  test('leaves other declarations and unchanged style attributes byte-for-byte', () => {
    const source =
      '<svg><g id="hero" display="none" style=\'  --theme:{display:none}; dis/**/play: grid; color:&#114;ed;  \'/></svg>';
    expect(patchSvgLayer(source, 'hero', { display: 'clear' })).toBe(
      source.replace(' display="none"', '')
    );
  });

  test('drops the style attribute when display is the only declaration', () => {
    const source = '<svg><g id="hero" display="none" style=" /* note */ Display: none;  "/></svg>';
    expect(patchSvgLayer(source, 'hero', { display: 'clear' })).toBe('<svg><g id="hero"/></svg>');
  });
});
