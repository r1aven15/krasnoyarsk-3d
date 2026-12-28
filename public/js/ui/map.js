import { clamp } from '../core/geo.js';

export class MapView {
  constructor(miniCanvas, bigCanvas, meta, image, districts, pois) {
    this.mini = miniCanvas;
    this.miniCtx = miniCanvas.getContext('2d');
    this.big = bigCanvas;
    this.bigCtx = bigCanvas.getContext('2d');
    this.meta = meta;
    this.map = meta.map;
    this.image = image;
    this.districts = districts || [];
    this.pois = pois || [];
    this.miniZoom = 2.7;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this._resizeMini();
    this.baseS = 1;   // вписать весь город
    this.s = 1;       // текущий масштаб: исходные пиксели -> экранные
    this.ox = 0;
    this.oy = 0;
    this.maxZoom = 6;
    this.onTap = null;
    this.onChange = null;
    this._pinchDist = 0;
    this._pointers = new Map();
    this._bindInput();
  }

  _resizeMini() {
    const size = 220;
    this.mini.width = size * this.dpr;
    this.mini.height = size * this.dpr;
    this.miniCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.miniSize = size;
  }

  _imgPx(x, z) {
    return [(x - this.map.minX) / this.map.scale, (z - this.map.minZ) / this.map.scale];
  }

  drawMini(player) {
    const ctx = this.miniCtx;
    const size = this.miniSize;
    const c = size / 2;
    const zoom = this.miniZoom;
    const cropW = size / zoom;
    const cropH = size / zoom;
    const [ix, iz] = this._imgPx(player.pos.x, player.pos.z);

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    ctx.clip();
    ctx.fillStyle = '#0b1014';
    ctx.fillRect(0, 0, size, size);

    ctx.translate(c, c);
    ctx.rotate(player.yaw);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      this.image,
      ix - cropW / 2, iz - cropH / 2, cropW, cropH,
      -cropW / 2 * zoom, -cropH / 2 * zoom, cropW * zoom, cropH * zoom,
    );

    // ориентиры
    for (const p of this.pois) {
      const dx = (p.x - player.pos.x) / this.map.scale * zoom;
      const dz = (p.z - player.pos.z) / this.map.scale * zoom;
      if (Math.abs(dx) > c + 6 || Math.abs(dz) > c + 6) continue;
      const kind = this.meta.poiKinds[p.k];
      if (kind === 'church' || kind === 'theatre' || kind === 'museum' || kind === 'stadium'
        || kind === 'tower' || kind === 'rock' || kind === 'attraction' || kind === 'viewpoint') {
        ctx.beginPath();
        ctx.arc(dx, dz, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = kind === 'church' ? '#f4d79a' : '#f2c078';
        ctx.fill();
      }
    }
    ctx.restore();

    // игрок
    ctx.save();
    ctx.translate(c, c);
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fillStyle = '#7fd4c1';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 4;
    ctx.fill();
    ctx.restore();

    // рамка-виньетка
    const grad = ctx.createRadialGradient(c, c, size * 0.32, c, c, size * 0.72);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  resizeBig() {
    const dpr = this.dpr;
    const w = this.big.clientWidth;
    const h = this.big.clientHeight;
    this.big.width = Math.max(1, Math.floor(w * dpr));
    this.big.height = Math.max(1, Math.floor(h * dpr));
    this.bigCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pad = 26;
    this.bigW = w;
    this.bigH = h;
    const zoom = this.baseS > 0 ? clamp(this.s / this.baseS, 1, this.maxZoom) : 1;
    this.baseS = Math.min((w - pad * 2) / this.map.w, (h - pad * 2) / this.map.h);
    this.s = this.baseS * zoom;
    this.clampView();
  }

  /** Сдвиг и масштаб не должны выпускать карту из виду. */
  clampView() {
    const w = this.bigW || 1;
    const h = this.bigH || 1;
    const sw = this.map.w * this.s;
    const sh = this.map.h * this.s;
    this.ox = sw <= w ? (w - sw) / 2 : clamp(this.ox, w - sw, 0);
    this.oy = sh <= h ? (h - sh) / 2 : clamp(this.oy, h - sh, 0);
  }

  resetView() {
    this.s = this.baseS;
    this.clampView();
    this.onChange?.();
  }

  /** Точка карты под экранными координатами канвы (без проверки границ). */
  _toWorld(lx, ly) {
    const mx = (lx - this.ox) / this.s;
    const mz = (ly - this.oy) / this.s;
    return [this.map.minX + mx * this.map.scale, this.map.minZ + mz * this.map.scale];
  }

  /** Масштаб вокруг точки экрана: она остаётся на месте. */
  zoomAt(lx, ly, factor) {
    if (!this.baseS) return;
    const next = clamp(this.s * factor, this.baseS, this.baseS * this.maxZoom);
    if (Math.abs(next - this.s) < 1e-6) return;
    const [wx, wz] = this._toWorld(lx, ly);
    const [sx, sz] = this._imgPx(wx, wz);
    this.s = next;
    this.ox = lx - sx * this.s;
    this.oy = ly - sz * this.s;
    this.clampView();
    this.onChange?.();
  }

  pan(dx, dy) {
    if (this.s <= this.baseS * 1.001) return;
    this.ox += dx;
    this.oy += dy;
    this.clampView();
    this.onChange?.();
  }

  /** Палец двигает карту, два пальца масштабируют, короткий тап — телепорт. */
  _bindInput() {
    const el = this.big;
    const local = (e) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    let moved = 0;
    let mid = null;

    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture?.(e.pointerId);
      this._pointers.set(e.pointerId, local(e));
      moved = 0;
      mid = null;
      if (this._pointers.size === 2) {
        const [a, b] = [...this._pointers.values()];
        this._pinchDist = Math.hypot(a[0] - b[0], a[1] - b[1]);
        mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        moved = 999;
      }
    });

    el.addEventListener('pointermove', (e) => {
      const prev = this._pointers.get(e.pointerId);
      if (!prev) return;
      const cur = local(e);
      this._pointers.set(e.pointerId, cur);

      if (this._pointers.size >= 2) {
        const [a, b] = [...this._pointers.values()];
        const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const center = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (this._pinchDist > 0) this.zoomAt(center[0], center[1], dist / this._pinchDist);
        this._pinchDist = dist;
        if (mid) this.pan(center[0] - mid[0], center[1] - mid[1]);
        mid = center;
        return;
      }

      const dx = cur[0] - prev[0];
      const dy = cur[1] - prev[1];
      moved += Math.abs(dx) + Math.abs(dy);
      this.pan(dx, dy);
    });

    const release = (e) => {
      const wasSingle = this._pointers.size === 1;
      this._pointers.delete(e.pointerId);
      if (this._pointers.size < 2) this._pinchDist = 0;
      if (!wasSingle || moved > 10) return;
      const world = this.screenToWorld(e.clientX, e.clientY);
      this.onTap?.(world ? world[0] : null, world ? world[1] : null);
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', (e) => {
      this._pointers.delete(e.pointerId);
      this._pinchDist = 0;
    });

    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [lx, ly] = local(e);
      this.zoomAt(lx, ly, e.deltaY < 0 ? 1.25 : 0.8);
    }, { passive: false });
  }

  drawBig(player) {
    if (!this.bigW) this.resizeBig();
    const ctx = this.bigCtx;
    const { bigW: w, bigH: h, s, ox, oy } = this;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#070b0e';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.image, ox, oy, this.map.w * s, this.map.h * s);

    const toScreen = (x, z) => [
      ox + (x - this.map.minX) / this.map.scale * s,
      oy + (z - this.map.minZ) / this.map.scale * s,
    ];

    // районы
    const fs = clamp(h / 620, 0.72, 1);
    const placed = [];
    const hasRoom = (x, y, r) => placed.every(([px, py, pr]) => Math.hypot(px - x, py - y) > r + pr);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const d of this.districts) {
      if (d.k !== 'suburb' && d.k !== 'city' && d.k !== 'borough') continue;
      if (!/район|Красноярск|Академ|Солнечный|Северный|Взлётка|Покровка|Студгородок/i.test(d.n)) continue;
      const [sx, sy] = toScreen(d.x, d.z);
      if (!hasRoom(sx, sy, 26 * fs)) continue;
      placed.push([sx, sy, 26 * fs]);
      ctx.font = `600 ${Math.round(13 * fs)}px system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(232, 238, 243, 0.82)';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 6;
      ctx.fillText(d.n.toUpperCase(), sx, sy);
    }

    // ориентиры
    for (const p of this.pois) {
      const kind = this.meta.poiKinds[p.k];
      if (!['church', 'theatre', 'museum', 'stadium', 'tower', 'rock', 'attraction', 'viewpoint', 'mall', 'station', 'university', 'townhall'].includes(kind)) continue;
      const [sx, sy] = toScreen(p.x, p.z);
      ctx.beginPath();
      ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = kind === 'church' ? '#f4d79a' : '#f2c078';
      ctx.fill();
    }

    // метки крупных ориентиров
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 5;
    ctx.font = `500 ${Math.round(11 * fs)}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(200, 215, 225, 0.85)';
    let shown = 0;
    for (const p of this.pois) {
      if (shown > 26) break;
      const kind = this.meta.poiKinds[p.k];
      if (!['church', 'theatre', 'museum', 'stadium', 'rock', 'tower'].includes(kind)) continue;
      const [sx, sy] = toScreen(p.x, p.z);
      if (sx < 20 || sy < 20 || sx > w - 20 || sy > h - 20) continue;
      if (!hasRoom(sx, sy - 9, 20 * fs)) continue;
      placed.push([sx, sy - 9, 20 * fs]);
      ctx.fillText(p.n, sx, sy - 9);
      shown++;
    }
    ctx.shadowBlur = 0;

    // игрок
    const [px, py] = toScreen(player.pos.x, player.pos.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-player.yaw + Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(7, 9);
    ctx.lineTo(0, 5);
    ctx.lineTo(-7, 9);
    ctx.closePath();
    ctx.fillStyle = '#7fd4c1';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.restore();

    // масштабная линейка: длина подбирается под текущий зум
    const metersPerPx = this.map.scale / s;
    const barMeters = [50, 100, 200, 500, 1000, 2000, 5000, 10000]
      .find((m) => m / metersPerPx >= 84) || 10000;
    const barPx = barMeters / metersPerPx;
    ctx.strokeStyle = 'rgba(230, 240, 245, 0.7)';
    ctx.lineWidth = 2;
    const bx = 30;
    const by = h - 40;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + barPx, by);
    ctx.moveTo(bx, by - 5);
    ctx.lineTo(bx, by + 5);
    ctx.moveTo(bx + barPx, by - 5);
    ctx.lineTo(bx + barPx, by + 5);
    ctx.stroke();
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(230, 240, 245, 0.8)';
    ctx.textAlign = 'left';
    ctx.fillText(barMeters >= 1000 ? `${barMeters / 1000} км` : `${barMeters} м`, bx + barPx + 8, by + 4);
  }

  screenToWorld(clientX, clientY) {
    if (!this.bigW) this.resizeBig();
    const rect = this.big.getBoundingClientRect();
    const mx = (clientX - rect.left - this.ox) / this.s;
    const mz = (clientY - rect.top - this.oy) / this.s;
    if (mx < 0 || mz < 0 || mx > this.map.w || mz > this.map.h) return null;
    return [this.map.minX + mx * this.map.scale, this.map.minZ + mz * this.map.scale];
  }
}

export { clamp };
