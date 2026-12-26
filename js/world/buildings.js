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
 * Экструзия зданий клетки.
 * @param {Array} list [[flatLocalDm, heightDm, kindIdx, seed], ...]
 */
export function buildBuildings(list, ox, oz, kinds, colliders) {
  const mb = new MeshBuilder(true);
  for (let bi = 0; bi < list.length; bi++) {
    const entry = list[bi];
    const flat = entry[0];
    const n = flat.length / 2;
    if (n < 3) continue;

    const height = Math.max(2.5, entry[1] / 10);
    const kind = kinds[entry[2]] || 'yes';
    const seed = entry[3];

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
    if (Math.hypot(cx - CHAPEL.x, cz - CHAPEL.z) < 12) continue;
    if (Math.hypot(cx - WHEEL.x, cz - WHEEL.z) < 24) continue;
    if (Math.hypot(cx - BKZ.x, cz - BKZ.z) < 62) continue;
    if (Math.hypot(cx - ARENA.x, cz - ARENA.z) < 95) continue;

    const color = buildingColor(kind, rnd);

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
