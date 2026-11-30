# Чьё и на каких условиях

Всё в движке — своё или со свободной лицензией. Ничего из чужих игр: ни моделей, ни звуков,
ни текстур, ни кода, ни логотипов. Имя движка задаётся в одном месте: `src/config.ts` (`ENGINE_NAME`).

## Наше

- Весь код в `src/` и `tools/`, все модели (стол, манекены, цеха), все экраны и подписи — сделаны здесь.
- Формула «имя → число» — общеизвестный алгоритм Боба Дженкинса «one-at-a-time» (публичный, 1997).
  Проверочные числа: «купе» = 3 469 732 026, «водитель» = 1 536 895 066, «седан» = 1 926 779 070.
- Размеры стола для настольного тенниса — по правилам ITTF (2,74 × 1,525 м, высота 76 см, сетка 15,25 см).

## Библиотеки

| Что | Зачем | Лицензия |
|---|---|---|
| three.js 0.187 | рисует картинку (WebGL) | MIT |
| Rapier 3D (`@dimforge/rapier3d-compat` 0.21) | считает столкновения и тела | Apache-2.0 |
| Vite 8 | собирает сайт | MIT |
| TypeScript 5 | проверка кода | Apache-2.0 |
| playwright-core | покадровая запись (управляет установленным Chrome, браузеры не качает) | Apache-2.0 |

## Шрифты (оба с кириллицей, лицензия SIL Open Font License 1.1)

| Шрифт | Где | Откуда |
|---|---|---|
| Inter | интерфейс редактора | `@fontsource/inter` (Rasmus Andersson, OFL 1.1) |
| JetBrains Mono | числа, консоль, коды | `@fontsource/jetbrains-mono` (JetBrains, OFL 1.1) |
| Unbounded | (этапы 0–1, неоновый вид) | `@fontsource/unbounded` (NaN, OFL 1.1) |

## Звук и музыка

Все записи взяты из открытого доступа со свободной лицензией. Обработаны нашими программами
(`tools/engine-grains.py`, `tools/sound-build.py`): моно, нарезка, громкость. Обработанные записи
под CC BY-SA распространяются на тех же условиях (CC BY-SA), с указанием автора.

| Файл в движке | Что это | Источник | Автор | Лицензия |
|---|---|---|---|---|
| `snd/engine_sedan.*` | мотор седана: запись выхлопа V8 на месте, нарезана на зёрна | Wikimedia Commons, «Maserati GranTurismo S Exhaust.ogg» (с Freesound) | lmartins | CC BY 4.0 |
| `snd/engine_angry.*` | «злой мотор»: V10 газует на выставке, нарезан на зёрна | Wikimedia Commons, «Lexus LFA revving 1LR-GUE (2009).ogg» | Altair78 | CC BY-SA 4.0 |
| `snd/step_*`, `glass_*`, `metal_heavy_*`, `ball_*` | шаги, стекло, металл, удары мяча | Kenney «Impact Sounds» (kenney.nl) | Kenney | CC0 |
| `snd/bird_*` | песня певчей овсянки (воробей) | Wikimedia Commons, «Melospiza melodia - Song Sparrow» XC99569 и XC129258 (xeno-canto) | Jonathon Jongsma | CC BY-SA 3.0 |
| `snd/cricket_loop` | сверчок | Wikimedia Commons, «Field cricket Gryllus pennsylvanicus.ogg» | Thatcher | CC BY-SA 3.0 |
| `snd/creak_*`, `ac_hum_loop`, `leaves_loop`, `traffic_far_loop` | скрип, гул кондиционера, листва, дальний поток | синтез нашей программой | — | наше |

Скачаны, но не используются: записи моторов Kia Ceed, Nissan Juke, Chevrolet Chevelle, Audi S8
(Wikimedia Commons, CC BY 3.0) — в них фоновая музыка или шум; Chrysler 225 Slant Six (CC BY-SA 4.0).
