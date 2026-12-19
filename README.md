# Holdout

A bridge-runner shooter in the style of those "can your army survive?" mobile ads, except you can actually play it.
Your squad marches down a bridge, firing on its own. Steer to walk through the right gates (shooting a gate raises
its number), shoot barrels open for better guns and more troops, hold off the zombie horde, then take down the Brute.
Coins from each run buy upgrades (starting soldiers, damage).

- `npm run dev`: hot-reloading desktop app (Electron)
- `npm run web`: browser only, at http://localhost:5399
- `npm start`: build and run the desktop app
- `npm run dist`: package `release/mac-arm64/Holdout.app`
- `npm test`: engine tests, plus a balance report from a bot playing levels 1–12

The simulation lives in `src/engine/game.ts` (pure, fixed-step, testable); `src/render/renderer.ts` draws it on a
canvas with a simple perspective camera. Controls: drag anywhere, or ←/→ (A/D); Esc pauses.

Icons: `npx electron scripts/icon.cjs`. Screenshots of a scripted run: `npx vite build && npx electron scripts/shot.cjs <outDir>`.
