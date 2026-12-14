// Adapter for GlassLens only. Share the upstream renderer, leave dragging,
// presses and GlassLayer buttons at their original response speed.
import { getGlassEngine as engineForPage, SPRINGS as original } from 'liquid-glass/engine';
export * from 'liquid-glass/engine';

const speed = Number(document.body.dataset.slideSpeed) || 1;
export const SPRINGS = {
  ...original,
  slide: {...original.slide, omega:original.slide.omega * speed}
};

const spectrum = [
  [0,'#fa8e5d'],[.14,'#ffd68d'],[.27,'#8cead643'],[.40,'#50d5e9'],
  [.53,'#679fff'],[.67,'#b19aff65'],[.81,'#f18ed8'],[1,'#fa8e5d']
];
// The plan buttons stretch this same light along their wider contours.
document.documentElement.style.setProperty('--lens-spectrum',
  spectrum.map(([at,color])=>color+' '+at*100+'%').join(','));

// Draw inside the lens's actual swollen outline. The engine clears this
// canvas between frames and stops drawing altogether when the lens rests.
function paintRim(ctx, shape) {
  if (!shape || shape.strength < 0.015 || !ctx.createConicGradient) return;
  const {cx, cy, hx, hy, radius, width, height, strength} = shape;
  if (Math.min(hx,hy) < 5) return;
  ctx.save();
  ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0);
  const light = ctx.createConicGradient(performance.now() * Math.PI / 690, cx, cy);
  for (const [at,color] of spectrum) light.addColorStop(at,color);
  ctx.strokeStyle = light;
  for (const [inset, size, alpha] of [[2.8, 4.5, .11], [1.65, 1.5, .42]]) {
    ctx.globalAlpha = alpha * strength;
    ctx.lineWidth = size;
    ctx.beginPath();
    ctx.roundRect(cx-hx+inset, cy-hy+inset, (hx-inset)*2, (hy-inset)*2,
      Math.max(0, Math.min(radius,hx,hy)-inset));
    ctx.stroke();
  }
  ctx.restore();
}

export function getGlassEngine() {
  const engine = engineForPage();
  if (!engine) return null;
  return {
    ...engine,
    add(view) {
      const {lens, drawn} = view;
      let shape;
      view.lens = refresh => {
        shape = lens(refresh);
        if (shape?.refraction) shape.refraction.dispersion *= 1.12;
        return shape;
      };
      view.drawn = () => {
        drawn?.();
        paintRim(view.ctx,shape);
      };
      engine.add(view);
    }
  };
}
