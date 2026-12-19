// Drives the built app and saves screenshots: `npx electron scripts/shot.cjs <outDir>`
const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')

const out = process.argv[process.argv.length - 1]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true })
  const win = new BrowserWindow({ width: 430, height: 880, show: false, paintWhenInitiallyHidden: true, webPreferences: { partition: 'shot', backgroundThrottling: false } })
  await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  const js = (code) => win.webContents.executeJavaScript(code)
  const snap = async (name) => {
    const img = await win.webContents.capturePage()
    fs.writeFileSync(path.join(out, name + '.png'), img.toPNG())
    console.log('saved', name)
  }
  const key = (type, k) => js(`window.dispatchEvent(new KeyboardEvent('${type}', { key: '${k}' }))`)
  await js(`localStorage.setItem('holdout-save-v1', JSON.stringify({ level: Number(${JSON.stringify(process.env.LEVEL || '1')}), coins: 260, best: 0, recruits: Number(${JSON.stringify(process.env.UP || '1')}), firepower: Number(${JSON.stringify(process.env.UP || '0')}) }))`)
  await win.reload()
  await sleep(700)
  await snap('0-home')
  await js(`document.querySelector('.btn.play').click()`)
  await sleep(600)
  await snap('1-start')
  await key('keydown', 'Enter')
  // Weave left and right so the shots show gates, barrels and the horde.
  const plan = [['a', 1200], ['d', 900], ['a', 700], ['d', 1500]]
  let t = 0
  for (const [k, ms] of plan) {
    await key('keydown', k)
    await sleep(ms)
    await key('keyup', k)
    t += ms
  }
  await snap('2-run')
  await sleep(2500)
  await snap('3-run')
  for (let i = 0; i < 90; i++) {
    await sleep(1000)
    const done = await js(`!!document.querySelector('.result')`)
    const boss = await js(`!!document.querySelector('.progress-fill') && parseFloat(document.querySelector('.progress-fill').style.width) > 99`)
    if ((boss && i % 3 === 0) || (process.env.EVERY && i % Number(process.env.EVERY) === 0)) await snap('4-t' + String(i).padStart(2, '0'))
    if (done) break
  }
  await sleep(600)
  await snap('5-end')
  app.quit()
})
