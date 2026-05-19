const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const si = require('systeminformation');

function createWindow() {
    const win = new BrowserWindow({
        width: 800,
        height: 600,
        titleBarStyle: 'hidden',
        trafficLightPosition: { x: 10, y: 10 },
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        },
        backgroundColor: '#1e1e1e'
    });

    win.loadFile('index.html');
}

app.whenReady().then(() => {
    createWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// IPC Handlers for System Info
ipcMain.handle('get-cpu-metrics', async () => {
    const load = await si.currentLoad();
    return load;
});

ipcMain.handle('get-memory-metrics', async () => {
    const mem = await si.mem();
    return mem;
});

ipcMain.handle('get-disk-metrics', async () => {
    const fsSize = await si.fsSize();
    return fsSize;
});

ipcMain.handle('get-network-metrics', async () => {
    const networkStats = await si.networkStats();
    return networkStats;
});

ipcMain.handle('get-gpu-metrics', async () => {
    const graphics = await si.graphics();
    return graphics;
});

// Detailed Metrics Handlers
ipcMain.handle('get-cpu-details', async () => {
    const cpu = await si.cpu();
    const speed = await si.cpuCurrentSpeed();
    const temp = await si.cpuTemperature();
    const currentLoad = await si.currentLoad();
    const processes = await si.processes();
    return { cpu, speed, temp, currentLoad, processes };
});

ipcMain.handle('get-disk-details', async () => {
    const diskLayout = await si.diskLayout();
    const disksIO = await si.disksIO();
    return { diskLayout, disksIO };
});

ipcMain.handle('get-network-details', async () => {
    const interfaces = await si.networkInterfaces();
    return interfaces;
});

ipcMain.handle('get-processes', async () => {
    const processes = await si.processes();
    return processes;
});

// Protected system processes that cannot be killed
const PROTECTED_PROCESSES = ['kernel_task', 'launchd', 'WindowServer', 'syslogd', 'UserEventAgent', 'kextd', 'fseventsd', 'loginwindow', 'dock', 'Finder', 'systemstats', 'coreduetd', 'cfprefsd'];

ipcMain.handle('kill-process', async (event, pid) => {
    try {
        // Validate PID is a positive integer
        if (!Number.isInteger(pid) || pid <= 0) {
            return { success: false, error: 'Invalid PID' };
        }

        // Check if this is a protected system process (by PID 1 = launchd)
        if (pid === 1) {
            return { success: false, error: 'Cannot kill system process' };
        }

        process.kill(pid);
        return { success: true };
    } catch (e) {
        console.error(`Failed to kill process ${pid}:`, e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('get-battery-metrics', async () => {
    try {
        const battery = await si.battery();
        return battery;
    } catch (e) {
        console.error('Failed to get battery metrics:', e);
        return { hasBattery: false };
    }
});

ipcMain.handle('resize-window', async (event, { width, height, alwaysOnTop }) => {
    try {
        // Validate and clamp dimensions
        const minWidth = 200, maxWidth = 2000;
        const minHeight = 150, maxHeight = 1500;

        if (typeof width !== 'number' || typeof height !== 'number') {
            return { success: false, error: 'Invalid dimensions' };
        }

        const safeWidth = Math.max(minWidth, Math.min(maxWidth, Math.round(width)));
        const safeHeight = Math.max(minHeight, Math.min(maxHeight, Math.round(height)));

        const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
        if (!win) {
            return { success: false, error: 'No window found' };
        }

        win.setSize(safeWidth, safeHeight, true);
        win.setAlwaysOnTop(alwaysOnTop === true);
        return { success: true, width: safeWidth, height: safeHeight };
    } catch (e) {
        console.error('Failed to resize window:', e);
        return { success: false, error: e.message };
    }
});

