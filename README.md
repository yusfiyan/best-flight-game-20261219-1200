# best-flight-game-20261219-1200

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/yusfiyan/best-flight-game-20261219-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/yusfiyan/best-flight-game-20261219-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

## CROSSWIND COURIER

An island mail run in a chase view: take off from strip A with 3 mail sacks, thread 12 rings in order, drop one sack on each of 3 island targets, then land at strip C. Every system feeds the next: throttle makes speed, speed makes lift, and the sacks you still carry raise your stall speed — so a late drop is paid for in stall margin on the next low ring.

- **12 rings in order**, diameter shrinking 80 m → 40 m at 300–1200 ft; score 100 + up to 50 for a centered pass; skipping the active ring costs −150 and is shown on the HUD.
- **Stall by cargo**: stall speed 52 kt empty, +4 kt per sack aboard (64 kt with all 3), with a stall-margin gauge against current speed; below stall the nose drops, the airframe buffets and "STALL" warns until speed recovers past stall + 8 kt.
- **3 wind layers + gust**: 8 kt from 270° below 500 ft, 14 kt from 300° at 500–1000 ft, 22 kt from 330° above 1000 ft, plus a ±5 kt sinusoidal gust — rings sit in different layers, so altitude choice trades calm air against drift.
- **Moving storm cell**: inside its radius, turbulence shakes pitch and roll and drag rises; cutting through saves fuel and time but spoils ring and drop accuracy.
- **Fuel by throttle**: 180 units, burn = 0.18 + 0.5 × throttle^1.6 per second (≈6.5 min at 0.7 throttle, ≈4.4 min at full); out of fuel you can still glide in, but there is no go-around.
- **Mail drops**: sacks fall under gravity with the current layer's wind drift; drop score 200 − 2 × distance in metres, +50 bullseye inside 25 m.
- **PAPI landing, graded on three numbers**: sink rate (fpm), alignment to the strip heading (degrees) and touchdown zone (metres from the 150 m ideal point), grade = 100 − max(0, (sink − 150) / 10) − 4 × alignment − 0.15 × |zone − 150|, with 2-white-2-red PAPI lights on the glidepath.
- **3 island strips**, 600 m each (headings 090°, 140°, 270°) over deterministic island terrain; mission score: rings 1800 + drops 750 + landing 500 + fuel 200 + time 200 = 3450.
- Keyboard + mouse (arrows/WASD pitch and roll, Shift/Ctrl or mouse wheel throttle, Space drop, X skip ring, mouse steers), fixed 1/60 s simulation, no network requests, no external assets.

Validation: the deterministic autopilot (`node tools/autopilot-check.mjs`) flies the whole mission — takeoff, 12/12 rings, 3 drops, landing — scoring 2535/3450 (73.5%) with 11.5% fuel left and a landing grade of 94. Screenshot staging lives at `?shot=cover|drop|storm|landing&seed=1`; `?autopilot=1` flies the validation mission in the browser.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. Hand in with:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=kgxbmb08&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
