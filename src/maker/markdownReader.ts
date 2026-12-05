export const markdownReaderScript = String.raw`function markdownText(value) {
  // Decode only entity-shaped fragments; all resulting content still uses textContent.
  return String(value || '').replace(/&(?:#[0-9]+|#x[0-9a-f]+|[a-z][a-z0-9]+);/gi, entity => {
    return new DOMParser().parseFromString('<body>' + entity + '</body>','text/html').body.textContent;
  });
}
function markdownNodes(tokens, onRelativeLink) {
  const node = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const fragment = document.createDocumentFragment();
  for (const token of tokens || []) {
    let element;
    const children = () => markdownNodes(token.tokens || [], onRelativeLink);
    if (token.type === 'space' || token.type === 'def') continue;
    if (token.type === 'heading') { element = node('h' + Math.min(6,Math.max(1,token.depth))); element.append(children()); }
    else if (token.type === 'paragraph' || token.type === 'text') {
      element = node(token.type === 'paragraph' ? 'p' : 'span');
      if (token.tokens) element.append(children()); else element.textContent = markdownText(token.text);
    } else if (['strong','em','del'].includes(token.type)) { element = node(token.type); element.append(children()); }
    else if (token.type === 'code') { element = node('pre'); element.append(node('code',token.text)); }
    else if (token.type === 'codespan') element = node('code',markdownText(token.text));
    else if (token.type === 'blockquote') { element = node('blockquote'); element.append(children()); }
    else if (token.type === 'br' || token.type === 'hr') element = node(token.type);
    else if (token.type === 'list') {
      element = node(token.ordered ? 'ol' : 'ul');
      if (token.ordered && Number.isInteger(token.start)) element.start = token.start;
      for (const item of token.items || []) {
        const li = node('li'); if (item.task) li.append(node('span',item.checked ? '[x] ' : '[ ] '));
        li.append(markdownNodes(item.tokens, onRelativeLink)); element.append(li);
      }
    } else if (token.type === 'table') {
      element = node('div',undefined,'doc-table');
      const table = node('table'), head = node('thead'), body = node('tbody'), row = node('tr');
      (token.header || []).forEach(cell => { const th = node('th'); th.append(markdownNodes(cell.tokens, onRelativeLink)); row.append(th); });
      head.append(row); table.append(head,body);
      (token.rows || []).forEach(cells => { const tr = node('tr'); cells.forEach(cell => {
        const td = node('td'); td.append(markdownNodes(cell.tokens, onRelativeLink)); tr.append(td);
      }); body.append(tr); }); element.append(table);
    } else if (token.type === 'link') {
      element = node('a'); element.append(children());
      const href = token.href || '';
      if (/^https?:\/\//i.test(href)) {
        element.href = href; element.target = '_blank'; element.rel = 'noopener noreferrer'; element.referrerPolicy = 'no-referrer';
      } else if (onRelativeLink && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) {
        element.href = '#';
        element.addEventListener('click',event => {
          event.preventDefault();
          onRelativeLink(href);
        });
      } else {
        element = node('span');
        element.append(children());
      }
    } else if (token.type === 'image') element = node('span','[图片：' + markdownText(token.text || token.href) + ']','muted');
    else element = node('span',token.type === 'escape' ? markdownText(token.text) : token.text || token.raw || '');
    fragment.append(element);
  }
  return fragment;
}
`;
