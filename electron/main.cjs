const { app, BrowserWindow, shell } = require('electron')
const path = require('node:path')

const DEV_URL = process.env.VITE_DEV_URL

function createWindow() {
  // Portrait, like the phone game it is.
  const win = new BrowserWindow({
    width: 540,
    height: 940,
    minWidth: 380,
    minHeight: 640,
    title: 'Holdout',
    backgroundColor: '#10251a',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 14 },
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  if (DEV_URL) win.loadURL(DEV_URL)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

app.whenReady().then(() => {
  // Packaged builds get the icon from the bundle; `npm run dev` needs it set by hand.
  if (!app.isPackaged && process.platform === 'darwin') app.dock?.setIcon(path.join(__dirname, '..', 'build', 'icon.png'))
  createWindow()
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
})
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit())
