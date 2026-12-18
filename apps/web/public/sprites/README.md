# Спрайты

Кладите сюда PNG по ТЗ из `docs/ART_SPEC.md`:

```
summer/ground/grass_0.png …
summer/buildings/panel5/done.png …
winter/…   (необязательно — без зимнего спрайта берётся летний)
```

Потом `pnpm sprites` (или держите запущенным `pnpm sprites:watch`) и в игре Debug → «Перечитать спрайты».
Файлы `atlas-*.png/json` собираются автоматически, руками их не трогать.
