// Native controls own the values, focus and events. One React root manages
// the upstream layers, keeping each lens alive between selection changes.
import { useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { GlassCounter } from 'liquid-glass/glass-counter';
import { GlassCard } from 'liquid-glass/glass-card';
import { GlassLens } from 'liquid-glass/glass-lens';
import { GlassLayer } from 'liquid-glass/glass-layer';
import { sweepFrom, sweepPage, warmSweep } from 'liquid-glass/glass-sweep';
import { getGlassEngine } from 'liquid-glass/engine';

const clear = {
  outlineColor:'#684828', outlineAlpha:0.15,
  borderColor:'#fff', borderAlpha:0.85, shadow:0.66,
  dark:{tintColor:'#39332c', tint:0.8, outlineColor:'#000', borderAlpha:0.21}
};

// A top-level tintColor overrides both themes. Read --glass-tint from
// the same stylesheet that paints the fallback during a fold.
const card = {
  borderColor:'#684828', borderAlpha:.18, borderWidth:.8,
  dark:{borderColor:'#ffffff', borderAlpha:.14, outlineAlpha:0}
};

// GlassDialog's frosted GlassCard, tinted to match the paper and charcoal
// palettes. The native dialog owns keyboard navigation and modal focus.
const pane = {
  borderColor:'#4d351c', borderAlpha:.1, borderWidth:.3, frostMix:.89,
  frostEdge:1.15, bendDepth:.7, bendCurve:12,
  dark:{tintColor:'#231f1c', borderColor:'#ffffff', borderAlpha:.65, outlineAlpha:0}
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
  // The engine joins nearby buttons in screen coordinates, even across
  // stacking contexts. Exclude both dialogs and departing pages.
  const modal = !!host.closest('dialog');
  const pressable = !field && !modal && !host.closest('[data-leaving]');
  const tinted = host.matches('.primary, .alternatives button, .danger');
  return <GlassLayer material={tinted ? 'tinted' : 'clear'}
    tint={field ? 0.72 : 0.56} optics={tinted ? undefined : clear}
    swell={pressable} pull={pressable} backdrop={modal ? 'dialog' : 'body'} />;
}

function enhance() {
  if (!window.matchMedia || !window.WebGL2RenderingContext || !window.IntersectionObserver || !window.ResizeObserver ||
      !window.CanvasRenderingContext2D?.prototype.roundRect || !Element.prototype.animate) return;
  const simple = matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)');
  const keys = new WeakMap();
  const material = document.getElementById('seriesMaterial');
  const panel = document.getElementById('panel');
  const paneHost = document.getElementById('panelMaterial');
  const wantsCard = () => {
    if (material.hidden || document.querySelector('#books [data-folding]')) return false;
    const height = material.clientHeight;
    return height > 0 && height <= 1024;
  };
  let showingCard = false;
  let root, count = 0, warming;
  // GlassLens UI's Sweep demo · center / ocean. The app has already
  // committed the plan. Only the change of page belongs to the renderer.
  window.FanggePlan.sweep = (control, change) => {
    if (!root || simple.matches) return false;
    const light = !matchMedia('(prefers-color-scheme: dark)').matches;
    return sweepPage({
      ...sweepFrom(control, 'center'),
      colors: ['#2423bf', '#237cff', '#77eaff', '#d3faff'],
      tune: {wave: {
        // Leave distant type and fine grid lines still until the front arrives.
        pull: 0, gatherGlow: .28, travel: 3.9, easeX1: .27,
        strength: light ? .94 : .7, rimStrength: light ? .9 : .7,
        rimWidth: 21, linger: .12, rimFade: 3.5, hairlineLinger: .72
      }},
      work: Promise.resolve(), change
    });
  };
  function render() {
    // Warm only the wave shaders, at idle, while Settings is visible.
    const plan = !simple.matches && document.querySelector('#pageBody #savePlan');
    if (warming && !plan) { warming(); warming = null; }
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
    if (plan && !warming) warming = warmSweep();
    const hosts = document.querySelectorAll('#app > :is(:not([hidden]),[data-leaving]) [data-glass-host]:not(.series-card), #panel[open] [data-glass-host]:not(.panel-glass)');
    // A large collection can have hundreds of closed plan rows.
    const surfaces = Array.from(hosts).filter(host=>!host.closest('details:not([open])')).map(host => {
      if (!keys.has(host)) keys.set(host, ++count);
      return createPortal(<Surface host={host} />, host, String(keys.get(host)));
    });
    // Let CSS frost the same face during a fold or for multi-screen lists.
    // Avoid reallocating a 2x WebGL texture every frame as the rows move.
    showingCard = wantsCard();
    if (showingCard) {
      surfaces.push(createPortal(
        <GlassCard className="series-card" tint={.68} blur={6} optics={card} />, material, 'series'
      ));
    }
    if (panel.open && !panel.hasAttribute('data-resizing')) {
      surfaces.push(createPortal(
        <GlassCard className="panel-glass" tint={.8} blur={12} optics={pane} />, paneHost, 'pane'
      ));
    }
    root.render(surfaces);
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
    changes.observe(body, {childList:true, subtree:true, attributeFilter:['data-selection','data-folding','open']});
  }
  observer.observe(material, {attributeFilter:['hidden']});
  // WebKit can report the previous height when a fold finishes. Reconcile
  // after layout only if the choice of glass or CSS has actually changed.
  new ResizeObserver(() => {
    if (root && showingCard !== wantsCard()) render();
  }).observe(material);
  observer.observe(document.querySelector('#deckBar'), {attributeFilter:['data-droplet']});
  observer.observe(panel, {attributeFilter:['open','data-resizing']});
  simple.addEventListener('change', render);
  render();
}

// The digit drums do not need WebGL. Keep a native number input as the
// single editable value and only mount the reels of open plan rows.
function counters() {
  const page = document.getElementById('pageBody');
  const root = createRoot(document.createDocumentFragment());
  function render() {
    const hosts = page.querySelectorAll('details[open] [data-reel]');
    root.render(Array.from(hosts, host => createPortal(
      <GlassCounter value={Number(host.dataset.reel)} follow locales="zh-CN" />,
      host, host.closest('details').dataset.deck
    )));
  }
  const watch = new MutationObserver(records=>{
    if (records.some(r=>r.target===page || r.type==='attributes')) render();
  });
  watch.observe(page, {childList:true,subtree:true,attributeFilter:['open','data-reel']});
  render();
}

counters();
enhance();
