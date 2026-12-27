import * as THREE from 'three';
import { MeshBuilder, polygonInto } from './gfx.js';
import { makeBuildingMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';
import { CHAPEL } from './chapel.js';
import { WHEEL } from './roev.js';
import { BKZ } from './bkz.js';
import { ARENA } from './yarygin.js';

const BUILDING_MAT = makeBuildingMaterial();

const PALETTE = {
  apartments: [0xbdb6a6, 0xc9c2b2, 0xaea89c, 0xd2c9b6, 0xb3ab9d, 0xc2b9a5],
  house: [0xcbb99b, 0xb99f83, 0xd6c6ab, 0xa88f74, 0xc0ab8d],
  residential: [0xc4bcaa, 0xb8b0a0, 0xcfc6b2],
  garage: [0x9c9c98, 0x8f918e],
  garages: [0x999995, 0x8b8d8a],
  industrial: [0x8d8f8c, 0x7f8483, 0x9a9488, 0x86837c],
  warehouse: [0x8a8d8a, 0x93918a],
  retail: [0xb8b3a8, 0xa9a49a, 0xc3beb2],
  commercial: [0xb5b0a6, 0xa7a49c, 0xbfb9ad],
  office: [0x8fa0ad, 0x9aa8b3, 0x86949f],
  school: [0xd8c9a6, 0xcdbe9c],
  university: [0xcfc0a0, 0xc4b494],
  hospital: [0xdcdcd4, 0xd0d2cb],
  church: [0xe2ddd2, 0xd9d0c0],
  civic: [0xc8bda8, 0xbdb29d],
  sport: [0xa9b3b8, 0x9ea9ae],
  roof: [0x8f8f8a],
  shed: [0x9c8f7a, 0x8f8370],
  yes: [0xb3ada2, 0xa9a399, 0xbfb8ac],
};

const tmpColor = new THREE.Color();

function buildingColor(kind, rand) {
  const list = PALETTE[kind] || PALETTE.yes;
  const hex = list[Math.floor(rand() * list.length)];
  tmpColor.setHex(hex);
  const shift = 0.88 + rand() * 0.24;
  tmpColor.multiplyScalar(shift);
  return tmpColor;
}


/**
 * Скатные крыши. Скат поднимается не круче 27°, иначе шейдер окон начнёт
 * резать окна прямо по кровле: он рисует их на любых гранях, кроме почти
 * горизонтальных.
 */
function roofTri(mb, a, b, c, color, info) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
  const l = Math.hypot(nx, ny, nz) || 1;
  mb.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], nx / l, ny / l, nz / l, color, info);
}

function roofQuad(mb, a, b, c, d, color, info) {
  roofTri(mb, a, b, c, color, info);
  roofTri(mb, a, c, d, color, info);
}

/**
 * Двускатная (gabled) и вальмовая (hipped) крыша по прямоугольному пятну.
 * Разница только в длине гребня: у вальмовой он короче, торцы становятся
 * скатами, у двускатной торцы вертикальные (щипцы).
 */
function pitchedRoof(mb, ring, n, top, color, info, hipped) {
  if (n !== 4) return false;
  const pts = [];
  for (let i = 0; i < 4; i++) pts.push([ring[i * 2], ring[i * 2 + 1]]);
  const len = (i) => Math.hypot(pts[(i + 1) % 4][0] - pts[i][0], pts[(i + 1) % 4][1] - pts[i][1]);
  let long = 0;
  for (let i = 1; i < 4; i++) if (len(i) > len(long)) long = i;
  const short = (long + 1) % 4;
  const rise = Math.min(len(short) * 0.25, 7);
  if (rise < 0.6) return false;

  const c = [0, 1, 2, 3].map((i) => [pts[i][0], top, pts[i][1]]);
  const mid = (i) => [(pts[i][0] + pts[(i + 1) % 4][0]) / 2, (pts[(i + 1) % 4][1] + pts[i][1]) / 2];
  const pA = mid(short);
  const pB = mid((short + 2) % 4);
  const inset = hipped ? 0.26 : 0;
  const rA = [pA[0] + (pB[0] - pA[0]) * inset, top + rise, pA[1] + (pB[1] - pA[1]) * inset];
  const rB = [pB[0] + (pA[0] - pB[0]) * inset, top + rise, pB[1] + (pA[1] - pB[1]) * inset];

  const s0 = short;
  const s1 = (short + 1) % 4;
  const s2 = (short + 2) % 4;
  const s3 = (short + 3) % 4;
  roofQuad(mb, c[s1], c[s2], rB, rA, color, info);
  roofQuad(mb, c[s3], c[s0], rA, rB, color, info);
  roofTri(mb, c[s0], c[s1], rA, color, info);
  roofTri(mb, c[s2], c[s3], rB, color, info);
  return true;
}

/** Шатровая (pyramidal) крыша: четыре ската в одну точку над центром. */
function pyramidRoof(mb, ring, n, cx, cz, top, color, info) {
  let rise = 0;
  for (let i = 0; i < n; i++) {
    rise = Math.max(rise, Math.hypot(ring[i * 2] - cx, ring[i * 2 + 1] - cz));
  }
  rise = Math.min(rise * 0.42, 8);
  if (rise < 0.6) return;
  const apex = [cx, top + rise, cz];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    roofTri(mb, [ring[i * 2], top, ring[i * 2 + 1]], [ring[j * 2], top, ring[j * 2 + 1]], apex, color, info);
  }
}

/**
 * Экструзия зданий клетки.
 * @param {Array} list [[flatLocalDm, heightDm, kindIdx, seed], ...]
 */
export function buildBuildings(list, ox, oz, kinds, colliders, roofKinds = []) {
  const mb = new MeshBuilder(true);
  for (let bi = 0; bi < list.length; bi++) {
    const entry = list[bi];
    const flat = entry[0];
    const n = flat.length / 2;
    if (n < 3) continue;

    const height = Math.max(2.5, entry[1] / 10);
    const kind = kinds[entry[2]] || 'yes';
    const seed = entry[3];
    const roofIdx = entry.length > 4 ? entry[4] | 0 : 0;
    const facadeHex = entry.length > 5 ? entry[5] | 0 : 0;
    const roofHex = entry.length > 6 ? entry[6] | 0 : 0;

    // локальный генератор на здание
    let s = (seed * 2654435761 + bi * 40503) >>> 0;
    const rnd = () => {
      s ^= s << 13; s >>>= 0;
      s ^= s >> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };

    const ring = new Float64Array(n * 2);
    let cx = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      const x = flat[i * 2] / 10 + ox;
      const z = flat[i * 2 + 1] / 10 + oz;
      ring[i * 2] = x;
      ring[i * 2 + 1] = z;
      cx += x;
      cz += z;
    }
    cx /= n;
    cz /= n;

    // пятно часовни на Покровской горе рисует chapel.js — коробка тут лишняя
    // 17 м — вся площадка с лестницей: коробка из OSM тут лишняя
    if (Math.hypot(cx - CHAPEL.x, cz - CHAPEL.z) < 17) continue;
    if (Math.hypot(cx - WHEEL.x, cz - WHEEL.z) < 24) continue;
    if (Math.hypot(cx - BKZ.x, cz - BKZ.z) < 62) continue;
    if (Math.hypot(cx - ARENA.x, cz - ARENA.z) < 95) continue;

    let color = buildingColor(kind, rnd);
    if (facadeHex) color = new THREE.Color(facadeHex).multiplyScalar(0.92 + rnd() * 0.16);

    // крыша ровная и по верхней точке пятна, а низ стены идёт по земле:
    // на склоне дом не висит в воздухе и не уходит окнами в грунт
    let top = -Infinity;
    for (let i = 0; i < n; i++) {
      const h = heightAt(ring[i * 2], ring[i * 2 + 1]);
      if (h > top) top = h;
    }
    top += height;
    // третья компонента — низ дома: окна считаются от земли, а не от нуля мира
    const info = [seed / 997, height, top - height];

    // сторона, куда смотрит стена, берётся из обхода контура, а не из
    // направления на центр пятна: у Г-образных домов центр лежит сбоку,
    // и стены дальнего крыла выворачивались внутрь
    let area2 = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area2 += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1];
    }
    const ccw = area2 > 0;

    for (let i = 0; i < n; i++) {
      const ax = ring[i * 2], az = ring[i * 2 + 1];
      const bx = ring[((i + 1) % n) * 2], bz = ring[((i + 1) % n) * 2 + 1];
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;

      const by = Math.min(heightAt(ax, az), heightAt(bx, bz)) - 2.5;
      if (ccw) {
        const nx = dz / len, nz = -dx / len;
        mb.quad(ax, by, az, ax, top, az, bx, top, bz, bx, by, bz, nx, 0, nz, color, info);
      } else {
        const nx = -dz / len, nz = dx / len;
        mb.quad(ax, by, az, bx, by, bz, bx, top, bz, ax, top, az, nx, 0, nz, color, info);
      }
    }

    polygonInto(mb, ring, top, color, info);

    if (roofIdx > 0) {
      const roofColor = roofHex ? new THREE.Color(roofHex) : color.clone().multiplyScalar(0.82);
      const roofKind = roofKinds[roofIdx] || '';
      let done = false;
      if (roofKind === 'gabled' || roofKind === 'skillion') done = pitchedRoof(mb, ring, n, top, roofColor, info, false);
      else if (roofKind === 'hipped') done = pitchedRoof(mb, ring, n, top, roofColor, info, true);
      if (!done && (roofKind === 'pyramidal' || roofKind === 'dome' || roofKind === 'round')) {
        pyramidRoof(mb, ring, n, cx, cz, top, roofColor, info);
      }
    }

    // контактная «тень» у земли — тонкая тёмная полоса по периметру
    if (height > 8) {
      const shadow = tmpColor.clone().multiplyScalar(0.45);
      for (let i = 0; i < n; i++) {
        const ax = ring[i * 2], az = ring[i * 2 + 1];
        const bx = ring[((i + 1) % n) * 2], bz = ring[((i + 1) % n) * 2 + 1];
        const dx = bx - ax, dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const nx = (ccw ? dz : -dz) / len, nz = (ccw ? -dx : dx) / len;
        const off = 1.1;
        const ay = heightAt(ax, az) + 0.06;
        const by = heightAt(bx, bz) + 0.06;
        mb.quad(ax + nx * 0.05, ay, az + nz * 0.05,
          bx + nx * 0.05, by, bz + nz * 0.05,
          bx + nx * off, by, bz + nz * off,
          ax + nx * off, ay, az + nz * off,
          0, 1, 0, shadow, info);
      }
    }

    // коллизия
    let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = ring[i * 2], z = ring[i * 2 + 1];
      if (x < minx) minx = x;
      if (x > maxx) maxx = x;
      if (z < minz) minz = z;
      if (z > maxz) maxz = z;
    }
    colliders.push({ ring, minx, maxx, minz, maxz, h: height });
  }

  const mesh = new THREE.Mesh(mb.geometry(), BUILDING_MAT);
  mesh.frustumCulled = true;
  mesh.name = 'buildings';
  return mesh;
}
