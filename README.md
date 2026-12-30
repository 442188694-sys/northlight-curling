# Northlight Curling

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/442188694-sys/northlight-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/442188694-sys/northlight-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

Entered in [Make the best curling game](https://make.fun/bounty/best-curling-game-20261228-2125) on make.fun.

An original top-down curling game for desktop browsers. Play four ends against the Aurora AI, eight stones per team per end, with aiming, curl selection, power charging, sweeping, stone collisions, guards, takeouts, hammer changes and end-by-end scoring.

## Play locally

```sh
node serve.ts
```

Then open <http://localhost:8080>.

## Controls

- Mouse or ↑ / ↓: aim
- A / D: choose curl; S: straight
- Hold Space or mouse: charge power
- Release: throw
- Hold Space or mouse while your stone slides: sweep
- P: pause · R: restart · M: mute · H: help

The game is static files under `game/` and runs offline with no network requests. `main.ts` hands the entry in by copying `game/` and `screenshots/` to the output directory and writing `dossier.json` with the vendored make.fun library.
