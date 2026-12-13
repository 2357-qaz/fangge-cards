// The existing native controls own their labels, focus and events. A single
// React root only adds the upstream canvases to currently visible controls.
import { useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { GlassLens } from 'liquid-glass/glass-lens';
import { GlassLayer } from 'liquid-glass/glass-layer';
import { getGlassEngine } from 'liquid-glass/engine';

const clear = {
  outlineColor:'#714728', outlineAlpha:0.17,
  borderColor:'#fff', borderAlpha:0.75, shadow:0.8,
  dark:{tintColor:'#332e28', tint:0.74, outlineColor:'#000', borderAlpha:0.21}
};

function Surface({host}) {
  // Portals append. The layer belongs before the pre-existing label.
  useLayoutEffect(() => {
    const canvas = host.querySelector(':scope > canvas');
    if (canvas) host.prepend(canvas);
  }, [host]);
  if (host.matches('.choices')) return <GlassLens value={host.dataset.selection} orientation="horizontal" />;
  // A modal sits in the browser's top layer. Keep its glass separate from
  // the controls behind it even when their viewport rectangles overlap.
  const modal = !!host.closest('dialog');
  if (host.matches('.primary')) return <GlassLayer material="tinted" swell={!modal} pull={false} />;
  return <GlassLayer tint={0.56} optics={clear} swell={!modal} pull={false} backdrop={modal ? 'dialog' : 'body'} />;
}

function enhance() {
  if (!window.matchMedia || !window.WebGL2RenderingContext || !window.IntersectionObserver || !window.ResizeObserver ||
      !window.CanvasRenderingContext2D?.prototype.roundRect || !Element.prototype.animate) return;
  const simple = matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)');
  const panel = document.querySelector('#panel');
  const keys = new WeakMap();
  let root, count = 0;
  function render() {
    if (simple.matches) {
      root?.unmount();
      root = null;
      return;
    }
    if (!root) {
      // Some privacy settings throw instead of returning a null context.
      try { if (!getGlassEngine()) return; }
      catch { return; }
      root = createRoot(document.createDocumentFragment());
    }
    const hosts = document.querySelectorAll('#app > section:not([hidden]) [data-glass-host], #panel[open] [data-glass-host]');
    root.render(Array.from(hosts, host => {
      if (!keys.has(host)) keys.set(host, ++count);
      return createPortal(<Surface host={host} />, host, String(keys.get(host)));
    }));
  }
  // Watch only screen/dialog changes and the chosen option, never study data.
  const observer = new MutationObserver(render);
  for (const screen of document.querySelectorAll('#app > section')) {
    observer.observe(screen, {attributeFilter:['hidden']});
  }
  observer.observe(document.querySelector('#modes'), {attributeFilter:['data-selection']});
  observer.observe(panel, {attributeFilter:['open']});
  observer.observe(document.querySelector('#panelBody'), {childList:true});
  simple.addEventListener('change', render);
  render();
}

enhance();
