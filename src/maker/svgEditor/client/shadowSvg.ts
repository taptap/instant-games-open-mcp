const artboardStyles = `
  :host > svg { display: block; width: 100%; height: 100%; overflow: visible }
  :host([data-outline="white"]) > svg { filter: drop-shadow(1px 0 white) drop-shadow(-1px 0 white) drop-shadow(0 1px white) drop-shadow(0 -1px white) }
  :host([data-outline="black"]) > svg { filter: drop-shadow(1px 0 black) drop-shadow(-1px 0 black) drop-shadow(0 1px black) drop-shadow(0 -1px black) }
  [data-layer-selected="true"], [data-qa-highlight="true"] { filter: drop-shadow(0 0 3px #60a5fa) !important }
`;

export function installShadowSvg(host: HTMLElement, content: string): SVGSVGElement | undefined {
  const parsed = new DOMParser().parseFromString(content, 'image/svg+xml');
  const root = parsed.documentElement;
  if (root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg') return;
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = artboardStyles;
  const svg = document.importNode(root, true) as unknown as SVGSVGElement;
  shadow.replaceChildren(style, svg);
  return svg;
}

export function getArtboardSvgRoot(world: HTMLElement, nodeId: string): SVGSVGElement | undefined {
  return (
    world
      .querySelector<HTMLElement>(
        `.artboard[data-node-id="${CSS.escape(nodeId)}"] .artboard-svg-host`
      )
      ?.shadowRoot?.querySelector<SVGSVGElement>('svg') ?? undefined
  );
}
