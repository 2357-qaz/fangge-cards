// Native controls own the values, focus and events. One React root manages
// the upstream layers, keeping each lens alive between selection changes.
import { useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { GlassLens } from 'liquid-glass/glass-lens';
import { GlassLayer } from 'liquid-glass/glass-layer';
import { getGlassEngine } from 'liquid-glass/engine';

const clear = {
  outlineColor:'#684828', outlineAlpha:0.15,
  borderColor:'#fff', borderAlpha:0.85, shadow:0.66,
  dark:{tintColor:'#39332c', tint:0.8, outlineColor:'#000', borderAlpha:0.21}
};

function Surface({host}) {
  useLayoutEffect(() => {
    const canvas = host.querySelector(':scope > canvas');
    if (canvas) host.prepend(canvas);
  }, [host]);
  if (host.matches('.choices')) return <GlassLens value={host.dataset.selection} orientation="horizontal" />;
  // GlassSearch's layer driver animates the real controls in the deck bar.
  // Keep the same surface as the droplets separate or return to the field.
  if (host.hasAttribute('data-droplet')) return <GlassLayer material="clear" tint={0.72}
    optics={clear} swell={false} pull={false} droplet={host.dataset.droplet} />;
  const field = host.matches('.field');
  // Keep the old page visible, but exclude its controls from the liquid
  // bridges between interactive buttons on the new page.
  const pressable = !field && !host.closest('[data-leaving]');
  const modal = !!host.closest('dialog');
  const tinted = host.matches('.primary, .alternatives button, .danger');
  return <GlassLayer material={tinted ? 'tinted' : 'clear'}
    tint={field ? 0.72 : 0.56} optics={tinted ? undefined : clear}
    swell={pressable} pull={pressable && !modal} backdrop={modal ? 'dialog' : 'body'} />;
}

function enhance() {
  if (!window.matchMedia || !window.WebGL2RenderingContext || !window.IntersectionObserver || !window.ResizeObserver ||
      !window.CanvasRenderingContext2D?.prototype.roundRect || !Element.prototype.animate) return;
  const simple = matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)');
  const keys = new WeakMap();
  let root, count = 0;
  function render() {
    if (simple.matches) {
      root?.unmount();
      root = null;
      return;
    }
    if (!root) {
      try { if (!getGlassEngine()) return; }
      catch { return; }
      root = createRoot(document.createDocumentFragment());
    }
    const hosts = document.querySelectorAll('#app > :is(:not([hidden]),[data-leaving]) [data-glass-host], #panel[open] [data-glass-host]');
    root.render(Array.from(hosts, host => {
      if (!keys.has(host)) keys.set(host, ++count);
      return createPortal(<Surface host={host} />, host, String(keys.get(host)));
    }));
  }
  // Observe direct page replacements, not the canvas or progress mutations.
  // Highlights can change without replacing a screen (tabs, mode, notebook).
  const observer = new MutationObserver(render);
  for (const screen of document.querySelectorAll('#app > *')) {
    observer.observe(screen, {attributeFilter:['hidden','data-leaving']});
  }
  for (const group of document.querySelectorAll('#tabs, #modes')) {
    observer.observe(group, {attributeFilter:['data-selection']});
  }
  // Pagination and searches can add/remove buttons deep inside a list.
  // Never resubscribe in response to a canvas mounted by React itself.
  const changes = new MutationObserver(records => {
    const hasHost = n => n.nodeType === 1 && (n.matches('[data-glass-host]') || n.querySelector('[data-glass-host]'));
    if (records.some(r => r.type === 'attributes' ||
        [...r.addedNodes,...r.removedNodes].some(hasHost))) render();
  });
  for (const body of document.querySelectorAll('#books, #pageBody, #panelBody')) {
    changes.observe(body, {childList:true, subtree:true, attributeFilter:['data-selection']});
  }
  observer.observe(document.querySelector('#deckBar'), {attributeFilter:['data-droplet']});
  observer.observe(document.querySelector('#panel'), {attributeFilter:['open']});
  simple.addEventListener('change', render);
  render();
}

enhance();
