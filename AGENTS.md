# AGENTS.md

## Проект

Пешеходный 3D-Красноярск в масштабе 1:1 на Three.js и данных OpenStreetMap.
Мир строится офлайн из OSM, в рантайме интернет не нужен.

## Команды

```bash
npm install              # зависимости (three)
npm start                # сервер на :12000 (PORT переопределяет)
npm run fetch-osm        # скачать OSM в data/raw (нужны requests)
npm run build-data       # собрать data/cells, meta, water, landmarks, map (нужны shapely, pillow)
```

Сервер запускать в фоне: `(nohup node server.js > data/server.log 2>&1 &)`.

## Структура данных

* `data/meta.json` — `cells` (список `[cx, cz]`), `poiKinds`, `map` (границы, масштаб).
* `data/cells/<cx>_<cz>.json.gz` — ключи `b` (здания), `r` (дороги), `l` (landuse), `p` (POI).
* `data/water.json.gz` — `polys` (кольца в локальных метрах).
* `data/landmarks.json` — ориентиры и районы.

Координаты: локальные метры от 56.010 / 92.870; `+X` — восток, `-Z` — север, `+Y` — вверх.
Суша на 0 м, вода на `WATER_LEVEL` (сейчас −0.02).

## Правила

* Правки визуала — только через шейдеры и материалы, без тяжёлых пост-эффектов.
* Новые объекты мира добавлять instanced-мешами и грузить по клеткам 1×1 км.
* Клетки и сырые данные не хардкодить в JS — только через `data/`.
* Сырые OSM (`data/raw/`) в git не коммитить, они восстанавливаются скриптом.
* Язык интерфейса и документации — русский.

## Проверка

`curl -s -o /dev/null -w "%{http_code}" http://localhost:12000/` → 200,
`/data/meta.json` → 200, `/data/cells/0_-1.json` → 200 (сервер сам отдаёт `.json.gz`).
