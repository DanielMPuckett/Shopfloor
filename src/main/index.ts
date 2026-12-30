import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { initHandlers } from './ipc/handlers'
import { recoverRunsAfterRestart } from './pipeline/run-recovery'
import { configureAutoUpdater } from './updater'
import { openLink } from './open-link'
import { providerRegistry } from './providers/registry'
import { closeAllSessions } from './terminal/interactive-session'
import { appVault, clearCopied, lockWhenAway } from './vault/app-vault'
import { flushAstServices } from './yaml/ast-service'
import icon from '../../build/icon.png?asset'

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
    // Windows and macOS take it from the installed program.
    ...(process.platform === 'linux' && { icon }),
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
    openLink(details.url)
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
  // One Shopfloor per user-data folder. Startup recovery below treats every
  // unfinished run as interrupted, so a second copy would fail the first
  // copy's live runs and start its queued ones again.
  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }
  app.on('second-instance', () => {
    const [existing] = BrowserWindow.getAllWindows()
    if (existing == null) {
      createWindow()
      return
    }
    if (existing.isMinimized()) existing.restore()
    existing.focus()
  })

  electronApp.setAppUserModelId('com.shopfloor')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Register all IPC handlers
  const { automaticStarts, globalDb, getProjectDb } = initHandlers()
  // Not when the registry is loaded: tests load it too, and must not start
  // looking for the AI tools and sign-ins on the computer they run on.
  providerRegistry.startPolling()

  const mainWindow = createWindow()
  // Must stay in the same tick as the two calls above: no IPC request can be
  // handled in between, so no run of this session can exist yet.
  recoverRunsAfterRestart({ globalDb, getProjectDb, win: mainWindow })
  automaticStarts.begin()
  app.on('before-quit', () => automaticStarts.end())
  lockWhenAway()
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
  flushAstServices()
  closeAllSessions()
  appVault().lock()
  void clearCopied()
})
