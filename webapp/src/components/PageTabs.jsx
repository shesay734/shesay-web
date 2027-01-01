import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

// ui_common.dart AppPageTabs, floating as the forum's header: names 13 px
// apart over a grey line, one purple line that slides under the open one.
// Scrolling down takes the bar away, scrolling up brings it back.
export function PageTabs({ tabs, value, onChange }) {
  const bar = useRef(null);
  const place = useRef(null); // where the bar sits on the page
  const [line, setLine] = useState(null);
  const measure = () => {
    const on = bar.current?.querySelector('.on');
    if (on) setLine({ left: on.offsetLeft, width: on.offsetWidth });
  };
  useLayoutEffect(measure, [value, tabs.map(x => x.label).join('|')]);
  useEffect(() => {
    document.fonts?.ready.then(measure);
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, []);
  useEffect(() => {
    const on = bar.current?.querySelector('.on');
    if (on) bar.current.scrollTo({ left: on.offsetLeft - (bar.current.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [value]);
  useEffect(() => {
    let last = scrollY, away = 0;
    const move = () => {
      const node = bar.current, by = scrollY - last;
      last = scrollY;
      if (!node) return;
      // At its own place under the header it stays where it is.
      const stuck = place.current.getBoundingClientRect().top < parseFloat(getComputedStyle(node).top);
      away = stuck ? Math.max(0, Math.min(node.offsetHeight, away + by)) : 0;
      node.style.transform = away ? `translateY(${-away}px)` : '';
    };
    addEventListener('scroll', move, { passive: true });
    return () => removeEventListener('scroll', move);
  }, []);
  return (
    <>
      <div ref={place} />
      <nav class="tabs floating" ref={bar}>
        {tabs.map(x => <button key={x.id} class={x.id === value ? 'on' : ''} onClick={() => onChange(x.id)}>{x.label}</button>)}
        {line && <span class="tabs-line" style={{ width: `${line.width}px`, transform: `translateX(${line.left}px)` }} />}
      </nav>
    </>
  );
}
