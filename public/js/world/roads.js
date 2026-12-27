import * as THREE from 'three';
import { MeshBuilder, stripInto, wallInto, boxInto, polygonInto } from './gfx.js';
import { makeFlatMaterial, env } from '../core/materials.js';
import { WATER_LEVEL } from '../core/geo.js';
import { heightAt } from '../core/terrain.js';

const FLAT_MAT = makeFlatMaterial();
// настил чуть выше травы: на склонах газон иначе местами перекрывает асфальт
const ROAD_LIFT = 0.28;
// проезжая часть на 5 см выше тротуара: иначе ленты дерутся в буфере глубины
const CURB = 0.05;
// тропы и пешеходные площади кладём ниже асфальта: иначе «переходы» из OSM
// ложатся светлыми заплатками прямо на проезжую часть
const PATH_DROP = 0.06;

const ROAD_STYLE = {
  highway: { color: 0x303338, y: 0.060, sidewalk: 4.5 },
  street: { color: 0x383c41, y: 0.062, sidewalk: 4.0 },
  service: { color: 0x4b4e51, y: 0.064, sidewalk: 0 },
  pedestrian: { color: 0x6d675c, y: 0.066, sidewalk: 0 },
  foot: { color: 0x7f796d, y: 0.072, sidewalk: 0 },
  steps: { color: 0x7b7468, y: 0.074, sidewalk: 0 },
  dirt: { color: 0x6a6052, y: 0.068, sidewalk: 0 },
  rail: { color: 0x544f49, y: 0.050, sidewalk: 0 },
};

const SIDEWALK = new THREE.Color(0x63625c);
const CONCRETE = new THREE.Color(0x8e8d86);
const RAIL = new THREE.Color(0x9aa0a4);
const ARCH = new THREE.Color(0x938f85);
const GRANITE = new THREE.Color(0x7c4a41);   // облицовка быков у воды, как на фото
// ночная подсветка арок: у Коммунального моста каждый пролёт в своём цвете
const GLOW_COLORS = [0xd8402c, 0xe08a2c, 0x2f6fd0, 0x2fa65a, 0xc2439c, 0xe0c02c];
const envNight = () => env.night;
const GLOW_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false });
const ARCH_SHADE = new THREE.Color(0x7b776e);

const DECK_SLAB = 0.55;  // плита проезжей части
const BEAM_H = 2.1;      // фасадная балка под настилом
const RIB_W = 2.7;       // ширина арки-ребра
const RIB_T = 1.8;       // толщина ребра
const RIB_INSET = 3.1;   // ребро отстоит от кромки настила
const BRIDGE_H = 27;     // высота настила Коммунального моста над водой, м
const OVERPASS_CLEAR = 6.0; // просвет путепровода над пересекаемой дорогой, м

// маска воды из water.js: по ней отличаем мост через реку от путепровода,
// рельеф под водой в heightmap не прорезан, поэтому «провала» не видно
let waterMask = null;
export function setWaterMask(fn) { waterMask = fn; }
const RAMP = 0.3;        // доля длины моста на въездной уклон
const POLE = new THREE.Color(0xb9bdc0);
const LAMP_HEAD = new THREE.Color(0xf3e6c4);

/**
 * Четырёхугольник с гарантированной лицевой стороной: порядок вершин
 * подбирается по знаку тройного произведения, поэтому грань не вывернется.
 */
function face(target, a, b, c, d, nx, ny, nz, color) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - b[0], vy = c[1] - b[1], vz = c[2] - b[2];
  const crx = uy * vz - uz * vy;
  const cry = uz * vx - ux * vz;
  const crz = ux * vy - uy * vx;
  const ok = crx * nx + cry * ny + crz * nz >= 0;
  if (ok) {
    target.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], nx, ny, nz, color);
  } else {
    target.quad(a[0], a[1], a[2], d[0], d[1], d[2], c[0], c[1], c[2], b[0], b[1], b[2], nx, ny, nz, color);
  }
}

/**
 * Кромка вдоль ломаной между двумя отступами от оси (a < b, минус — левая
 * сторона). Тротуары рисуем отдельными полосами сбоку: сплошная лента под
 * проезжей частью давала z-fighting и просвечивала белыми накладками.
 */
function ribbon(target, pts, a, b, yAt, color) {
  const n = pts.length / 2;
  const nrm = (k) => {
    const x = pts[k * 2], z = pts[k * 2 + 1];
    let dx = 0, dz = 0;
    if (k > 0) { dx += x - pts[k * 2 - 2]; dz += z - pts[k * 2 - 1]; }
    if (k < n - 1) { dx += pts[k * 2 + 2] - x; dz += pts[k * 2 + 3] - z; }
    let len = Math.hypot(dx, dz);
    if (len < 1e-6) { dx = 1; dz = 0; len = 1; }
    let scale = 1;
    if (k > 0 && k < n - 1) {
      const ax = x - pts[k * 2 - 2], az = z - pts[k * 2 - 1];
      const bx = pts[k * 2 + 2] - x, bz = pts[k * 2 + 3] - z;
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      const dot = (ax / la) * (bx / lb) + (az / la) * (bz / lb);
      scale = Math.min(1.9, 1 / Math.max(0.5, Math.sqrt((1 + dot) / 2)));
    }
    return [(-dz / len) * scale, (dx / len) * scale];
  };
  for (let i = 0; i < n - 1; i++) {
    const [npx, npz] = nrm(i);
    const [nqx, nqz] = nrm(i + 1);
    const px = pts[i * 2], pz = pts[i * 2 + 1];
    const qx = pts[i * 2 + 2], qz = pts[i * 2 + 3];
    face(target,
      [px + npx * a, yAt(i), pz + npz * a],
      [qx + nqx * a, yAt(i + 1), qz + nqz * a],
      [qx + nqx * b, yAt(i + 1), qz + nqz * b],
      [px + npx * b, yAt(i), pz + npz * b],
      0, 1, 0, color);
  }
}

/** Восьмигранная призма — бык моста: в плане овал, а не коробка. */
function octPrism(target, cx, cz, rx, rz, y0, y1, color, rxTop = rx, rzTop = rz) {
  const bottom = [];
  const top = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    bottom.push([cx + Math.cos(a) * rx, y0, cz + Math.sin(a) * rz]);
    top.push([cx + Math.cos(a) * rxTop, y1, cz + Math.sin(a) * rzTop]);
  }
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const dx = bottom[j][0] - bottom[i][0];
    const dz = bottom[j][2] - bottom[i][2];
    const len = Math.hypot(dx, dz) || 1;
    face(target, bottom[i], top[i], top[j], bottom[j], dz / len, 0, -dx / len, color);
  }
  const ring = new Float64Array(16);
  for (let i = 0; i < 8; i++) {
    ring[i * 2] = top[i][0];
    ring[i * 2 + 1] = top[i][2];
  }
  polygonInto(target, ring, y1, color);
}

/**
 * Бык Коммунального моста: цоколь под водой, тело и карниз, с которого
 * пружинят арки. На фото быки широкие, овальные, с широкой пятой.
 */
function bridgePier(target, px, pz, half, spring, bottom) {
  const across = Math.max(11, half * 1.9);
  const along = Math.max(7.5, half * 1.25);
  const ledge = spring - 1.5;
  octPrism(target, px, pz, along, across, bottom, ledge, ARCH_SHADE);
  // у воды быки облицованы красноватым гранитом — тёмная полоса на фото
  octPrism(target, px, pz, along * 1.02, across * 1.02, bottom + 0.4, bottom + 4.6,
    GRANITE, along * 1.0, across * 1.0);
  octPrism(target, px, pz, along * 0.9, across * 0.94, ledge, ledge + 1.15, ARCH);
  // карниз-полка: от неё визуально начинается арка
  octPrism(target, px, pz, along * 1.02, across * 1.02, ledge + 1.15, ledge + 1.55, CONCRETE, along * 0.86, across * 0.9);
}

/**
 * Арочный пролёт: две тонкие арки-ребра на быках, между ребром и плитой —
 * частые надсводные стойки. На фото стойки короткие в замке и длинные у пят,
 * а балка настила идёт поверх арок сплошной лентой.
 */
function archSpan(target, glow, glowColor, ax, az, bx, bz, half, deckFn, spring, rise) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len, nz = dx / len;
  const slabAt = (t) => deckFn(t) - DECK_SLAB;
  const curve = (t) => spring + rise * Math.sin(Math.PI * t);
  const samples = Math.max(12, Math.round(len / 9));

  for (const sgn of [1, -1]) {
    const outward = [nx * sgn, 0, nz * sgn];
    const c = (half - RIB_INSET) * sgn;
    const inner = (c - RIB_W / 2) * sgn;
    const outer = (c + RIB_W / 2) * sgn;
    const at = (x, z, off, y) => [x + nx * off, y, z + nz * off];

    for (let i = 0; i < samples; i++) {
      const t0 = i / samples;
      const t1 = (i + 1) / samples;
      const x0 = ax + dx * t0, z0 = az + dz * t0;
      const x1 = ax + dx * t1, z1 = az + dz * t1;
      const y0 = curve(t0), y1 = curve(t1);
      // подсветка: узкая полоса по внешней грани ребра, видна только ночью
      if (glow) {
        const go = outer + 0.3 * sgn;
        face(glow,
          at(x0, z0, go, y0 + 0.15), at(x1, z1, go, y1 + 0.15),
          at(x1, z1, go, y1 + RIB_T - 0.15), at(x0, z0, go, y0 + RIB_T - 0.15),
          outward[0], 0, outward[2], glowColor);
      }
      // боковые грани ребра
      face(target,
        at(x0, z0, outer, y0), at(x1, z1, outer, y1),
        at(x1, z1, outer, y1 + RIB_T), at(x0, z0, outer, y0 + RIB_T),
        outward[0], 0, outward[2], ARCH);
      face(target,
        at(x0, z0, inner, y0), at(x1, z1, inner, y1),
        at(x1, z1, inner, y1 + RIB_T), at(x0, z0, inner, y0 + RIB_T),
        -outward[0], 0, -outward[2], ARCH_SHADE);
      // низ и верх ребра
      face(target,
        at(x0, z0, inner, y0), at(x1, z1, inner, y1),
        at(x1, z1, outer, y1), at(x0, z0, outer, y0),
        0, -1, 0, ARCH_SHADE);
      face(target,
        at(x0, z0, inner, y0 + RIB_T), at(x1, z1, inner, y1 + RIB_T),
        at(x1, z1, outer, y1 + RIB_T), at(x0, z0, outer, y0 + RIB_T),
        0, 1, 0, ARCH);
    }

    // надсводные стойки: от верха ребра до плиты настила
    const cols = Math.max(4, Math.round(len / 7.4));
    for (let k = 0; k <= cols; k++) {
      const t = k / cols;
      const x = ax + dx * t, z = az + dz * t;
      const yTop = curve(t) + RIB_T;
      const slab = slabAt(t);
      if (slab - yTop < 0.9) continue;
      const w = 0.75;
      const pts = [at(x, z, inner + w, yTop), at(x, z, outer - w, yTop)];
      const cxp = (pts[0][0] + pts[1][0]) / 2;
      const czp = (pts[0][2] + pts[1][2]) / 2;
      boxInto(target, cxp, (yTop + slab) / 2, czp,
        Math.abs(outer - inner) - w * 2 + 1.0, slab - yTop, w * 2 + 0.6, CONCRETE);
    }
  }

  // поперечные связи в замке: на фото арки стянуты балкой под настилом
  const mid = 0.5;
  const mx = ax + dx * mid, mz = az + dz * mid;
  const yMid = curve(mid) + RIB_T;
  const slabMid = slabAt(mid);
  if (slabMid - yMid > 0.6) {
    boxInto(target, mx, (yMid + slabMid) / 2, mz, 1.2, slabMid - yMid, half * 2 - RIB_INSET, CONCRETE);
  }
}

/** Фонарь на настиле: стойка, кронштейн внутрь и плафон — ритм фото моста. */
function bridgeLamp(target, x, z, nx, nz, half, deck, sgn) {
  const px = x + nx * (half - 0.45) * sgn;
  const pz = z + nz * (half - 0.45) * sgn;
  boxInto(target, px, deck + 4.3, pz, 0.26, 8.6, 0.26, POLE);
  const ax = px - nx * 1.15 * sgn;
  const az = pz - nz * 1.15 * sgn;
  boxInto(target, ax, deck + 8.62, az, 0.5, 0.2, 0.5, POLE);
  boxInto(target, ax - nx * 0.55 * sgn, deck + 8.45, az - nz * 0.55 * sgn, 0.9, 0.22, 0.42, LAMP_HEAD);
}

/** Сглаживание 0..1. */
function smooth01(x) {
  return x * x * (3 - 2 * x);
}

/** Полоса по ломаной с профилем высот: на каждую точку своя отметка. */
function stripProfileInto(target, pts, half, ys, dy, color) {
  const n = pts.length / 2;
  for (let i = 0; i < n - 1; i++) {
    const i0 = i, i1 = i + 1;
    let dx0 = 0, dz0 = 0, dx1 = 0, dz1 = 0;
    if (i > 0) { dx0 += pts[i0 * 2] - pts[i0 * 2 - 2]; dz0 += pts[i0 * 2 + 1] - pts[i0 * 2 - 1]; }
    dx0 += pts[i1 * 2] - pts[i0 * 2]; dz0 += pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
    dx1 += pts[i1 * 2] - pts[i0 * 2]; dz1 += pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
    if (i < n - 2) { dx1 += pts[i1 * 2 + 2] - pts[i1 * 2]; dz1 += pts[i1 * 2 + 3] - pts[i1 * 2 + 1]; }
    const l0 = Math.hypot(dx0, dz0) || 1;
    const l1 = Math.hypot(dx1, dz1) || 1;
    const n0x = -dz0 / l0, n0z = dx0 / l0;
    const n1x = -dz1 / l1, n1z = dx1 / l1;
    face(target,
      [pts[i0 * 2] + n0x * half, ys[i0] + dy, pts[i0 * 2 + 1] + n0z * half],
      [pts[i1 * 2] + n1x * half, ys[i1] + dy, pts[i1 * 2 + 1] + n1z * half],
      [pts[i1 * 2] - n1x * half, ys[i1] + dy, pts[i1 * 2 + 1] - n1z * half],
      [pts[i0 * 2] - n0x * half, ys[i0] + dy, pts[i0 * 2 + 1] - n0z * half],
      0, 1, 0, color);
  }
}

function bridgeRing(pts, half) {
  const n = pts.length / 2;
  const left = [], right = [];
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2], z = pts[i * 2 + 1];
    let dx = 0, dz = 0;
    if (i > 0) { dx += x - pts[i * 2 - 2]; dz += z - pts[i * 2 - 1]; }
    if (i < n - 1) { dx += pts[i * 2 + 2] - x; dz += pts[i * 2 + 3] - z; }
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len, nz = dx / len;
    left.push(x + nx * half, z + nz * half);
    right.push(x - nx * half, z - nz * half);
  }
  const ring = new Float64Array(left.length + right.length);
  for (let i = 0; i < left.length; i += 2) {
    ring[i] = left[i];
    ring[i + 1] = left[i + 1];
  }
  for (let i = right.length - 2, k = left.length; i >= 0; i -= 2, k += 2) {
    ring[k] = right[i];
    ring[k + 1] = right[i + 1];
  }
  return ring;
}

/**
 * Индекс проезжих частей: нужен, чтобы опоры мостов и путепроводов не
 * вставали на полосы дорог, которые проходят под ними.
 */
function buildRoadIndex(list, ox, oz) {
  const CELL = 40;
  const grid = new Map();
  const keyOf = (pts, n, group, widthDm) => {
    const qx = (v) => Math.round(v / 2) * 2;
    const pA = `${qx(pts[0])},${qx(pts[1])}`;
    const pB = `${qx(pts[(n - 1) * 2])},${qx(pts[(n - 1) * 2 + 1])}`;
    return `${group}|${Math.round(widthDm / 4)}|${pA < pB ? pA + pB : pB + pA}`;
  };
  for (let ri = 0; ri < list.length; ri++) {
    const [flat, group, , , widthDm] = list[ri];
    const n = flat.length / 2;
    if (n < 2) continue;
    const half = Math.max(1.0, widthDm / 20);
    const pts = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
      pts[i * 2] = flat[i * 2] / 10 + ox;
      pts[i * 2 + 1] = flat[i * 2 + 1] / 10 + oz;
    }
    const key = keyOf(pts, n, group, widthDm);
    for (let i = 0; i < n - 1; i++) {
      const rec = {
        key, half,
        x1: pts[i * 2], z1: pts[i * 2 + 1],
        x2: pts[i * 2 + 2], z2: pts[i * 2 + 3],
      };
      const xa = Math.floor((Math.min(rec.x1, rec.x2) - half) / CELL);
      const xb = Math.floor((Math.max(rec.x1, rec.x2) + half) / CELL);
      const za = Math.floor((Math.min(rec.z1, rec.z2) - half) / CELL);
      const zb = Math.floor((Math.max(rec.z1, rec.z2) + half) / CELL);
      for (let x = xa; x <= xb; x++) {
        for (let z = za; z <= zb; z++) {
          const k = `${x},${z}`;
          let arr = grid.get(k);
          if (!arr) grid.set(k, (arr = []));
          arr.push(rec);
        }
      }
    }
  }
  return {
    /** Ширина проезжей части под точкой (0 — дороги нет). */
    halfAt(x, z, skipKey) {
      const arr = grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
      if (!arr) return 0;
      let best = 0;
      for (let i = 0; i < arr.length; i++) {
        const s = arr[i];
        if (s.key === skipKey) continue;
        const dx = s.x2 - s.x1, dz = s.z2 - s.z1;
        const len2 = dx * dx + dz * dz || 1;
        let t = ((x - s.x1) * dx + (z - s.z1) * dz) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = s.x1 + dx * t, pz = s.z1 + dz * t;
        if (Math.hypot(x - px, z - pz) <= s.half && s.half > best) best = s.half;
      }
      return best;
    },
  };
}

export function buildRoads(list, ox, oz, names) {
  const mb = new MeshBuilder();
  // мосты живут отдельным мешем: их настил держим на уровне берега, а не рельефа
  const bm = new MeshBuilder();
  const gm = new MeshBuilder();
  const glowColor = new THREE.Color();
  const bridges = [];
  const segments = [];
  const roadIndex = buildRoadIndex(list, ox, oz);
  const color = new THREE.Color();
  // в данных одна и та же линия идёт по 3-5 раз (двусторонние и составные ways):
  // без отсева ленты ложатся друг на друга и дерутся в буфере глубины
  const seen = new Set();

  for (let ri = 0; ri < list.length; ri++) {
    const [flat, group, flags, nameIdx, widthDm] = list[ri];
    let n = flat.length / 2;
    if (n < 2) continue;
    const style = ROAD_STYLE[group] || ROAD_STYLE.street;
    let pts = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
      pts[i * 2] = flat[i * 2] / 10 + ox;
      pts[i * 2 + 1] = flat[i * 2 + 1] / 10 + oz;
    }
    const half = Math.max(1.0, widthDm / 20);
    const isBridge = (flags & 1) !== 0;

    // OSM иногда режет мост на куски, и часть проезжей части приходит без
    // bridge=yes. Такая лента ложится прямо на воду, а сверху висит настил —
    // сбоку это читается как «мост стоит на дороге». Оставляем только мост
    if (!isBridge && waterMask) {
      let wet = 0;
      let all = 0;
      for (let i = 0; i < n - 1; i++) {
        const seg = Math.hypot(pts[i * 2 + 2] - pts[i * 2], pts[i * 2 + 3] - pts[i * 2 + 1]);
        all += seg;
        if (waterMask((pts[i * 2] + pts[i * 2 + 2]) / 2, (pts[i * 2 + 1] + pts[i * 2 + 3]) / 2)) wet += seg;
      }
      if (all > 40 && wet > all * 0.5) continue;
    }

    const qx = (v) => Math.round(v / 2) * 2;
    const pA = `${qx(pts[0])},${qx(pts[1])}`;
    const pB = `${qx(pts[(n - 1) * 2])},${qx(pts[(n - 1) * 2 + 1])}`;
    const wayKey = `${group}|${Math.round(widthDm / 4)}|${pA < pB ? pA + pB : pB + pA}`;
    if (seen.has(wayKey)) continue;
    seen.add(wayKey);

    // ось длинного моста разбиваем с шагом ~10 м: у ОСМ-линии часто всего две
    // точки, и профиль настила не успевает подняться к середине реки
    if (isBridge) {
      let totalLen = 0;
      for (let i = 1; i < n; i++) {
        totalLen += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
      }
      if (totalLen > 140 && n < 40) {
        const count = Math.max(2, Math.round(totalLen / 10) + 1);
        const rp = new Float64Array(count * 2);
        for (let k = 0; k < count; k++) {
          const d = (totalLen * k) / (count - 1);
          let acc = 0;
          for (let i = 1; i < n; i++) {
            const ax = pts[i * 2 - 2], az = pts[i * 2 - 1];
            const bx = pts[i * 2], bz = pts[i * 2 + 1];
            const seg = Math.hypot(bx - ax, bz - az);
            if (acc + seg >= d || i === n - 1) {
              const t = seg ? Math.min(1, (d - acc) / seg) : 0;
              rp[k * 2] = ax + (bx - ax) * t;
              rp[k * 2 + 1] = az + (bz - az) * t;
              break;
            }
            acc += seg;
          }
        }
        pts = rp;
        n = count;
      }
    }

    // профиль настила: у берегов мост садится на землю, к середине поднимается
    // до проектной высоты (у Коммунального — 27 м над водой)
    const cum = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      cum[i] = cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
    }
    const total = cum[n - 1];
    // мост через воду узнаём по провалу рельефа между берегами: короткие
    // мостики через протоку иначе оставались лежать прямо на воде
    let waterY = Infinity;
    for (let i = 0; i < n; i++) waterY = Math.min(waterY, heightAt(pts[i * 2], pts[i * 2 + 1]));
    for (let i = 0; i < n - 1; i++) {
      waterY = Math.min(waterY, heightAt(
        (pts[i * 2] + pts[i * 2 + 2]) / 2,
        (pts[i * 2 + 1] + pts[i * 2 + 3]) / 2,
      ));
    }
    const terrEnd = Math.max(
      heightAt(pts[0], pts[1]),
      heightAt(pts[(n - 1) * 2], pts[(n - 1) * 2 + 1]),
    );
    let waterSpan = 0;
    if (isBridge && waterMask) {
      for (let i = 0; i < n - 1; i++) {
        if (waterMask((pts[i * 2] + pts[i * 2 + 2]) / 2, (pts[i * 2 + 1] + pts[i * 2 + 3]) / 2)) {
          waterSpan += cum[i + 1] - cum[i];
        }
      }
    }
    const overWater = isBridge
      && ((terrEnd - waterY) > 3.5 || waterSpan > Math.min(30, total * 0.2));
    // путепровод — мост над чужой дорогой. Раньше такие мосты считались
    // «длинными» и получали арочные быки: огромная опора вставала ровно
    // посреди пересекаемой улицы, а настил лежал на её асфальте
    const midI = Math.max(1, (n - 1) >> 1);
    const underHalf = isBridge
      ? roadIndex.halfAt(pts[midI * 2], pts[midI * 2 + 1], wayKey)
      : 0;
    const overpass = isBridge && !overWater && underHalf > 0;
    const longBridge = isBridge && (overWater || overpass || total > 140);
    // над водой держим проектную высоту, над дорогой — просвет путепровода,
    // на суше без пересечений настил идёт по рельефу
    const liftH = overWater
      ? (total > 140 ? BRIDGE_H : Math.max(9, Math.min(BRIDGE_H, total * 0.22)))
      : (overpass ? OVERPASS_CLEAR : 0);

    const ys = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      ys[i] = heightAt(pts[i * 2], pts[i * 2 + 1]) + style.y + ROAD_LIFT;
    }
    if (longBridge) {
      const goal = waterY + liftH;
      // над водой настил держим на проектной высоте, а поднимаем только на
      // берегах: «горб» по середине пролёта оставлял у берегов настил в воде
      const wet = waterY + 8;
      let dWet0 = Infinity;
      let dWet1 = -Infinity;
      for (let i = 0; i < n; i++) {
        if (ys[i] - style.y - ROAD_LIFT < wet) {
          dWet0 = Math.min(dWet0, cum[i]);
          dWet1 = Math.max(dWet1, cum[i]);
        }
      }
      const span = (dWet0 === Infinity) ? total * RAMP : Math.max(0, dWet0);
      const tail = (dWet1 === -Infinity) ? total * RAMP : Math.max(0, total - dWet1);
      // если way обрывается прямо над водой (мост порезан на куски), вниз не
      // спускаемся: иначе настил ныряет в реку на стыке участков
      const wetStart = ys[0] - style.y - ROAD_LIFT < wet;
      const wetEnd = ys[n - 1] - style.y - ROAD_LIFT < wet;
      const rampTop = overpass ? Math.min(34, total * 0.34) : 0;
      const rampIn = wetStart ? 0 : (overpass ? rampTop : Math.max(35, Math.min(span, 160)));
      const rampOut = wetEnd ? 0 : (overpass ? rampTop : Math.max(35, Math.min(tail, 160)));
      for (let i = 0; i < n; i++) {
        const d = cum[i];
        const hump = d < rampIn
          ? smooth01(d / rampIn)
          : (d > total - rampOut ? smooth01((total - d) / rampOut) : 1);
        ys[i] += Math.max(0, goal - ys[i]) * hump;
      }
    }

    const target = isBridge ? bm : mb;
    const yAt = isBridge ? (i) => ys[i] : () => style.y + ROAD_LIFT;
    if (style.sidewalk > 0) {
      ribbon(target, pts, half, half + style.sidewalk, yAt, SIDEWALK);
      ribbon(target, pts, -half - style.sidewalk, -half, yAt, SIDEWALK);
    }
    color.setHex(style.color);
    const roadway = style.sidewalk > 0;
    const lift = ROAD_LIFT + (roadway ? CURB : -PATH_DROP);
    if (isBridge) stripProfileInto(target, pts, half, ys, CURB, color);
    else stripInto(target, pts, half, style.y + lift, color);

    if (isBridge) {
      // фасадная балка, перила и карниз идут по профилю настила
      for (let i = 0; i < n - 1; i++) {
        const ax = pts[i * 2], az = pts[i * 2 + 1];
        const bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
        const ya = ys[i], yb = ys[i + 1];
        const dx = bx - ax, dz = bz - az;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len, nz = dx / len;
        for (const sgn of [1, -1]) {
          const offx = nx * half * sgn, offz = nz * half * sgn;
          // фасадная балка
          face(bm,
            [ax + offx, ya, az + offz], [bx + offx, yb, bz + offz],
            [bx + offx, yb - BEAM_H, bz + offz], [ax + offx, ya - BEAM_H, az + offz],
            nx * sgn, 0, nz * sgn, CONCRETE);
          // парапет: бетонный бортик снизу, металлические перила сверху
          face(bm,
            [ax + offx, ya + 0.46, az + offz], [bx + offx, yb + 0.46, bz + offz],
            [bx + offx, yb, bz + offz], [ax + offx, ya, az + offz],
            -nx * sgn, 0, -nz * sgn, SIDEWALK);
          // верхняя труба перил
          face(bm,
            [ax + offx, ya + 1.06, az + offz], [bx + offx, yb + 1.06, bz + offz],
            [bx + offx, yb + 0.92, bz + offz], [ax + offx, ya + 0.92, az + offz],
            -nx * sgn, 0, -nz * sgn, RAIL);
          // средняя тяга
          face(bm,
            [ax + offx, ya + 0.78, az + offz], [bx + offx, yb + 0.78, bz + offz],
            [bx + offx, yb + 0.70, bz + offz], [ax + offx, ya + 0.70, az + offz],
            -nx * sgn, 0, -nz * sgn, RAIL);
          // карниз-полка под балкой
          const lip = nx * 0.45 * sgn, lipz = nz * 0.45 * sgn;
          face(bm,
            [ax + offx, ya - BEAM_H, az + offz], [bx + offx, yb - BEAM_H, bz + offz],
            [bx + offx + lip, yb - BEAM_H + 0.3, bz + offz + lipz],
            [ax + offx + lip, ya - BEAM_H + 0.3, az + offz + lipz],
            -nx * sgn, -0.7, -nz * sgn, ARCH_SHADE);
          // стойки перил
          const posts = Math.floor(len / 3.2);
          for (let k = 0; k <= posts; k++) {
            const t = posts ? k / posts : 0;
            const px = ax + dx * t + offx, pz = az + dz * t + offz;
            const py = ya + (yb - ya) * t;
            boxInto(bm, px, py + 0.76, pz, 0.12, 0.62, 0.12, RAIL);
          }
        }
      }

      const deckAtDist = (d) => {
        if (d <= 0) return ys[0];
        for (let i = 1; i < n; i++) {
          if (cum[i] >= d) {
            const span = cum[i] - cum[i - 1] || 1;
            return ys[i - 1] + (ys[i] - ys[i - 1]) * ((d - cum[i - 1]) / span);
          }
        }
        return ys[n - 1];
      };
      const ptAt = (dist) => {
        for (let i = 1; i < n; i++) {
          if (cum[i] >= dist) {
            const span = cum[i] - cum[i - 1] || 1;
            const t = (dist - cum[i - 1]) / span;
            return [
              pts[i * 2 - 2] + (pts[i * 2] - pts[i * 2 - 2]) * t,
              pts[i * 2 - 1] + (pts[i * 2 + 1] - pts[i * 2 - 1]) * t,
            ];
          }
        }
        return [pts[(n - 1) * 2], pts[(n - 1) * 2 + 1]];
      };

      const foot = waterY + WATER_LEVEL - 3;
      if (overWater) {
        // пять арочных пролётов Коммунального моста по 158 м (Википедия)
        const spans = Math.min(6, Math.max(2, Math.round(total / 158)));
        const spring = waterY + 5.2;
        const cut = [0];
        const step = total / spans;
        let next = step;
        for (let i = 1; i < n; i++) {
          if (cum[i] >= next && i < n - 1) {
            cut.push(cum[i]);
            next += step;
          }
        }
        cut.push(total);

        for (let k = 0; k < cut.length - 1; k++) {
          const [ax, az] = ptAt(cut[k]);
          const [bx, bz] = ptAt(cut[k + 1]);
          const d0 = cut[k], d1 = cut[k + 1];
          let lowest = Infinity;
          for (let q = 0; q <= 6; q++) {
            lowest = Math.min(lowest, deckAtDist(d0 + (d1 - d0) * (q / 6)));
          }
          const rise = Math.max(3.0, lowest - DECK_SLAB - BEAM_H - spring - 1.1);
          glowColor.setHex(GLOW_COLORS[k % GLOW_COLORS.length]);
          archSpan(bm, gm, glowColor, ax, az, bx, bz, half,
            (t) => deckAtDist(d0 + (d1 - d0) * t), spring, rise);
        }
        for (let k = 0; k < cut.length; k++) {
          const [px, pz] = ptAt(cut[k]);
          // бык не должен встать на дорогу под мостом: сдвигаем его вдоль оси
          let sx = px, sz = pz;
          if (k > 0 && k < cut.length - 1) {
            const [qx, qz] = ptAt(Math.min(total, cut[k] + 1));
            const [rx, rz] = ptAt(Math.max(0, cut[k] - 1));
            let ax = qx - rx, az = qz - rz;
            const al = Math.hypot(ax, az) || 1;
            ax /= al; az /= al;
            for (const off of [0, 14, -14, 28, -28, 42, -42]) {
              const tx = px + ax * off, tz = pz + az * off;
              if (roadIndex.halfAt(tx, tz, wayKey) === 0) { sx = tx; sz = tz; break; }
            }
          }
          const bottom = Math.min(foot, heightAt(sx, sz) - 4);
          bridgePier(bm, sx, sz, half, spring, bottom);
        }
        // устои на берегах: широкие откосы, в них упирается настил
        for (const k of [0, cut.length - 1]) {
          const [px, pz] = ptAt(cut[k]);
          const bottom = heightAt(px, pz) - 3;
          octPrism(bm, px, pz, Math.max(11, half * 1.6), Math.max(13, half * 2.1),
            bottom, deckAtDist(cut[k]) - BEAM_H, ARCH_SHADE);
        }
        // фонари по кромкам настила: на фото это главный вертикальный ритм
        const LAMP_STEP = 28;
        for (let i = 0; i < n - 1; i++) {
          const ax = pts[i * 2], az = pts[i * 2 + 1];
          const bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
          const seglen = Math.hypot(bx - ax, bz - az) || 1;
          const nx = -(bz - az) / seglen, nz = (bx - ax) / seglen;
          let d = LAMP_STEP;
          for (; d <= seglen; d += LAMP_STEP) {
            const t = d / seglen;
            const lx = ax + (bx - ax) * t, lz = az + (bz - az) * t;
            const ly = ys[i] + (ys[i + 1] - ys[i]) * t;
            bridgeLamp(bm, lx, lz, nx, nz, half + style.sidewalk * 0.4, ly, 1);
            bridgeLamp(bm, lx, lz, nx, nz, half + style.sidewalk * 0.4, ly, -1);
          }
        }
      } else {
        // обычный мост или путепровод: частые узкие стойки. Ставим их только
        // там, где под настилом нет чужой проезжей части, — иначе опора
        // перекрывает полосы пересекаемой дороги
        const PIER_STEP = 26;
        let acc = PIER_STEP * 0.5;
        for (let i = 0; i < n - 1; i++) {
          const ax = pts[i * 2], az = pts[i * 2 + 1];
          const bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
          acc += Math.hypot(bx - ax, bz - az);
          if (acc < PIER_STEP) continue;
          acc = 0;
          const px = (ax + bx) / 2, pz = (az + bz) / 2;
          const top = (ys[i] + ys[i + 1]) / 2 - BEAM_H;
          const ground = heightAt(px, pz);
          if (top - ground < 2.4) continue;            // настил и так у земли
          if (roadIndex.halfAt(px, pz, wayKey) > 0) continue; // под мостом дорога
          const bottom = ground - 1.5;
          boxInto(bm, px, (bottom + top) / 2, pz, 2.3, top - bottom, 1.4, CONCRETE);
        }
        // устои на концах: настил куда-то должен опираться
        for (const k of [0, n - 1]) {
          const px = pts[k * 2], pz = pts[k * 2 + 1], y = ys[k];
          const ground = heightAt(px, pz);
          if (y - ground < 2.4) continue;
          if (roadIndex.halfAt(px, pz, wayKey) > 0) continue;
          boxInto(bm, px, (ground - 1.5 + y - BEAM_H) / 2, pz, half * 2, y - BEAM_H - ground + 1.5, 2.6, CONCRETE);
        }
      }
      bridges.push({ ring: bridgeRing(pts, half + 2.5), deck: ys[0], axis: pts, ys });
    }

    if (nameIdx >= 0) {
      const name = names[nameIdx];
      if (name) {
        for (let i = 0; i < n - 1; i++) {
          segments.push(pts[i * 2], pts[i * 2 + 1], pts[i * 2 + 2], pts[i * 2 + 3], name);
        }
      }
    }
  }

  const mesh = new THREE.Mesh(mb.geometry(), FLAT_MAT);
  mesh.name = 'roads';
  const bridgeMesh = bm.empty ? null : new THREE.Mesh(bm.geometry(), FLAT_MAT);
  if (bridgeMesh) bridgeMesh.name = 'bridges';
  let glowMesh = null;
  if (!gm.empty) {
    glowMesh = new THREE.Mesh(gm.geometry(), GLOW_MAT);
    glowMesh.name = 'bridgeglow';
    glowMesh.onBeforeRender = () => { GLOW_MAT.opacity = Math.min(1, envNight() * 1.1); };
  }
  return { mesh, bridgeMesh, glowMesh, bridges, segments };
}
