# Промпт: панельная пятиэтажка (5 стадий стройки)

К промпту приложить `panel5-layout.png`: серые ромбы — пятно застройки 2×3 клетки, пунктир — углы здания и примерная высота стен.

## Лето

```
Pixel art building sprite sheet for an isometric city-builder game.
ONE horizontal strip of 5 frames on a fully TRANSPARENT background (PNG with alpha, no backdrop, no blur, no glow, no vignette, no drop shadows on the ground, no text, no labels, no numbers).

Use the attached layout image as an exact guide: each frame is drawn exactly on top of its grey diamond footprint, same position and same size in all 5 frames. Frames are evenly spaced and never touch each other.

PROJECTION — very important:
- strict 2:1 pixel-art isometric (dimetric): every ground edge goes 2 pixels across for 1 pixel down (about 26.6°), NOT true 30° isometric;
- all vertical edges are perfectly vertical;
- the footprint is a RECTANGLE 2×3 cells, not a square: the front-left wall is SHORT (2 cells), the front-right wall is LONG (3 cells);
- nothing sticks out beyond the left and right corners of the footprint by more than a few pixels;
- NO ground slab, NO soil thickness, NO raised platform under the building: the building stands directly on the flat diamond; the bottom corner of the footprint is the lowest pixel of the frame.

LIGHT: sun from the top-left. The front-left wall is the LIGHT side, the front-right wall is the SHADED side. Same light in all frames.

STYLE: cozy detailed pixel art, crisp pixels, limited palette, dark 1-pixel outline, no anti-aliasing, no gradients, no photo textures. Russian post-Soviet town, summer.

THE BUILDING (frame 5) — a Soviet 5-storey prefab panel apartment block ("khrushchyovka"):
- exactly 5 floors, light grey-beige concrete panels with visible panel seams, flat roof;
- the SHORT front-left wall (light side) is the main facade with TWO building entrances at 1/4 and 3/4 of its length: metal doors with small concrete canopies, a step, a bench next to one entrance;
- the LONG front-right wall (shaded side) has rows of balconies on floors 2–5: some open with laundry or flower boxes, some glazed;
- windows varied: dark, warm yellow lit, with curtains;
- roof: low parapet, small elevator machine room box, 2 ventilation shafts, a roof hatch, 1–2 TV antennas;
- a narrow strip of asphalt and grass right at the foot of the walls, inside the footprint.

THE 5 FRAMES, left to right (same footprint, same scale):
1. SITE — the footprint fenced with a low construction fence (corrugated metal sheets or wooden boards), a small construction trailer (site cabin), a pile of materials, a wooden sign board without text. Ground: trampled soil and grass.
2. PIT — a rectangular excavation pit filling most of the footprint, brown soil walls, piles of dug soil inside the fence, a small excavator parked at the edge (fits within the footprint).
3. FOUNDATION — a grey concrete foundation slab on the footprint with protruding rebar at the corners, formwork boards, a stack of concrete panels.
4. WALLS — an unfinished grey concrete box about 3 floors high: empty window openings without glass, rebar sticking out of the top, a stack of panels and a small mobile crane or scaffolding that stays inside the footprint. No roof yet.
5. DONE — the finished building described above.

Keep the building, fence and all props strictly inside the footprint area of each frame.
```

## Зима

Отдельный запрос в **том же диалоге**, к нему приложить готовую летнюю ленту:

```
Make the WINTER version of this exact sprite sheet. Keep EVERYTHING identical — same frames, same positions, same sizes, same outlines, same transparent background, same 2:1 projection — and only add winter:
snow on the flat roof and parapet, snow caps on canopies, balcony rails, fence, trailer and material piles; the ground inside the footprint covered with snow with trampled paths to the entrances; icicles on a few canopies; the pit with snow on its edges; frosty glass on windows; no laundry on balconies. Do not move or redraw anything else. No background, no glow, no text.
```

## Что проверить до отправки мне

1. Фон прозрачный (в просмотрщике — «шахматка», а не цветной фон).
2. 5 кадров в одну строку, не касаются друг друга.
3. Короткая стена слева (2 клетки), длинная справа (3 клетки), подъезды на левой стене.
4. Под зданием нет «плиты» с толщиной: нижний угол участка — самая нижняя точка кадра.
5. Летняя и зимняя ленты совпадают по положению кадров.
