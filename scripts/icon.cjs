// Renders scripts/icon.html to build/icon.png (1024×1024, rounded, for macOS) and
// public/icons/* (full-bleed squares, for phones, which round the corners themselves): `npx electron scripts/icon.cjs`
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

app.whenReady().then(async () => {
  const root = path.join(__dirname, '..')
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, useContentSize: true, enableLargerThanScreen: true, webPreferences: { offscreen: true, zoomFactor: 1 } })
  const capture = async () => {
    await new Promise((r) => setTimeout(r, 800))
    return win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 })
  }
  await win.loadFile(path.join(__dirname, 'icon.html'))
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), (await capture()).resize({ width: 1024, height: 1024 }).toPNG())
  await win.webContents.executeJavaScript("document.body.className = 'bleed'")
  const bleed = await capture()
  fs.mkdirSync(path.join(root, 'public', 'icons'), { recursive: true })
  for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]])
    fs.writeFileSync(path.join(root, 'public', 'icons', name), bleed.resize({ width: size, height: size, quality: 'best' }).toPNG())
  app.quit()
})
