// 圣诞节版，原图标与文字由本地数据排版。运行 node tools/poster/gen_christmas.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';

const local = path => new URL(path, import.meta.url);
import { fileURLToPath } from 'node:url';

// 所有文字、装备和框都由原版模板绘制，圣诞版仅负责底图和节日装饰。
const { title } = JSON.parse(readFileSync(local('exchange.json'), 'utf8'));
const options = { maxBuffer: 20 * 1024 * 1024 };
const template = execFileSync(process.env.PYTHON || 'python3',
  [fileURLToPath(local('gen_halloween.py')), '--christmas-layer'], options);
const width = template.readUInt32BE(16), height = template.readUInt32BE(20);
const image = data => 'data:image/png;base64,' + data.toString('base64');

// Select individual doodles on the original 1024 × 1536 stationery sheet.
// Keep them in the margins so the tier panels never cut through a drawing.
const motifs = {
  hat: [32, 88, 103, 91], tree: [125, 159, 94, 119],
  snowman: [718, 90, 90, 103], candy: [899, 188, 78, 96],
  stocking: [710, 365, 72, 91], cookie: [328, 390, 82, 91],
  gift: [487, 205, 82, 78],
  flake: [193, 36, 43, 44], starlet: [6, 11, 45, 43],
  smiling: [721, 1008, 95, 107], cane: [315, 40, 71, 88],
  pine: [501, 632, 99, 119], cap: [500, 476, 110, 82],
};
function doodle([key, x, y, size, angle = 0]) {
  const [u, v, w, h] = motifs[key];
  const scale = size / Math.max(w, h);
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})">
    <svg x="${-w/2}" y="${-h/2}" width="${w}" height="${h}" viewBox="${u} ${v} ${w} ${h}" overflow="hidden">
      <use xlink:href="#doodles"/>
    </svg></g>`;
}
// The two 66px gaps are anchored to the bottom of the poster, since
// adding an optional item to T1 can push T2 and T3 down together.
const gap1 = height - 1467, gap2 = height - 883;
const background = [
  ['starlet', 43, 49, 48], ['hat', 77, 201, 129], ['flake', 114, 319, 52],
  ['flake', 1524, 88, 73], ['cane', 1520, 254, 128], ['starlet', 1557, 388, 36],
  ['starlet', 479, 320, 36], ['gift', 808, 334, 64], ['flake', 1103, 340, 48],
  ['starlet', 1398, 333, 30],
  ['candy', 33, 501, 81], ['starlet', 42, 666, 37], ['cookie', 33, 828, 77, -12],
  ['stocking', 1566, 588, 79], ['flake', 1562, 803, 52],
  ['flake', 268, gap1-12, 36], ['starlet', 713, gap1-10, 34],
  ['cane', 1187, gap1, 65], ['starlet', 1431, gap1+5, 43],
  ['flake', 30, gap1+98, 51], ['stocking', 38, gap1+259, 78], ['starlet', 36, gap1+466, 41],
  ['pine', 1565, gap1+124, 84], ['starlet', 1559, gap1+321, 41], ['cap', 1567, gap1+477, 70],
  ['starlet', 398, gap2-10, 30], ['flake', 722, gap2-4, 37],
  ['cookie', 1022, gap2, 62, 16], ['starlet', 1290, gap2+7, 33],
  ['smiling', 33, gap2+133, 78], ['flake', 38, gap2+340, 48], ['candy', 31, gap2+534, 77],
  ['starlet', 40, gap2+713, 44], ['flake', 1561, gap2+131, 43], ['gift', 1569, gap2+298, 67, 20],
  ['starlet', 1560, gap2+481, 38], ['stocking', 1569, gap2+650, 78, -17],
  ['pine', 100, height-49, 98], ['starlet', 297, height-39, 45],
  ['cane', 503, height-52, 91], ['flake', 692, height-55, 50],
  ['cookie', 870, height-50, 87, 11], ['starlet', 1561, height-66, 32],
];
const accents = [
  ['tree', 229, 213, 119], ['gift', 298, 248, 58],
  ['snowman', 1375, 138, 109], ['flake', 1312, 93, 38],
];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
    width="${width}" height="${height}">
  <defs>
    <image id="doodles" xlink:href="${image(readFileSync(local('christmas_doodles.png')))}" width="1024" height="1536"/>
    <!-- Match the ivory paper on the inside of the title frame. -->
    <filter id="ivory" color-interpolation-filters="sRGB">
      <feComponentTransfer>
        <feFuncR type="linear" slope="1.008"/>
        <feFuncG type="linear" slope="1.016"/>
        <feFuncB type="linear" slope="1.034"/>
      </feComponentTransfer>
    </filter>
  </defs>
  <rect width="100%" height="100%" fill="#fdf8ee"/>
  ${background.map(doodle).join('')}
  <image xlink:href="${image(template)}" width="${width}" height="${height}"/>
  <g filter="url(#ivory)">${accents.map(doodle).join('')}</g>
  ${doodle(['hat', 1038, height-53, 60])}
</svg>`;
const png = execFileSync('rsvg-convert', ['--format=png'], { ...options, input: svg });
const outDir = process.env.POSTER_OUT_DIR
  ? resolve(process.env.POSTER_OUT_DIR)
  : resolve(dirname(fileURLToPath(import.meta.url)), '../../cache/posters');
mkdirSync(outDir, { recursive: true });
const file = join(outDir, title + '-圣诞节.png');
writeFileSync(file, png);
console.log('saved', file, width, height);
