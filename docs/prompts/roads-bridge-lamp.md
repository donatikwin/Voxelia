# Промпты: дорога, мост, фонарь

Сейчас заглушками стоят 33 обязательных спрайта: `roads/road_00…15` (16), `roads/bridge_00…15` (16) и `props/lamp` (1).
Ещё 8 заглушек (`citizens/citizen_*_1…4`) необязательные: это запасной житель, вместо него работают персонажи.

Дорогу и мост не нужно рисовать в 16 вариантах. Нужны только текстуры, как это уже было с тропинкой
(`paths-texture.png`), а все 16 стыков по маске соберёт скрипт. Фонарь рисуется одним спрайтом.

Каждый лист: сначала летний промпт, потом в ТОМ ЖЕ диалоге зимний (с приложенной летней картинкой).
Готовые PNG положить в `art/_incoming/` под именами из заголовков.

---

## 1. Дорога: `road-texture-summer.png` → `road-texture-winter.png`

### Лето
```
Pixel art ground textures for an isometric city-builder game.
THREE flat isometric diamond tiles in ONE horizontal row on a fully TRANSPARENT background (PNG with alpha). No backdrop, no shadows, no glow, no text, no labels. The tiles do not touch each other.

PROJECTION — very important:
- strict 2:1 pixel-art isometric (dimetric): each tile is a flat diamond exactly twice as wide as it is tall (edges go 2 pixels across for 1 pixel down);
- completely FLAT: no side faces, no thickness, no curbs raised above the surface, no 3D edges;
- all three diamonds have exactly the same size; make each diamond large (about 640 px wide, 320 px tall) so details are clear.

STYLE: cozy detailed pixel art, crisp pixels, limited palette, no anti-aliasing, no gradients, no photo textures, no outline around the diamond. Light from the top-left. Small Russian post-Soviet town, summer. Must match a grass tile palette of warm greens and a dirt path of warm brown.

The texture of each tile must be SEAMLESS: when identical diamonds are placed edge to edge in an isometric grid, no seams are visible. Keep all details away from the very edges and corners.

THE THREE TILES, left to right:
1. ASPHALT — old dark grey asphalt, slightly bluish, subtle grain, a few tiny light pebbles, one or two thin cracks. No road markings, no lines.
2. ASPHALT, WORN — the same asphalt with a darker rectangular patch, a small pothole with a puddle edge and a manhole cover (round, cast iron). No road markings.
3. SIDEWALK — light grey-beige square concrete paving slabs laid along the diamond edges (seams parallel to the diamond edges), a few slabs slightly darker or cracked, tiny tufts of grass in two or three seams.
```

### Зима
```
Make the WINTER version of this exact image. Keep EVERYTHING identical — same three diamonds, same positions, same sizes, same transparent background, same 2:1 projection — and only add winter:
1–2. asphalt covered with packed grey-white snow and slush, two darker wheel tracks of wet asphalt showing through, the manhole cover with a melted circle around it;
3. sidewalk covered with clean snow, slab seams barely visible, a trampled darker footpath through the middle.
Flat, no thickness, no glow, no text.
```

---

## 2. Мост: `bridge-summer.png` → `bridge-winter.png`

### Лето
```
Pixel art bridge segments for an isometric city-builder game.
TWO frames in ONE horizontal row on a fully TRANSPARENT background (PNG with alpha). No water, no river, no ground, no shadows on water, no glow, no text. The frames do not touch.

PROJECTION — very important:
- strict 2:1 pixel-art isometric (dimetric): ground edges go 2 pixels across for 1 pixel down;
- each frame is ONE square grid cell seen as a flat diamond (twice as wide as tall, about 640×320 px); the bridge deck lies exactly ON this diamond and fills it from edge to edge along its direction, so identical segments placed next to each other form one continuous bridge;
- all vertical edges perfectly vertical.

STYLE: cozy detailed pixel art, crisp pixels, limited palette, dark 1-pixel outline on railings, no anti-aliasing, no gradients, no photo textures. Light from the top-left. Small Russian post-Soviet town, summer.

THE BRIDGE: a small concrete road bridge: grey asphalt deck with narrow sidewalks on both sides, low painted metal railings (light grey or pale green, simple vertical bars and a top rail) along both long sides of the deck. Under the deck only a thin concrete edge beam is visible (a few pixels thick), no pillars.

THE TWO FRAMES, left to right:
1. the deck runs from the TOP-LEFT edge of the diamond to the BOTTOM-RIGHT edge; railings along the top-right and bottom-left edges;
2. the deck runs from the TOP-RIGHT edge of the diamond to the BOTTOM-LEFT edge; railings along the top-left and bottom-right edges.
The ends of the deck are cut straight exactly at the diamond edges (open ends, no ramps, no end posts), so segments join seamlessly.
```

### Зима
```
Make the WINTER version of this exact image. Keep EVERYTHING identical — same two frames, positions, sizes, outlines, transparent background, 2:1 projection — and only add winter: packed snow on the deck with two darker wheel tracks, snow on the sidewalks, snow caps on the top rails of the railings, a few small icicles under the edge beam. No water, no background, no glow, no text.
```

---

## 3. Фонарь: `lamp-summer.png` → `lamp-winter.png`

### Лето
```
Pixel art street lamp sprite for an isometric city-builder game.
ONE single object on a fully TRANSPARENT background (PNG with alpha). No ground, no shadow, no light glow, no light cone, no background, no text.

THE LAMP: a classic old-town park street lamp: a straight thin black cast-iron pole with a small decorative base, and ONE lantern on the very top of the pole, centered on the pole axis (not on a side arm). The lantern is a small four-sided glass box with a dark metal cap; the glass is pale warm yellow, NOT glowing, lamp turned off (daytime). The base of the pole is the lowest pixel of the image.

PROPORTIONS: tall and slim, about 1 : 4 (width : height). The lantern is only slightly wider than the pole base.
STYLE: cozy detailed pixel art, crisp pixels, limited palette, dark 1-pixel outline, no anti-aliasing, no gradients. Light from the top-left: the left side of the pole is lighter. Draw it large (about 160×640 px) with clean big pixels so it can be scaled down to 12×48 px.
```

### Зима
```
Make the WINTER version of this exact lamp. Keep EVERYTHING identical — same pole, same lantern, same size and position, same transparent background — and only add a small snow cap on top of the lantern cap and a little snow on the decorative base. Lamp still turned off, no glow, no background, no text.
```

---

## Что проверить до отправки мне
1. Фон прозрачный («шахматка» в просмотрщике), без теней и свечения.
2. Ромбы дороги и моста плоские, ровно 2:1, одинакового размера.
3. У моста настил идёт от грани до грани ромба, без пандусов и столбиков на концах.
4. Зимние картинки совпадают с летними по положению и размеру.
5. Фонарь не горит — ночное свечение движок рисует сам.
