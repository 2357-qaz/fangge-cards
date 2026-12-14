import { drawDom as snapshot } from 'liquid-glass/dom-snapshot';

// Ordinary buttons skip frequently changing text and progress cells when
// sampling their backdrop. The two stills for Sweep need the entire card.
export function drawDom(ctx, root, options) {
  snapshot(ctx, root, {
    ...options,
    skip: el => options.skip(el) && !el.matches('.plan-board, #summary, .stationery, #dailyGrid, #detail')
  });
}
