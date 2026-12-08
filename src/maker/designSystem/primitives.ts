import tokens from './tokens.json';

function declarations(prefix: string, values: Record<string, string | number>): string {
  return Object.entries(values)
    .map(([name, value]) => {
      const property = name.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
      return '--mk-' + prefix + property + ':' + value + ';';
    })
    .join('');
}

function themeDeclarations(theme: 'dark' | 'light'): string {
  return (
    declarations('', tokens.surfaces[theme]) +
    Object.entries(tokens.palette)
      .map(([family, colors]) => declarations(family + '-', colors[theme]))
      .join('')
  );
}

export function buildDesignSystemCss(): string {
  const { fontUi, fontMono, sizes, weights } = tokens.typography;
  const shared =
    declarations('', { fontUi, fontMono }) +
    declarations('text-', sizes) +
    declarations('weight-', weights) +
    declarations('radius-', tokens.radii) +
    declarations('space-', tokens.spacing) +
    declarations('z-', tokens.zIndex);
  return `
:root{${shared}${themeDeclarations('dark')}}
:root[data-theme="light"]{${themeDeclarations('light')}}
.mk-btn,.mk-icon-btn,.mk-pill,.mk-badge,.mk-panel,.mk-popover,.mk-empty{
  box-sizing:border-box;font-family:var(--mk-font-ui);font-size:var(--mk-text-base);color:var(--mk-ink-primary);
}
.mk-btn,.mk-icon-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:var(--mk-space-sm);
  min-block-size:32px;padding:0 var(--mk-space-lg);border:1px solid var(--mk-hairline);
  border-radius:var(--mk-radius-md);background:var(--mk-card);font-weight:var(--mk-weight-medium);
  line-height:1.2;text-decoration:none;cursor:pointer;
}
.mk-icon-btn{min-inline-size:32px;padding:0;color:var(--mk-ink-secondary);}
.mk-icon-btn>svg,.mk-btn>svg{flex:none;}
.mk-btn:not(:disabled,[aria-disabled="true"]):hover,.mk-icon-btn:not(:disabled,[aria-disabled="true"]):hover{
  color:var(--mk-ink-emphasis);background:var(--mk-raised);border-color:var(--mk-hairline-strong);
}
.mk-btn.mk-btn-primary{
  background:var(--mk-action-bg);color:var(--mk-action-ink);border-color:var(--mk-action-bg);
  font-weight:var(--mk-weight-semibold);
}
.mk-btn.mk-btn-primary:not(:disabled,[aria-disabled="true"]):hover{
  background:var(--mk-ink-emphasis);border-color:var(--mk-ink-emphasis);color:var(--mk-action-ink);
}
.mk-btn:is(:disabled,[aria-disabled="true"]),.mk-icon-btn:is(:disabled,[aria-disabled="true"]){
  opacity:.5;cursor:default;
}
.mk-btn:focus-visible,.mk-icon-btn:focus-visible,.mk-splitter:focus-visible{
  outline:2px solid var(--mk-blue-accent);outline-offset:2px;
}
.mk-pill,.mk-badge{
  display:inline-flex;align-items:center;gap:var(--mk-space-xs);padding:2px var(--mk-space-sm);
  border:1px solid var(--mk-tag-border,var(--mk-hairline));
  background:var(--mk-tag-bg,var(--mk-raised));color:var(--mk-tag-ink,var(--mk-ink-secondary));
  font-size:var(--mk-text-sm);font-weight:var(--mk-weight-medium);line-height:1.35;
}
.mk-pill{border-radius:var(--mk-radius-pill);}
.mk-badge{border-radius:var(--mk-radius-sm);}
${Object.keys(tokens.palette)
  .map(
    (family) =>
      `.mk-pill[data-tone="${family}"],.mk-badge[data-tone="${family}"]{--mk-tag-bg:var(--mk-${family}-bg);--mk-tag-border:var(--mk-${family}-border);--mk-tag-ink:var(--mk-${family}-ink);}`
  )
  .join('\n')}
.mk-panel,.mk-popover{border:1px solid var(--mk-hairline);border-radius:var(--mk-radius-lg);background:var(--mk-card);}
.mk-popover{z-index:var(--mk-z-popover);padding:var(--mk-space-md);border-color:var(--mk-hairline-strong);background:var(--mk-raised);}
.mk-splitter{position:relative;flex:none;inline-size:7px;cursor:col-resize;}
.mk-splitter::before{position:absolute;inset-block:0;inset-inline-start:3px;inline-size:1px;background:var(--mk-hairline);content:"";}
.mk-splitter[aria-orientation="horizontal"]{inline-size:auto;block-size:7px;cursor:row-resize;}
.mk-splitter[aria-orientation="horizontal"]::before{inset-inline:0;inset-block-start:3px;inline-size:auto;block-size:1px;}
.mk-splitter:hover::before,.mk-splitter:focus-visible::before{background:var(--mk-blue-accent);}
.mk-empty{padding:var(--mk-space-xl);color:var(--mk-ink-secondary);text-align:center;line-height:1.5;}
`;
}
