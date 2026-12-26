import * as THREE from 'three';
import { MeshBuilder, boxInto, polygonInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';

/**
 * Предмостная площадь — круговое движение у Коммунального моста.
 * По фото с воздуха: газонный остров ~104 м, дорожки, оранжевые клумбы-ленты
 * дугами, белая стела в центре, фонари двумя кольцами, стриженая еловая кайма.
 */

export const RING = { x: 1039, z: 2017, r: 52, title: 'Предмостная площадь' };

const GRASS = new THREE.Color(0x415c33);
const PAVE = new THREE.Color(0x8b887f);
const PAVE_LIGHT = new THREE.Color(0x9c9a90);
const CURB = new THREE.Color(0x86847c);
const WHITE = new THREE.Color(0xe9e7de);
const GLASS = new THREE.Color(0x2c3f49);
const FLOWER = new THREE.Color(0x9e3a1e);
const FLOWER_2 = new THREE.Color(0xb2611f);
const SOIL = new THREE.Color(0x4a3a2c);
const METAL = new THREE.Color(0x767c81);
const LAMP = new THREE.Color(0xf2ead2);
const FIR = new THREE.Color(0x27452c);
const FIR_LIGHT = new THREE.Color(0x2f5233);
const PAINT = new THREE.Color(0xd8d6cc);
const ASPHALT_LIFT = 0.45;  // верх асфальта кольца: heightAt + ROAD_LIFT + style.y + CURB

const MAT = makeFlatMaterial();

const disc = (cx, cz, r, n = 48) => {
  const ring = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ring[i * 2] = cx + Math.cos(a) * r;
    ring[i * 2 + 1] = cz + Math.sin(a) * r;
  }
  return ring;
};

function annulus(mb, cx, cz, r0, r1, y, color, n = 48) {
  polygonInto(mb, disc(cx, cz, r1, n), y, color, null, [disc(cx, cz, r0, n)]);
}

/** Дуга-лента между радиусами r0 и r1: гладкая полоса, а не лестница блоков. */
function arcBand(mb, cx, cz, r0, r1, a0, a1, y, color) {
  const steps = Math.max(4, Math.round((Math.abs(a1 - a0) * r1) / 3));
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push(cx + Math.cos(a) * r1, cz + Math.sin(a) * r1);
  }
  for (let i = steps; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push(cx + Math.cos(a) * r0, cz + Math.sin(a) * r0);
  }
  polygonInto(mb, Float64Array.from(pts), y, color);
}

/** Прямоугольная площадка, повёрнутая на угол. */
function rectPad(mb, cx, cz, w, l, angle, y, color) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const pts = [[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l / 2], [-w / 2, l / 2]];
  const ring = new Float64Array(8);
  pts.forEach(([u, v], i) => {
    ring[i * 2] = cx + u * ca - v * sa;
    ring[i * 2 + 1] = cz + u * sa + v * ca;
  });
  polygonInto(mb, ring, y, color);
}

/** Разметка кольца: пунктир между полосами и зебры на въездах. */
function ringMarkings(mb, cx, cz, angles) {
  const paint = (x, z, w, l, a) => {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ring = new Float64Array(8);
    [[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l / 2], [-w / 2, l / 2]].forEach(([u, v], i) => {
      const px = x + u * ca - v * sa;
      const pz = z + u * sa + v * ca;
      ring[i * 2] = px;
      ring[i * 2 + 1] = pz;
    });
    let y = 0;
    for (let i = 0; i < 4; i++) y = Math.max(y, heightAt(ring[i * 2], ring[i * 2 + 1]));
    polygonInto(mb, ring, y + ASPHALT_LIFT, PAINT);
  };

  for (const r of [56.5, 63.5]) {
    const step = 8 / r;
    for (let a = 0; a < Math.PI * 2; a += step) {
      const am = a + 1.5 / r;
      paint(cx + Math.cos(am) * r, cz + Math.sin(am) * r, 0.34, 3.0, am);
    }
  }

  // зебры поперёк кольца — на въездах, там где к кругу подходят магистрали
  for (const deg of angles) {
    const a = (deg * Math.PI) / 180;
    for (let k = -3; k <= 3; k++) {
      const off = k * 1.15;
      const r = 60 + off;
      paint(cx + Math.cos(a) * r, cz + Math.sin(a) * r, 0.5, 4.6 + 8, a);
    }
  }
}

function lampPost(mb, x, z, y, h) {
  boxInto(mb, x, y + h / 2, z, 0.24, h, 0.24, METAL);
  boxInto(mb, x, y + h + 0.16, z, 1.9, 0.16, 0.6, METAL);
  boxInto(mb, x, y + h + 0.28, z, 1.6, 0.14, 0.46, LAMP);
}

function fir(mb, x, z, y, h) {
  boxInto(mb, x, y + 0.5, z, 0.44, 1.0, 0.44, SOIL);
  boxInto(mb, x, y + 1.0 + h * 0.3, z, 2.6, h * 0.6, 2.6, FIR);
  boxInto(mb, x, y + 1.0 + h * 0.72, z, 1.6, h * 0.45, 1.6, FIR_LIGHT);
}

function stele(mb, cx, cz, y) {
  boxInto(mb, cx, y + 0.18, cz, 7.4, 0.36, 7.4, PAVE_LIGHT);
  boxInto(mb, cx, y + 3.2, cz, 3.8, 6.0, 3.8, WHITE);
  boxInto(mb, cx, y + 7.4, cz, 3.0, 2.4, 3.0, WHITE);
  boxInto(mb, cx, y + 9.5, cz, 3.1, 1.4, 3.1, GLASS);
  boxInto(mb, cx, y + 11.0, cz, 2.4, 1.6, 2.4, WHITE);
  boxInto(mb, cx, y + 12.1, cz, 1.4, 0.6, 1.4, WHITE);
  boxInto(mb, cx, y + 12.6, cz, 0.36, 1.4, 0.36, METAL);
}

export function buildPredmost() {
  const mb = new MeshBuilder();
  const { x: cx, z: cz, r: R } = RING;
  const y = heightAt(cx, cz);

  const grass = new MeshBuilder();
  polygonInto(grass, disc(cx, cz, R - 1.0), y + 0.05, GRASS);

  annulus(mb, cx, cz, R - 4.2, R - 1.2, y + 0.07, PAVE, 64);
  annulus(mb, cx, cz, 14, 17.5, y + 0.07, PAVE, 40);

  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    rectPad(mb, cx + Math.cos(a) * 18.5, cz + Math.sin(a) * 18.5, 3.0, 6.4, a, y + 0.075, PAVE);
    rectPad(mb, cx + Math.cos(a) * 31, cz + Math.sin(a) * 31, 3.0, 27, a, y + 0.075, PAVE);
  }

  for (let k = 0; k < 6; k++) {
    const a0 = (k * Math.PI) / 3 + 0.1;
    arcBand(mb, cx, cz, 19.5, 23.0, a0, a0 + 0.66, y + 0.09, k % 2 ? FLOWER : FLOWER_2);
    arcBand(mb, cx, cz, 32.0, 36.5, a0 + 0.36, a0 + 1.02, y + 0.09, k % 2 ? FLOWER_2 : FLOWER);
  }
  annulus(mb, cx, cz, 18.4, 19.4, y + 0.09, SOIL, 40);

  stele(mb, cx, cz, y);

  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 + Math.PI / 8;
    lampPost(mb, cx + Math.cos(a) * 41, cz + Math.sin(a) * 41, y + 0.06, 9.4);
    const b = a + Math.PI / 8;
    lampPost(mb, cx + Math.cos(b) * 27.5, cz + Math.sin(b) * 27.5, y + 0.06, 6.2);
  }

  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * Math.PI * 2;
    fir(mb, cx + Math.cos(a) * (R - 7), cz + Math.sin(a) * (R - 7), y + 0.06, 5.0 + (k % 3) * 0.5);
  }

  const curb = new MeshBuilder();
  annulus(curb, cx, cz, R - 1.1, R, y + 0.02, CURB, 72);

  const marks = new MeshBuilder();
  ringMarkings(marks, cx, cz, [10, 65, 130, 195, 250, 300]);

  const group = new THREE.Group();
  group.name = 'predmost';
  const mesh = new THREE.Mesh(mb.geometry(), MAT);
  mesh.name = 'predmost';
  const grassMesh = new THREE.Mesh(grass.geometry(), MAT);
  grassMesh.name = 'predmost-grass';
  const markMesh = new THREE.Mesh(marks.geometry(), MAT);
  markMesh.name = 'predmost-marks';
  group.add(grassMesh, mesh, new THREE.Mesh(curb.geometry(), MAT), markMesh);
  return group;
}

export const isPredmost = (poi) => Math.hypot(poi.x - RING.x, poi.z - RING.z) < RING.r + 40;
