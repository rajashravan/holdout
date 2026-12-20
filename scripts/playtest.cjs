// Plays the built game in real time like a decent player, logging what happens and frame times.
// `npx electron scripts/playtest.cjs <outDir>`; env: LEVEL, UP (upgrades), W/H (viewport), FLAT=1, POLICY=smart|lazy
const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')

const out = process.argv[process.argv.length - 1]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const LEVEL = Number(process.env.LEVEL || 1)
const UP = Number(process.env.UP || 0)

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true })
  const W = Number(process.env.W || 430)
  const H = Number(process.env.H || 880)
  const win = new BrowserWindow({ width: W, height: H, show: false, paintWhenInitiallyHidden: true, webPreferences: { partition: 'pt' + Date.now(), backgroundThrottling: false } })
  await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { search: 'debug' + (process.env.FLAT ? '&flat' : '') })
  const js = (code) => win.webContents.executeJavaScript(code)
  let shots = 0
  const snap = async (name) => {
    const img = await win.webContents.capturePage()
    fs.writeFileSync(path.join(out, String(shots++).padStart(2, '0') + '-' + name + '.png'), img.toPNG())
  }
  await js(`localStorage.setItem('holdout-save-v1', JSON.stringify({ level: ${LEVEL}, coins: 0, best: 0, recruits: ${UP}, firepower: ${UP}, grenades: ${Number(process.env.GREN || 0)} })); localStorage.setItem('holdout-muted','1')`)
  await win.reload()
  await sleep(600)
  await js(`document.querySelector('.btn.play').click()`)
  await sleep(500)
  // Frame-time probe and a human-ish policy running inside the page (reaction lag ~150ms via update rate).
  await js(`(() => {
    window.__frames = []
    let last = performance.now()
    const tick = (t) => { window.__frames.push(t - last); last = t; requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
    const policy = ${JSON.stringify(process.env.POLICY || 'smart')}
    const apply = (gs, n) => Math.round(Math.max(0, gs.op === 'mul' ? n * Math.round(gs.value) : n + Math.round(gs.value)))
    window.__log = []
    setInterval(() => {
      const s = window.__holdout.game()
      if (s.status !== 'playing') return
      const q = s.squad
      let tx = 0
      if (policy === 'smart') {
        const gates = s.gates.filter((g) => !g.passed && g.z > q.z && g.z - q.z < 16)
        const barrel = s.barrels.find((b) => !b.broken && b.z > q.z && b.z - q.z < 18)
        const boss = s.bosses.filter((b) => b.awake && !b.dead).sort((a, b) => a.z - b.z)[0]
        const horde = s.zombies.filter((z) => !z.dead && z.awake && z.z - q.z < 10 && z.z > q.z)
        if (gates.length) {
          const z = Math.min(...gates.map((g) => g.z))
          const row = gates.filter((g) => g.z === z)
          const best = row.reduce((a, b) => (apply(b, q.count) > apply(a, q.count) ? b : a))
          tx = (best.x0 + best.x1) / 2
        } else if (boss) tx = boss.x
        else if (horde.length > 4) tx = horde.reduce((a, z) => a + z.x, 0) / horde.length
        else if (barrel) tx = barrel.x
      }
      q.targetX = tx
      // Grenades: at a dense horde close in, or a boss on top of the squad. Click the real button.
      const close = s.zombies.filter((z) => !z.dead && z.z - q.z > 2.5 && z.z - q.z < 9).length
      const bossNear = s.bosses.some((b) => b.awake && !b.dead && b.z - q.z < 4)
      if ((close > 6 || bossNear) && s.grenadeCooldown <= 0 && s.grenades > 0) { window.__boomAt = performance.now(); document.querySelector('.grenade-btn')?.click() }
    }, 150)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  })()`)
  const t0 = Date.now()
  let lastAwake = 0
  let dangerSnap = false
  let booms = 0
  for (let i = 0; i < 240; i++) {
    await sleep(500)
    const st = await js(`(() => { const s = window.__holdout.game(); const f = window.__frames.splice(0); f.sort((a,b)=>a-b);
      return { status: s.status, n: s.squad.count, z: Math.round(s.squad.z), arena: s.arenaZ, w: s.squad.weapon, kills: s.kills,
        bosses: s.bosses.map(b => b.kind[0] + (b.final?'F':'m') + (b.dead?'x':b.awake?Math.round(100*b.hp/b.maxHp)+'%':'-')).join(' '),
        awake: s.bosses.filter(b => b.awake && !b.dead).length,
        fpsMed: f.length ? Math.round(1000 / f[Math.floor(f.length/2)]) : 0, worst: f.length ? Math.round(f[f.length-1]) : 0,
        zombies: s.zombies.filter(z=>!z.dead).length, gren: s.grenades, bullets: s.bullets.length } })()`)
    console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(st))
    if (i === 6 || i === 10 || i === 16 || i === 30) await snap('run')
    if (st.awake > lastAwake) await snap('boss')
    const boom = await js(`window.__boomAt && performance.now() - window.__boomAt > 600 && performance.now() - window.__boomAt < 1100 ? (window.__boomAt = 0, true) : false`)
    if (boom && booms++ < 3) await snap('grenade')
    if (!dangerSnap && (await js(`!!document.querySelector('.stage.danger')`))) { dangerSnap = true; await snap('danger') }
    lastAwake = st.awake
    if (st.status !== 'playing') {
      await snap('finish')
      await sleep(2800)
      await snap(st.status)
      break
    }
  }
  app.quit()
})
