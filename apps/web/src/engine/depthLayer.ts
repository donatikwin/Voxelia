import { Container } from 'pixi.js';

/** Объект слоя с глубиной (см. buildingView.ts — как считается глубина). */
type Depthed = Container & { __depth?: number; __light?: boolean };

/**
 * Слой объектов, упорядоченный по глубине ВРУЧНУЮ.
 *
 * Почему не zIndex: в Pixi v8 любое изменение zIndex включает сортировку всего слоя и заставляет
 * перестроить весь список отрисовки. Жители двигаются каждый кадр — значит, каждый кадр
 * пересортировывались тысячи деревьев (на телефоне это десятки миллисекунд).
 *
 * Здесь: неподвижные объекты (деревья, полосы зданий) вставляются один раз бинарным поиском,
 * движущиеся (жители) сдвигаются только на соседние позиции, когда реально обгоняют соседа по глубине.
 * Слой — отдельная группа отрисовки: перестройка его списка не трогает землю и тени.
 */
export class DepthLayer extends Container {
  constructor() {
    super();
    this.sortableChildren = false;
    this.isRenderGroup = true;
  }

  static depthOf(o: Container) { return (o as Depthed).__depth ?? 0; }

  /** Освещение (время суток): цвет-множитель для всех объектов слоя, кроме источников света. */
  private shadeColor = 0xffffff;
  setShade(color: number) {
    if (color === this.shadeColor) return;
    this.shadeColor = color;
    for (const ch of this.children as Depthed[]) if (!ch.__light) ch.tint = color;
  }

  /** Пометить объект как источник света: ночь его не затемняет (окна, фонари). */
  static markLight(o: Container) { (o as Depthed).__light = true; }

  /** Индекс, куда вставить объект с глубиной d (после всех с глубиной ≤ d). */
  private upperBound(d: number) {
    const ch = this.children as Depthed[];
    let lo = 0, hi = ch.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if ((ch[m].__depth ?? 0) <= d) lo = m + 1; else hi = m; }
    return lo;
  }

  /** Добавить объект с глубиной d. */
  put<T extends Container>(o: T, d: number): T {
    (o as Depthed).__depth = d;
    if (!(o as Depthed).__light) o.tint = this.shadeColor;
    if (o.parent === this) this.removeChild(o);
    this.addChildAt(o, this.upperBound(d));
    return o;
  }

  /**
   * Добавить пачку объектов за одно упорядочивание (деревья нового чанка):
   * вставка по одному стоила бы O(n) на каждый — при отдалении это тысячи вставок.
   */
  putMany(items: [Container, number][]) {
    for (const [o, d] of items) {
      (o as Depthed).__depth = d;
      if (!(o as Depthed).__light) o.tint = this.shadeColor;
      this.addChild(o);
    }
    const byDepth = (a: Depthed, b: Depthed) => (a.__depth ?? 0) - (b.__depth ?? 0);
    (this.children as Depthed[]).sort(byDepth); // стабильная сортировка: равные остаются в порядке вставки
    if (this.renderGroup) this.renderGroup.structureDidChange = true;
  }

  /** Обновить глубину движущегося объекта: сдвиг только если он обогнал соседа. */
  move(o: Container, d: number) {
    const ob = o as Depthed;
    if (ob.parent !== this) { this.put(o, d); return; }
    ob.__depth = d;
    const ch = this.children as Depthed[];
    const i = ch.indexOf(ob);
    let j = i;
    while (j > 0 && (ch[j - 1].__depth ?? 0) > d) j--;
    if (j === i) while (j < ch.length - 1 && (ch[j + 1].__depth ?? 0) <= d) j++;
    if (j !== i) this.setChildIndex(ob, j);
  }
}
