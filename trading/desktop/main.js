// Desktop-Hülle: zeigt dieselbe Seite wie die Website in einem eigenen Fenster.
const { app, BrowserWindow, shell, Menu } = require('electron');
const path = require('path');

if (!app.requestSingleInstanceLock()) app.quit();

function open() {
  const win = new BrowserWindow({
    width: 1180, height: 860, minWidth: 380, minHeight: 560,
    backgroundColor: '#101418', autoHideMenuBar: true, title: 'Krypto-Bot',
    icon: path.join(__dirname, 'app', 'icon-512.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  // Fremde Links gehören in den normalen Browser, nicht in dieses Fenster.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

app.on('second-instance', () => {
  const w = BrowserWindow.getAllWindows()[0];
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});
app.whenReady().then(open);
app.on('window-all-closed', () => app.quit());
