// The headings of one text. depth: how many headings each is under; a jump in
// level (## to #####) is one step, as nothing is in between.
export function headingsOf(root) {
  const above = [];
  return [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(node => ({ node, text: node.textContent.trim() })).filter(h => h.text).map(h => {
    const level = +h.node.tagName[1];
    while (above.length && above[above.length - 1] >= level) above.pop();
    above.push(level);
    return { ...h, depth: above.length - 1 };
  });
}

// The headings in reading order, one body line each; a tap goes to the
// heading in the text. Opening and closing slides the text below.
export function TocList({ headings, open }) {
  return (
    <div class={`toc-fold${open ? ' open' : ''}`} inert={!open}>
      <div>
        <nav class="toc">
          {headings.map((h, i) => (
            <button key={i} style={{ paddingLeft: `${16 * h.depth}px` }}
              onClick={() => h.node.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{h.text}</button>
          ))}
        </nav>
      </div>
    </div>
  );
}
