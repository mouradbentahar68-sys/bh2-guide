// Absolute positions in the user's 2622 × 1206 recording. The MP4 starts at 01:27.300.
// A flash or cooldown change is evidence of a trigger, not a touch-down log.
export const origin = 87.3;
export const keys = {
  passage: ['恰卡纳的通道', 2050, 615, 240, 240],
  rhNull: ['Rh-null', 2050, 900, 240, 240],
  rocket: ['银之幻象', 1760, 905, 240, 240],
  grant: ['狂热满溢', 1782, 644, 194, 194],
  bunny: ['重装大兔', 1579, 728, 194, 194],
  pet: ['使魔', 1490, 932, 194, 194],
};
// Pause just before the observed response, while the requested key is visible.
export const steps = [
  [88.415, 88.70, 'passage', '激活通道'],
  [88.998, 90.47, 'rhNull', '切换 Rh-null'],
  [90.698, 91.29, 'rocket', '银之幻象'],
  [91.598, 91.85, 'grant', '狂热满溢'],
  [91.932, 93.94, 'rocket', '银之幻象'],
  [94.45, 94.56, 'bunny', '召唤重装大兔'],
  [96.667, 96.91, 'pet', '使魔 · 1/3'],
  [97.050, 97.30, 'pet', '使魔 · 2/3'],
  [97.417, 97.45, 'pet', '使魔 · 3/3'],
  [101.65, 106.25, 'rocket', '银之幻象'],
  [106.48, 106.75, 'grant', '狂热满溢'],
  [106.818, 107.39, 'rocket', '银之幻象'],
  [107.935, 110.29, 'rocket', '银之幻象'],
].map(([at, until, key, label]) => ({at, until, key, label, stop: at - 0.18}));

export function timeLabel(t) {
  const ticks = Math.round(t * 10);
  const pad = n => String(n).padStart(2, '0');
  return pad(Math.floor(ticks / 600)) + ':' + pad(Math.floor(ticks / 10) % 60) + '.' + ticks % 10;
}
export function phase(t) {
  if (t < steps[0].at) return '召唤对手';
  if (t >= 110.60) return '最高单击 · 12.41 万京';
  if (t >= 110.29) return '持续伤害';
  if (t >= 97.45 && t < 101.35) return '使魔演出';
  return steps.findLast(step => step.at <= t)?.label ?? '';
}
