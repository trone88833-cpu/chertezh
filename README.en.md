# ЧЕРТЁЖ (Chertezh) — a teaching game engine where you can see everything

**Play — [in Telegram](https://t.me/chertezh_engine_bot/engine)** · **Watch the video:** _link on video release day_ · **Questions — Telegram channel:** _link on video release day_ · [Русский](README.md)

**What it is.** A small browser game engine built after the structure of RAGE, the engine Rockstar uses for its
games. It exists to understand how a big game engine works inside, not to make real games. Everything that is
normally hidden is visible: where the order "spawn a car" goes, what the engine reads from disk, which 100 of a
thousand sounds reach the speakers, which layers a frame is built from. The interface and docs are in Russian.

**Not affiliated with Rockstar Games or Take-Two Interactive.** No models, sounds or code from their games are
included. What is known about their engine comes from public sources — talks, patents, job posts, interviews,
frame analyses — and every fact in the [map](docs/карта/README.md) says where it comes from.

> Built with an AI assistant, step by step along the chapters of the video. Every decision is checked against the sources in the map.

## Run it

Node.js 20+:

```
npm install
npm run dev        # http://127.0.0.1:5190   (/?editor=1 — the editor from the video)
```

Each chapter of the video has a git tag: `stage-0-osnova` … `stage-8-predel`. `git checkout stage-4-zvuk` gives
you the engine exactly as it was in chapter 4 (sound).

## Author and license

Author — Den Druzh.

Code — MIT ([LICENSE](LICENSE)). Sounds, music and fonts keep their own licenses, listed in [CREDITS.md](CREDITS.md);
CC BY-SA files stay CC BY-SA.
