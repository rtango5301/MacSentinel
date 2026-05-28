const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sys', {
    getCPU: () => ipcRenderer.invoke('get-cpu-metrics'),
    getMemory: () => ipcRenderer.invoke('get-memory-metrics'),
    getDisk: () => ipcRenderer.invoke('get-disk-metrics'),
    getNetwork: () => ipcRenderer.invoke('get-network-metrics'),
    getGPU: () => ipcRenderer.invoke('get-gpu-metrics'),

    // Detailed APIs
    getCPUDetails: () => ipcRenderer.invoke('get-cpu-details'),
    getDiskDetails: () => ipcRenderer.invoke('get-disk-details'),
    getNetworkDetails: () => ipcRenderer.invoke('get-network-details'),

    // Process Hunter
    getProcesses: () => ipcRenderer.invoke('get-processes'),
    killProcess: (pid) => ipcRenderer.invoke('kill-process', pid),

    // Battery
    getBattery: () => ipcRenderer.invoke('get-battery-metrics'),

    // Window control
    resizeWindow: (opts) => ipcRenderer.invoke('resize-window', opts),
    hideToMenuBar: () => ipcRenderer.invoke('hide-to-menu-bar')
});
