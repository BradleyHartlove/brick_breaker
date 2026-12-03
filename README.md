# Brick Breaker

A classic arcade brick breaker (breakout) that runs entirely in the browser — no build step, no dependencies.

## Play

Open `index.html` in any modern browser, or serve the folder:

```sh
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Controls

| Input | Action |
| --- | --- |
| `←` / `→` or `A` / `D` | Move paddle |
| Mouse / touch | Move paddle |
| `Space` | Launch ball / pause / resume / start |
| `P` | Pause / resume |
| `R` | Restart game |
| `M` | Mute sounds |

## Rules

- Clear every brick to advance to the next level (5 levels).
- Upper rows are armored (2 hits) from level 3.
- You have 3 lives; the ball speeds up each level.
- Score rewards higher rows and armored bricks; level clear bonus 250 × level.
- High score is kept in `localStorage`.

## Files

- `index.html` — markup and HUD
- `style.css` — cabinet/HUD styling
- `game.js` — game logic, physics, particles, WebAudio sound effects
