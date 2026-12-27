import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { initHandlers } from './ipc/handlers'
import { configureAutoUpdater } from './updater'
import { closeAllSessions } from './terminal/interactive-session'

// Enable Chromium DevTools Protocol for Playwright E2E tests.
// When pnpm hoisting is active, this call may go through the compatibility
// shim (node_modules/electron/index.js) which buffers it and replays it on
// the real app object once browser_init has populated Module._cache['electron'].
if (process.env['SHOPFLOOR_E2E']) {
  app.commandLine.appendSwitch('remote-debugging-port', '0')
}


function createWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    title: 'Shopfloor',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

void app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.shopfloor')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Register all IPC handlers
  initHandlers()

  const mainWindow = createWindow()
  configureAutoUpdater(mainWindow)

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// M4-04: no orphaned shell processes should survive the app closing —
// kills every open interactive terminal session, independently of each
// other, before the app actually exits (also covers Cmd+Q on macOS, which
// window-all-closed alone wouldn't catch).
app.on('before-quit', () => {
  closeAllSessions()
})
