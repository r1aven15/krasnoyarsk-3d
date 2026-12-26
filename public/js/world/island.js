import * as THREE from 'three';
import { MeshBuilder, boxInto, polygonInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';

/**
 * Остров Отдыха — Ярыгина по фотографиям: Центральный стадион (красно-синие
 * трибуны, беговые дорожки, красные корты), яхт-клуб с плавучими пирсами и
 * катерами, белый маяк на камнях у мыса и круглая смотровая площадка с
 * концентрическим рисунком.
 */

const MAT = makeFlatMaterial();

const FIELD = new THREE.Color(0x3f6b34);
const TRACK = new THREE.Color(0x8f4a3c);
const STAND_RED = new THREE.Color(0xa8342a);
const STAND_BLUE = new THREE.Color(0x2f4f8a);
const STAND_LIGHT = new THREE.Color(0xcfccc2);
const CONCRETE = new THREE.Color(0x9a968c);
const CONCRETE_DARK = new THREE.Color(0x7d7a72);
const PAVE = new THREE.Color(0xb0aca2);
const PAVE_DARK = new THREE.Color(0x8e8a80);
const MAST = new THREE.Color(0x8a9198);
const HULL = new THREE.Color(0xdcdcd2);
const HULL_DARK = new THREE.Color(0x4a5560);
const WOOD = new THREE.Color(0x6d4c30);
const WHITE = new THREE.Color(0xd8d8d0);
const ROCK = new THREE.Color(0x6f6a60);
const LAMP = new THREE.Color(0xf3e6c4);
const RED = new THREE.Color(0xa8342a);

export const STADIUM = { x: 848, z: 1090, rot: 0, name: 'Центральный стадион' };
export const YACHT = { x: 505, z: 1078, name: 'Яхт-клуб' };
export const BEACON = { x: 430, z: 1025, name: 'Маяк' };

/** Четырёхугольник с гарантированной лицевой стороной. */
function quad(target, a, b, c, d, nx, ny, nz, color) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - b[0], vy = c[1] - b[1], vz = c[2] - b[2];
  const crx = uy * vz - uz * vy, cry = uz * vx - ux * vz, crz = ux * vy - uy * vx;
  if (crx * nx + cry * ny + crz * nz >= 0) {
    target.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], nx, ny, nz, color);
  } else {
    target.quad(a[0], a[1], a[2], d[0], d[1], d[2], c[0], c[1], c[2], b[0], b[1], b[2], nx, ny, nz, color);
  }
}

/** Кольцо между двумя эллипсами: внутренний на y0, внешний на y1. */
function ringBand(target, cx, cz, rx0, rz0, rx1, rz1, y0, y1, color, sides = 48) {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const i0 = [cx + Math.cos(a0) * rx0, y0, cz + Math.sin(a0) * rz0];
    const i1 = [cx + Math.cos(a1) * rx0, y0, cz + Math.sin(a1) * rz0];
    const o0 = [cx + Math.cos(a0) * rx1, y1, cz + Math.sin(a0) * rz1];
    const o1 = [cx + Math.cos(a1) * rx1, y1, cz + Math.sin(a1) * rz1];
    // нормаль наклонена вверх и внутрь: трибуна смотрит на поле
    const mx = cx - (o0[0] + o1[0]) / 2, mz = cz - (o0[2] + o1[2]) / 2;
    const ml = Math.hypot(mx, mz) || 1;
    const n = [mx / ml * 0.5, 1, mz / ml * 0.5];
    const nl = Math.hypot(n[0], n[1], n[2]);
    quad(target, i0, i1, o1, o0, n[0] / nl, n[1] / nl, n[2] / nl, color);
  }
}

/** Вертикальная стенка по эллипсу: от y0 до y1, нормаль наружу. */
function ringWall(target, cx, cz, rx, rz, y0, y1, color, sides = 48) {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const p0 = [cx + Math.cos(a0) * rx, cz + Math.sin(a0) * rz];
    const p1 = [cx + Math.cos(a1) * rx, cz + Math.sin(a1) * rz];
    const nx = Math.cos((a0 + a1) / 2), nz = Math.sin((a0 + a1) / 2);
    quad(target,
      [p0[0], y0, p0[1]], [p1[0], y0, p1[1]],
      [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], nx, 0, nz, color);
  }
}

/** Многогранная призма (маяк, опоры). */
function prism(target, cx, cz, r0, r1, y0, y1, color, sides = 12) {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const b0 = [cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0];
    const b1 = [cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0];
    const t0 = [cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1];
    const t1 = [cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1];
    const nx = Math.cos((a0 + a1) / 2), nz = Math.sin((a0 + a1) / 2);
    quad(target, b0, b1, t1, t0, nx, 0, nz, color);
  }
  const top = new Float64Array(sides * 2);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    top[i * 2] = cx + Math.cos(a) * r1;
    top[i * 2 + 1] = cz + Math.sin(a) * r1;
  }
  polygonInto(target, top, y1, color);
}

/** Диск-эллипс. */
function disc(target, cx, cz, rx, rz, y, color, sides = 48) {
  const ring = new Float64Array(sides * 2);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    ring[i * 2] = cx + Math.cos(a) * rx;
    ring[i * 2 + 1] = cz + Math.sin(a) * rz;
  }
  polygonInto(target, ring, y, color);
}

/**
 * Центральный стадион: овал с трибунами, полем и беговыми дорожками,
 * четыре мачты освещения и красные корты рядом.
 */
export function buildStadium() {
  const mb = new MeshBuilder();
  const { x, z } = STADIUM;
  const base = heightAt(x, z);
  const y = base + 0.25;

  disc(mb, x, z, 52, 34, y + 0.06, FIELD);
  ringBand(mb, x, z, 52, 34, 62, 44, y + 0.08, y + 0.12, TRACK);
  ringBand(mb, x, z, 62, 44, 66, 48, y + 0.12, y + 1.2, STAND_BLUE);
  ringBand(mb, x, z, 66, 48, 70, 52, y + 1.2, y + 2.6, STAND_LIGHT);
  ringBand(mb, x, z, 70, 52, 74, 56, y + 2.6, y + 4.2, STAND_RED);
  ringBand(mb, x, z, 74, 56, 78, 60, y + 4.2, y + 6.0, STAND_BLUE);
  ringWall(mb, x, z, 78, 60, base - 1, y + 6.0, CONCRETE);
  // фриз по кромке и четыре мачты
  ringBand(mb, x, z, 78, 60, 79.5, 61.5, y + 6.0, y + 6.9, CONCRETE_DARK);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const mx = x + Math.cos(a) * 82, mz = z + Math.sin(a) * 64;
    const my = heightAt(mx, mz);
    boxInto(mb, mx, my + 11, mz, 1.1, 22, 1.1, MAST);
    boxInto(mb, mx, my + 22.4, mz, 4.4, 0.5, 2.2, MAST);
    boxInto(mb, mx, my + 22.0, mz, 4.0, 0.35, 1.9, LAMP);
  }
  // красные корты к юго-востоку, как на аэрофото
  for (let k = 0; k < 3; k++) {
    const cx = x + 92 + k * 18, cz = z + 54;
    const cy = heightAt(cx, cz) + 0.2;
    boxInto(mb, cx, cy, cz, 15, 0.3, 30, TRACK);
    boxInto(mb, cx, cy + 0.05, cz, 13, 0.3, 28, new THREE.Color(0x9b5344));
  }

  const mesh = new THREE.Mesh(mb.geometry(), MAT);
  mesh.name = 'stadium';
  return mesh;
}

/**
 * Яхт-клуб: круглая площадка с рисунком, три плавучих пирса и катера,
 * белый маяк на камнях у мыса.
 */
export function buildYachtClub() {
  const mb = new MeshBuilder();
  const { x, z } = YACHT;
  const base = heightAt(x, z);
  const waterY = heightAt(BEACON.x - 20, BEACON.z + 10) + 0.6;

  // площадка: диск с концентрическими кольцами
  disc(mb, x, z, 17, 17, base + 0.3, PAVE);
  for (const r of [6, 9.5, 13, 16]) {
    ringBand(mb, x, z, r, r, r + 0.7, r + 0.7, base + 0.34, base + 0.34, PAVE_DARK, 40);
  }
  disc(mb, x, z, 3.2, 3.2, base + 0.32, CONCRETE_DARK);

  // пирсы уходят на северо-запад в воду
  for (let i = 0; i < 3; i++) {
    const ang = (-125 + i * 16) * Math.PI / 180;
    const ax = x + Math.cos(ang) * 12, az = z + Math.sin(ang) * 12;
    const bx = ax + Math.cos(ang) * 46, bz = az + Math.sin(ang) * 46;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const len = Math.hypot(bx - ax, bz - az);
    const deckY = waterY + 0.55;
    // настил
    quad(mb,
      [ax, deckY, az - 1.6], [bx, deckY, bz - 1.6],
      [bx, deckY, bz + 1.6], [ax, deckY, az + 1.6], 0, 1, 0, WOOD);
    boxInto(mb, mx, deckY - 0.25, mz, len, 0.5, 3.2, WOOD);
    // катера по бортам
    for (let k = 1; k <= 4; k++) {
      const t = k / 5;
      const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      for (const s of [-1, 1]) {
        const ox = px + Math.cos(ang + Math.PI / 2) * 3.4 * s;
        const oz = pz + Math.sin(ang + Math.PI / 2) * 3.4 * s;
        boxInto(mb, ox, deckY + 0.35, oz, 5.6, 1.1, 2.2, HULL);
        boxInto(mb, ox, deckY + 1.1, oz, 2.6, 1.0, 1.7, HULL_DARK);
      }
    }
  }

  // маяк: камни, белая башня, тёмная галерея, фонарь
  const by = heightAt(BEACON.x, BEACON.z);
  prism(mb, BEACON.x, BEACON.z, 9, 7, by - 2, by + 2.2, ROCK, 9);
  prism(mb, BEACON.x, BEACON.z, 4.6, 3.0, by + 2.2, by + 12.5, WHITE, 10);
  prism(mb, BEACON.x, BEACON.z, 3.4, 3.4, by + 12.5, by + 13.2, CONCRETE_DARK, 10);
  prism(mb, BEACON.x, BEACON.z, 2.4, 2.4, by + 13.2, by + 15.2, LAMP, 10);
  prism(mb, BEACON.x, BEACON.z, 2.9, 0.6, by + 15.2, by + 16.6, RED, 10);

  // набережная у площадки: бетонная кромка к воде
  for (let i = 0; i < 8; i++) {
    const ang = (-170 + i * 13) * Math.PI / 180;
    const px = x + Math.cos(ang) * 19, pz = z + Math.sin(ang) * 19;
    boxInto(mb, px, base - 0.4, pz, 7, 1.6, 1.4, CONCRETE);
  }

  const mesh = new THREE.Mesh(mb.geometry(), MAT);
  mesh.name = 'yacht';
  return mesh;
}

export function buildIslandLandmarks() {
  const group = new THREE.Group();
  group.name = 'island-landmarks';
  group.add(buildStadium());
  group.add(buildYachtClub());
  return group;
}
