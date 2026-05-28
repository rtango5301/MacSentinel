// User-configurable settings (persisted in localStorage)
const settings = {
    refreshRate: parseInt(localStorage.getItem('refreshRate')) || 1000,
    historyLength: parseInt(localStorage.getItem('historyLength')) || 60
};

let updateInterval = settings.refreshRate;
const historyBuffer = [];
let MAX_HISTORY = settings.historyLength;
let isTimeTraveling = false;
let currentSnapshot = null;
let mainLoopHandle = null;
let isMiniMode = false;
let hasBattery = false;
let isUpdating = false; // Guard flag to prevent async overlap

const MAX_STAT_SAMPLES = 3600; // Cap session stats at 1 hour of samples

// Session Statistics
const sessionStats = {
    peakCPU: 0,
    peakMemory: 0,
    cpuSamples: [],
    memorySamples: [],
    sessionStart: Date.now(),
    totalNetworkDown: 0,
    totalNetworkUp: 0,
    initialNetworkDown: null,
    initialNetworkUp: null
};

// Process Hunter filter
let processFilter = '';

// Helper to deep clone snapshot
const clone = (obj) => JSON.parse(JSON.stringify(obj));

// HTML escape helper to prevent injection
function escapeHtml(str) {
    if (typeof str !== 'string') return str;
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

async function updateCPU() {
    try {
        const load = await window.sys.getCPU();
        document.getElementById('cpu-load').innerText = Math.round(load.currentLoad) + '%';
        document.getElementById('cpu-cores').innerText = `${load.cpus.length} Cores`;

        // Zen Mode Breathing Speed
        // Map 0-100% load to 4s-0.5s duration
        const duration = 4 - (load.currentLoad / 100) * 3.5;
        document.body.style.setProperty('--breathing-speed', `${duration}s`);

        const barsContainer = document.getElementById('cpu-bars');
        // Initialize bars if needed
        if (barsContainer.children.length !== load.cpus.length) {
            barsContainer.innerHTML = '';
            load.cpus.forEach(() => {
                const bar = document.createElement('div');
                bar.className = 'cpu-bar';
                barsContainer.appendChild(bar);
            });
        }

        // Update bars
        const bars = barsContainer.children;
        load.cpus.forEach((cpu, i) => {
            if (bars[i]) {
                bars[i].style.height = `${Math.max(5, cpu.load)}%`;
            }
        });
    } catch (e) { console.error(e); }
}

async function updateMemory() {
    try {
        const mem = await window.sys.getMemory();
        const usedGB = (mem.active / 1024 / 1024 / 1024).toFixed(1);
        const totalGB = (mem.total / 1024 / 1024 / 1024).toFixed(1);
        const percent = (mem.active / mem.total) * 100;

        document.getElementById('mem-used').innerText = `${usedGB} GB`;
        document.getElementById('mem-total').innerText = `of ${totalGB} GB`;
        document.getElementById('mem-progress').style.width = `${percent}%`;
    } catch (e) { console.error(e); }
}

async function updateDisk() {
    try {
        const disks = await window.sys.getDisk();
        // Usually the first one is main, or filter by mount '/'
        const root = disks.find(d => d.mount === '/') || disks[0];

        if (root) {
            const usedGB = (root.used / 1024 / 1024 / 1024).toFixed(0);
            const totalGB = (root.size / 1024 / 1024 / 1024).toFixed(0);
            const freeGB = ((root.size - root.used) / 1024 / 1024 / 1024).toFixed(0);

            document.getElementById('disk-used').innerText = `${root.use.toFixed(0)}%`;
            document.getElementById('disk-free').innerText = `${freeGB} GB Free`;
            document.getElementById('disk-progress').style.width = `${root.use}%`;
        }
    } catch (e) { console.error(e); }
}

async function updateNetwork() {
    try {
        const net = await window.sys.getNetwork();
        // net is an array of interfaces? No, networkStats returns array.
        // We usually want the first active one or sum.
        // systeminformation networkStats returns array of stats for interfaces.

        // Let's sum up rx_sec and tx_sec, and also rx_bytes and tx_bytes
        let rx = 0;
        let tx = 0;
        let totalRx = 0;
        let totalTx = 0;

        if (Array.isArray(net)) {
            net.forEach(iface => {
                rx += iface.rx_sec;
                tx += iface.tx_sec;
                totalRx += iface.rx_bytes;
                totalTx += iface.tx_bytes;
            });
        }

        const formatSpeed = (bytes) => {
            if (bytes > 1024 * 1024) return (bytes / 1024 / 1024).toFixed(2) + ' MB/s';
            if (bytes > 1024) return (bytes / 1024).toFixed(2) + ' KB/s';
            return bytes.toFixed(2) + ' B/s';
        };

        const formatBytes = (bytes) => {
            if (bytes > 1024 * 1024 * 1024) return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
            if (bytes > 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
            return (bytes / 1024).toFixed(1) + ' KB';
        };

        document.getElementById('net-down').innerText = formatSpeed(rx);
        document.getElementById('net-up').innerText = formatSpeed(tx);
        document.getElementById('net-total-down').innerText = formatBytes(totalRx);
        document.getElementById('net-total-up').innerText = formatBytes(totalTx);
    } catch (e) { console.error(e); }
}

async function updateGPU() {
    try {
        const gpu = await window.sys.getGPU();
        // gpu.controllers is array
        if (gpu.controllers && gpu.controllers.length > 0) {
            const mainGPU = gpu.controllers[0]; // Usually integrated or main
            document.getElementById('gpu-name').innerText = mainGPU.model;
            if (mainGPU.vram) {
                document.getElementById('gpu-vram').innerText = `VRAM: ${mainGPU.vram} MB`;
            }
        }
    } catch (e) { console.error(e); }
}

async function updateBattery() {
    try {
        const battery = await window.sys.getBattery();
        const card = document.getElementById('battery-card');

        if (!battery.hasBattery) {
            card.style.display = 'none';
            hasBattery = false;
            return;
        }

        hasBattery = true;
        card.style.display = '';

        const pct = battery.percent || 0;
        document.getElementById('battery-percent').innerText = `${pct}%`;
        document.getElementById('battery-progress').style.width = `${pct}%`;

        let status = battery.isCharging ? '⚡ Charging' : '🔋 On battery';
        if (battery.acConnected && !battery.isCharging) status = '🔌 Plugged in';
        if (battery.timeRemaining && battery.timeRemaining > 0 && !battery.isCharging) {
            const hrs = Math.floor(battery.timeRemaining / 60);
            const mins = battery.timeRemaining % 60;
            status += ` • ${hrs}h ${mins}m left`;
        }
        document.getElementById('battery-status').innerText = status;

        // Color the progress bar based on level
        const fill = document.getElementById('battery-progress');
        if (pct <= 20) fill.style.backgroundColor = 'var(--accent-gpu)';
        else if (pct <= 50) fill.style.backgroundColor = 'var(--accent-disk)';
        else fill.style.backgroundColor = 'var(--accent-mem)';
    } catch (e) { console.error(e); }
}

// Temperature card DOM refs cached to avoid repeated queries
const tempCard = document.querySelector('.temp-card');

async function updateTemperature() {
    try {
        const details = await window.sys.getCPUDetails();
        const temp = details.temp;
        const mainTemp = (temp.main && temp.main > 0) ? temp.main : null;

        document.getElementById('temp-main').innerText = mainTemp ? `${Math.round(mainTemp)}°C` : 'N/A';

        let status = 'Unknown';
        if (mainTemp) {
            if (mainTemp < 50) status = 'Cool';
            else if (mainTemp < 70) status = 'Warm';
            else if (mainTemp < 85) status = 'Hot';
            else status = 'Critical!';
        }
        document.getElementById('temp-status').innerText = status;

        // Per-core temperature bars
        const barsContainer = document.getElementById('temp-bars');
        const cores = (temp.cores || []).filter(t => t > 0);

        if (cores.length > 0 && barsContainer.children.length !== cores.length) {
            barsContainer.innerHTML = '';
            cores.forEach(() => {
                const bar = document.createElement('div');
                bar.className = 'temp-bar';
                barsContainer.appendChild(bar);
            });
        }

        Array.from(barsContainer.children).forEach((bar, i) => {
            const coreTemp = cores[i];
            if (coreTemp == null) return;
            // Map 30–100°C → 5–100% height
            bar.style.height = `${Math.max(5, Math.min(100, ((coreTemp - 30) / 70) * 100))}%`;
            bar.classList.remove('temp-cool', 'temp-warm', 'temp-hot');
            if (coreTemp < 50) bar.classList.add('temp-cool');
            else if (coreTemp < 70) bar.classList.add('temp-warm');
            else bar.classList.add('temp-hot');
        });

        // Warning thresholds on temp card
        if (mainTemp > 85) {
            tempCard.classList.add('warning-critical');
            tempCard.classList.remove('warning-high');
        } else if (mainTemp > 75) {
            tempCard.classList.add('warning-high');
            tempCard.classList.remove('warning-critical');
        } else {
            tempCard.classList.remove('warning-high', 'warning-critical');
        }
    } catch (e) { console.error('Temperature update error:', e); }
}

// ── Sparklines ──────────────────────────────────────────────────────────────

function renderSparkline(canvas, data, color) {
    if (!canvas || data.length < 2) return;

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 200;
    const cssH = canvas.clientHeight || 36;

    canvas.width = cssW * dpr;
    canvas.height = cssH * dpr;

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const step = cssW / (data.length - 1);

    // Filled gradient area
    const gradient = ctx.createLinearGradient(0, 0, 0, cssH);
    gradient.addColorStop(0, color + '55');
    gradient.addColorStop(1, color + '08');

    ctx.beginPath();
    ctx.moveTo(0, cssH);
    data.forEach((v, i) => ctx.lineTo(i * step, cssH - (Math.min(100, v) / 100) * cssH));
    ctx.lineTo((data.length - 1) * step, cssH);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();

    // Line on top
    ctx.beginPath();
    data.forEach((v, i) => {
        const x = i * step;
        const y = cssH - (Math.min(100, v) / 100) * cssH;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
}

function updateSparklines() {
    if (historyBuffer.length < 2) return;
    const cpuData = historyBuffer.map(s => s.cpu.currentLoad);
    const memData = historyBuffer.map(s => (s.mem.active / s.mem.total) * 100);
    renderSparkline(document.getElementById('cpu-sparkline'), cpuData, '#007aff');
    renderSparkline(document.getElementById('mem-sparkline'), memData, '#34c759');
}

// Modal Logic
const modalOverlay = document.getElementById('modal-overlay');
const modalTitle = document.getElementById('modal-title');
const modalBody = document.getElementById('modal-body');
const modalClose = document.getElementById('modal-close');

let modalInterval = null;

function showModal(title, content) {
    // Clear any existing modal interval to prevent orphaned intervals
    if (modalInterval) {
        clearInterval(modalInterval);
        modalInterval = null;
    }
    modalTitle.innerText = title;
    modalBody.innerHTML = content;
    modalOverlay.classList.add('active');
}

function closeModal() {
    modalOverlay.classList.remove('active');
    if (modalInterval) {
        clearInterval(modalInterval);
        modalInterval = null;
    }
}

modalClose.addEventListener('click', closeModal);
modalOverlay.addEventListener('click', (e) => {
    if (e.target === modalOverlay) closeModal();
});

// Keyboard Shortcuts
document.addEventListener('keydown', (e) => {
    // Escape - Close modal
    if (e.key === 'Escape') {
        closeModal();
        return;
    }

    // Cmd/Ctrl + Z - Toggle Zen Mode
    if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        document.body.classList.toggle('zen-mode');
        return;
    }

    // Cmd/Ctrl + P - Open Process Hunter
    if ((e.metaKey || e.ctrlKey) && e.key === 'p') {
        e.preventDefault();
        showModal('Ghost Process Hunter 👻', 'Loading processes...');
        refreshHunterModal();
        modalInterval = setInterval(refreshHunterModal, 2000);
        return;
    }

    // Cmd/Ctrl + S - Open Session Stats
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        showSessionStatsModal();
        return;
    }

    // Cmd/Ctrl + M - Toggle Mini Mode
    if ((e.metaKey || e.ctrlKey) && e.key === 'm') {
        e.preventDefault();
        toggleMiniMode();
        return;
    }

    // Cmd/Ctrl + , - Open Settings
    if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        showSettingsModal();
        return;
    }
});

// --- Dynamic Modal Refresh Functions ---

async function refreshCPUModal() {
    try {
        const details = await window.sys.getCPUDetails();
        let content = `
            <div class="detail-row"><span class="detail-label">Manufacturer</span><span class="detail-value">${details.cpu.manufacturer}</span></div>
            <div class="detail-row"><span class="detail-label">Brand</span><span class="detail-value">${details.cpu.brand}</span></div>
            <div class="detail-row"><span class="detail-label">Speed</span><span class="detail-value">${details.speed.avg} GHz</span></div>
            <div class="detail-row"><span class="detail-label">Cores</span><span class="detail-value">${details.cpu.cores} Physical / ${details.cpu.physicalCores} Logical</span></div>
            <div class="detail-row"><span class="detail-label">Processes</span><span class="detail-value">${details.processes.all}</span></div>
            <div class="detail-row"><span class="detail-label">Running</span><span class="detail-value">${details.processes.running}</span></div>
            <div class="detail-row"><span class="detail-label">Temperature</span><span class="detail-value">${details.temp.main > 0 ? details.temp.main + '°C' : 'N/A'}</span></div>
        `;

        // Add Core Usage Bars
        content += `<div class="modal-section-title">Core Usage</div>`;
        details.currentLoad.cpus.forEach((core, i) => {
            content += `
                <div class="modal-bar-group">
                    <div class="modal-bar-label">
                        <span>Core ${i}</span>
                        <span>${core.load.toFixed(1)}%</span>
                    </div>
                    <div class="modal-bar-track">
                        <div class="modal-bar-fill" style="width: ${core.load}%; background-color: var(--accent-cpu);"></div>
                    </div>
                </div>
            `;
        });

        modalBody.innerHTML = content;
    } catch (e) {
        console.error(e);
        modalBody.innerHTML = `<div style="color:red; padding:20px;">Error loading CPU details:<br>${e.message}<br><pre>${e.stack}</pre></div>`;
    }
}

async function refreshMemoryModal() {
    try {
        const mem = await window.sys.getMemory();
        const formatGB = (bytes) => (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
        let content = `
            <div class="detail-row"><span class="detail-label">Total</span><span class="detail-value">${formatGB(mem.total)}</span></div>
            <div class="detail-row"><span class="detail-label">Free</span><span class="detail-value">${formatGB(mem.free)}</span></div>
            <div class="detail-row"><span class="detail-label">Used</span><span class="detail-value">${formatGB(mem.used)}</span></div>
            <div class="detail-row"><span class="detail-label">Active</span><span class="detail-value">${formatGB(mem.active)}</span></div>
            <div class="detail-row"><span class="detail-label">Available</span><span class="detail-value">${formatGB(mem.available)}</span></div>
            <div class="detail-row"><span class="detail-label">Swap Used</span><span class="detail-value">${formatGB(mem.swapused)}</span></div>
        `;

        // Add Memory Composition Stacked Bar
        // User requested Used vs Available
        const availablePct = (mem.available / mem.total) * 100;
        const usedPct = 100 - availablePct; // This "Used" is (Total - Available)

        content += `
            <div class="modal-section-title">Memory Composition</div>
            <div class="stacked-bar-track">
                <div class="stacked-segment" style="width: ${usedPct}%; background-color: var(--accent-mem);" title="Used"></div>
                <div class="stacked-segment" style="width: ${availablePct}%; background-color: #444;" title="Available"></div>
            </div>
            <div class="legend-container">
                <div class="legend-item"><div class="legend-color" style="background-color: var(--accent-mem);"></div>Used (${usedPct.toFixed(1)}%)</div>
                <div class="legend-item"><div class="legend-color" style="background-color: #444;"></div>Available (${availablePct.toFixed(1)}%)</div>
            </div>
        `;

        modalBody.innerHTML = content;
    } catch (e) {
        console.error(e);
        modalBody.innerHTML = `<div style="color:red; padding:20px;">Error loading Memory details:<br>${e.message}</div>`;
    }
}

async function refreshDiskModal() {
    try {
        const details = await window.sys.getDiskDetails();
        let content = '';

        // Disk Layout (Physical Disks)
        if (details.diskLayout && details.diskLayout.length > 0) {
            content += `<div class="modal-section-title">Physical Disks</div>`;
            details.diskLayout.forEach(d => {
                content += `
                    <div class="detail-row"><span class="detail-label">${d.name}</span><span class="detail-value">${(d.size / 1024 / 1024 / 1024).toFixed(0)} GB (${d.type})</span></div>
                 `;
            });
        }

        // Storage Usage Bars for Mounts
        const fsSize = await window.sys.getDisk(); // Need fsSize for usage bars
        content += `<div class="modal-section-title">Mount Usage</div>`;
        fsSize.forEach(mount => {
            content += `
                <div class="modal-bar-group">
                    <div class="modal-bar-label">
                        <span>${mount.mount} (${mount.fs})</span>
                        <span>${mount.use.toFixed(1)}%</span>
                    </div>
                    <div class="modal-bar-track">
                        <div class="modal-bar-fill" style="width: ${mount.use}%; background-color: var(--accent-disk);"></div>
                    </div>
                </div>
            `;
        });

        // I/O Stats
        if (details.disksIO) {
            content += `<h3>I/O Statistics</h3>`;
            content += `
                <div class="detail-row"><span class="detail-label">Read Sec</span><span class="detail-value">${(details.disksIO.rIO_sec || 0).toFixed(1)} ops/s</span></div>
                <div class="detail-row"><span class="detail-label">Write Sec</span><span class="detail-value">${(details.disksIO.wIO_sec || 0).toFixed(1)} ops/s</span></div>
            `;
        }
        modalBody.innerHTML = content;
    } catch (e) { console.error(e); }
}

async function refreshNetworkModal() {
    try {
        const interfaces = await window.sys.getNetworkDetails();
        let content = '';

        interfaces.forEach(iface => {
            if (!iface.internal && iface.ip4) {
                content += `<h3>${iface.ifaceName}</h3>`;
                content += `
                    <div class="detail-row"><span class="detail-label">Type</span><span class="detail-value">${iface.type}</span></div>
                    <div class="detail-row"><span class="detail-label">IPv4</span><span class="detail-value">${iface.ip4}</span></div>
                    <div class="detail-row"><span class="detail-label">MAC</span><span class="detail-value">${iface.mac}</span></div>
                    <div class="detail-row"><span class="detail-label">Speed</span><span class="detail-value">${iface.speed > 0 ? iface.speed + ' Mbit/s' : 'Unknown'}</span></div>
                 `;
            }
        });

        // Add Live Traffic Bars (Global)
        const netStats = await window.sys.getNetwork();
        let rx = 0, tx = 0;
        if (Array.isArray(netStats)) {
            netStats.forEach(n => { rx += n.rx_sec; tx += n.tx_sec; });
        }

        // Auto-scale bars based on 100Mbps (12.5MB/s) reference for visualization, or just log scale
        // Let's use a dynamic scale where 1MB/s is 50%? No, that's arbitrary.
        // Let's just visualize the ratio between Up and Down?
        // Or just show them as bars relative to a "High Speed" cap like 50 MB/s.
        const maxSpeed = 50 * 1024 * 1024; // 50 MB/s cap for bar
        const rxPct = Math.min(100, (rx / maxSpeed) * 100);
        const txPct = Math.min(100, (tx / maxSpeed) * 100);

        const formatSpeed = (bytes) => {
            if (bytes > 1024 * 1024) return (bytes / 1024 / 1024).toFixed(2) + ' MB/s';
            if (bytes > 1024) return (bytes / 1024).toFixed(2) + ' KB/s';
            return bytes.toFixed(2) + ' B/s';
        };

        content += `<div class="modal-section-title">Live Traffic (Cap: 50 MB/s)</div>`;
        content += `
            <div class="modal-bar-group">
                <div class="modal-bar-label">
                    <span>Download</span>
                    <span>${formatSpeed(rx)}</span>
                </div>
                <div class="modal-bar-track">
                    <div class="modal-bar-fill" style="width: ${rxPct}%; background-color: #00f2fe;"></div>
                </div>
            </div>
            <div class="modal-bar-group">
                <div class="modal-bar-label">
                    <span>Upload</span>
                    <span>${formatSpeed(tx)}</span>
                </div>
                <div class="modal-bar-track">
                    <div class="modal-bar-fill" style="width: ${txPct}%; background-color: #af52de;"></div>
                </div>
            </div>
        `;
        modalBody.innerHTML = content;
    } catch (e) { console.error(e); }
}

// Card Click Handlers

document.querySelector('.cpu-card').addEventListener('click', () => {
    showModal('CPU Details', 'Loading...');
    refreshCPUModal();
    modalInterval = setInterval(refreshCPUModal, 1000);
});

document.querySelector('.memory-card').addEventListener('click', () => {
    showModal('Memory Details', 'Loading...');
    refreshMemoryModal();
    modalInterval = setInterval(refreshMemoryModal, 1000);
});

document.querySelector('.disk-card').addEventListener('click', () => {
    showModal('Disk Details', 'Loading...');
    refreshDiskModal();
    modalInterval = setInterval(refreshDiskModal, 1000);
});

document.querySelector('.network-card').addEventListener('click', () => {
    showModal('Network Details', 'Loading...');
    refreshNetworkModal();
    modalInterval = setInterval(refreshNetworkModal, 1000);
});

document.querySelector('.gpu-card').addEventListener('click', async () => {
    // GPU is mostly static, but we can refresh it anyway or just load once
    try {
        const gpu = await window.sys.getGPU();
        let content = '';

        if (gpu.controllers) {
            gpu.controllers.forEach((c, i) => {
                content += `<h3>GPU ${i + 1}</h3>`;
                content += `
                    <div class="detail-row"><span class="detail-label">Model</span><span class="detail-value">${c.model}</span></div>
                    <div class="detail-row"><span class="detail-label">Vendor</span><span class="detail-value">${c.vendor}</span></div>
                    <div class="detail-row"><span class="detail-label">VRAM</span><span class="detail-value">${c.vram || 'N/A'} MB</span></div>
                    <div class="detail-row"><span class="detail-label">Bus</span><span class="detail-value">${c.bus || 'N/A'}</span></div>
                `;
            });
        }

        if (gpu.displays) {
            content += `<h3>Displays</h3>`;
            gpu.displays.forEach(d => {
                content += `
                    <div class="detail-row"><span class="detail-label">${d.model || 'Monitor'}</span><span class="detail-value">${d.resolutionx}x${d.resolutiony}</span></div>
                 `;
            });
        }

        showModal('GPU Details', content);
    } catch (e) { console.error(e); }
});

// Temperature Card Click Handler
document.querySelector('.temp-card').addEventListener('click', () => {
    showModal('Temperature Details 🌡️', 'Loading...');
    refreshTemperatureModal();
    modalInterval = setInterval(refreshTemperatureModal, 1000);
});

async function refreshTemperatureModal() {
    try {
        const details = await window.sys.getCPUDetails();
        const temp = details.temp;

        let content = `
            <div class="detail-row"><span class="detail-label">CPU Package</span><span class="detail-value">${temp.main > 0 ? Math.round(temp.main) + '°C' : 'N/A'}</span></div>
            <div class="detail-row"><span class="detail-label">Max Core</span><span class="detail-value">${temp.max > 0 ? Math.round(temp.max) + '°C' : 'N/A'}</span></div>
        `;

        if (temp.cores && temp.cores.filter(t => t > 0).length > 0) {
            content += `<div class="modal-section-title">Core Temperatures</div>`;
            temp.cores.filter(t => t > 0).forEach((coreTemp, i) => {
                const pct = Math.min(100, (coreTemp / 100) * 100);
                const color = coreTemp < 50 ? 'var(--accent-mem)' : coreTemp < 70 ? 'var(--accent-disk)' : 'var(--accent-gpu)';
                content += `
                    <div class="modal-bar-group">
                        <div class="modal-bar-label"><span>Core ${i}</span><span>${Math.round(coreTemp)}°C</span></div>
                        <div class="modal-bar-track">
                            <div class="modal-bar-fill" style="width:${pct}%; background-color:${color};"></div>
                        </div>
                    </div>`;
            });
        } else {
            content += `<p style="color:var(--text-secondary); font-size:0.9em;">Per-core data unavailable on this system.</p>`;
        }

        modalBody.innerHTML = content;
    } catch (e) { console.error(e); modalBody.innerHTML = `<div style="color:red;">Error: ${e.message}</div>`; }
}

// Zen Mode Toggle
const zenToggle = document.getElementById('zen-toggle');
zenToggle.addEventListener('click', () => {
    document.body.classList.toggle('zen-mode');
});



// Ghost Process Hunter Logic
const hunterToggle = document.getElementById('hunter-toggle');
let processSortBy = 'cpu'; // 'cpu' or 'mem'

function isCriticalProcess(proc) {
    const criticalNames = ['kernel_task', 'launchd', 'WindowServer', 'syslogd', 'UserEventAgent', 'kextd', 'fseventsd', 'loginwindow', 'dock', 'finder'];
    const isRoot = proc.user === 'root' || proc.user === '_windowserver' || proc.user.startsWith('_');
    return isRoot || criticalNames.includes(proc.name);
}

async function refreshHunterModal() {
    try {
        const data = await window.sys.getProcesses();

        // 1. Get Top 20 hogs first (regardless of type) to ensure we don't miss high-load system apps
        // 2. Then sort that subset: Safe processes first, then Critical, then by resource
        let topProcesses = data.list.sort((a, b) => {
            if (processSortBy === 'mem') return b.mem - a.mem;
            return b.cpu - a.cpu;
        });

        // Apply filter if present
        if (processFilter) {
            const filterLower = processFilter.toLowerCase();
            topProcesses = topProcesses.filter(p =>
                p.name.toLowerCase().includes(filterLower) ||
                p.command.toLowerCase().includes(filterLower) ||
                p.pid.toString().includes(filterLower)
            );
        }

        topProcesses = topProcesses.slice(0, 20);

        const processes = topProcesses.sort((a, b) => {
            const aCrit = isCriticalProcess(a);
            const bCrit = isCriticalProcess(b);

            // If one is critical and the other isn't, put critical last (return 1)
            if (aCrit !== bCrit) return aCrit ? 1 : -1;

            // Otherwise sort by resource
            if (processSortBy === 'mem') return b.mem - a.mem;
            return b.cpu - a.cpu;
        });

        const cpuClass = processSortBy === 'cpu' ? 'active-sort' : '';
        const memClass = processSortBy === 'mem' ? 'active-sort' : '';

        const escapedFilter = escapeHtml(processFilter);
        let content = `
            <input type="text" class="process-search" id="process-search-input" placeholder="Search processes by name or PID..." value="${escapedFilter}">
            <div class="process-table-header">
                <span class="col-name">Name</span>
                <span class="col-pid">PID</span>
                <span class="col-user">User</span>
                <span class="col-cpu ${cpuClass}" data-sort="cpu">CPU ${processSortBy === 'cpu' ? '▼' : ''}</span>
                <span class="col-mem ${memClass}" data-sort="mem">Mem ${processSortBy === 'mem' ? '▼' : ''}</span>
                <span class="col-action">Action</span>
            </div>
            <div class="process-list" id="process-list">
        `;

        if (processes.length === 0) {
            content += `<div class="no-results">No processes match "${escapedFilter}"</div>`;
        } else {
            processes.forEach(p => {
                const isCritical = isCriticalProcess(p);
                const rowClass = isCritical ? 'process-row critical' : 'process-row safe';
                const statusIcon = isCritical ? '🔴' : '🟢';
                const safeName = escapeHtml(p.name);
                const safeCommand = escapeHtml(p.command);
                const safeUser = escapeHtml(p.user);
                const actionBtn = isCritical
                    ? `<button class="kill-btn disabled" disabled title="System Process">🔒</button>`
                    : `<button class="kill-btn" data-pid="${p.pid}" data-name="${safeName}">💀</button>`;

                content += `
                    <div class="${rowClass}">
                        <span class="col-name" title="${safeCommand}">${statusIcon} ${safeName}</span>
                        <span class="col-pid">${p.pid}</span>
                        <span class="col-user">${safeUser}</span>
                        <span class="col-cpu">${p.cpu.toFixed(1)}%</span>
                        <span class="col-mem">${(p.mem).toFixed(1)}%</span>
                        <span class="col-action">${actionBtn}</span>
                    </div>
                `;
            });
        }

        content += `</div>`;

        modalBody.innerHTML = content;

        // Attach event listeners using delegation (safer than inline handlers)
        const searchInput = document.getElementById('process-search-input');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                processFilter = e.target.value;
                refreshHunterModal();
            });
        }

        const processList = document.getElementById('process-list');
        if (processList) {
            processList.addEventListener('click', async (e) => {
                const btn = e.target.closest('.kill-btn[data-pid]');
                if (btn && !btn.disabled) {
                    const pid = parseInt(btn.dataset.pid, 10);
                    const name = btn.dataset.name;
                    if (confirm(`Are you sure you want to kill ${name} (PID: ${pid})?`)) {
                        const result = await window.sys.killProcess(pid);
                        if (result.success) refreshHunterModal();
                        else alert('Failed to kill process: ' + result.error);
                    }
                }
            });
        }

        // Sort header click handlers
        document.querySelectorAll('[data-sort]').forEach(el => {
            el.addEventListener('click', () => {
                processSortBy = el.dataset.sort;
                refreshHunterModal();
            });
        });
    } catch (e) { console.error(e); }
}

hunterToggle.addEventListener('click', () => {
    showModal('Ghost Process Hunter 👻', 'Loading processes...');
    refreshHunterModal();
    modalInterval = setInterval(refreshHunterModal, 2000); // Refresh every 2s
});

// Session Stats Toggle
const statsToggle = document.getElementById('stats-toggle');
statsToggle.addEventListener('click', () => {
    showSessionStatsModal();
});

// Settings Modal
const settingsToggle = document.getElementById('settings-toggle');
settingsToggle.addEventListener('click', showSettingsModal);

function showSettingsModal() {
    const refreshOptions = [
        { value: 1000, label: '1 second (default)' },
        { value: 2000, label: '2 seconds' },
        { value: 5000, label: '5 seconds' }
    ];
    const historyOptions = [
        { value: 60, label: '60 seconds (default)' },
        { value: 120, label: '2 minutes' },
        { value: 300, label: '5 minutes' }
    ];

    const refreshHtml = refreshOptions.map(o =>
        `<option value="${o.value}" ${settings.refreshRate === o.value ? 'selected' : ''}>${o.label}</option>`
    ).join('');
    const historyHtml = historyOptions.map(o =>
        `<option value="${o.value}" ${settings.historyLength === o.value ? 'selected' : ''}>${o.label}</option>`
    ).join('');

    const content = `
        <div class="modal-section-title">Refresh Rate</div>
        <p class="settings-help">How often metrics update. Higher intervals reduce CPU usage.</p>
        <select class="settings-select" id="settings-refresh">${refreshHtml}</select>

        <div class="modal-section-title">Time Travel History</div>
        <p class="settings-help">How far back you can scrub through past metrics.</p>
        <select class="settings-select" id="settings-history">${historyHtml}</select>

        <div class="modal-section-title">Export Data</div>
        <p class="settings-help">Save current history buffer to a JSON file.</p>
        <button class="settings-btn" onclick="exportHistoryJSON()">Export History (${historyBuffer.length} snapshots)</button>

        <div style="margin-top: 20px; display:flex; gap:10px; justify-content:flex-end;">
            <button class="settings-btn" onclick="applySettings()">Apply</button>
        </div>
    `;

    showModal('Settings ⚙️', content);

    if (!window.applySettings) {
        window.applySettings = () => {
            const newRate = parseInt(document.getElementById('settings-refresh').value);
            const newHistory = parseInt(document.getElementById('settings-history').value);

            if (newRate !== settings.refreshRate) {
                settings.refreshRate = newRate;
                updateInterval = newRate;
                localStorage.setItem('refreshRate', newRate);
                startMainLoop();
            }

            if (newHistory !== settings.historyLength) {
                settings.historyLength = newHistory;
                MAX_HISTORY = newHistory;
                localStorage.setItem('historyLength', newHistory);
                // Trim buffer if shrinking
                while (historyBuffer.length > MAX_HISTORY) historyBuffer.shift();
                // Update slider range
                timeSlider.max = MAX_HISTORY;
                timeSlider.value = MAX_HISTORY;
            }

            closeModal();
        };
    }

    if (!window.exportHistoryJSON) {
        window.exportHistoryJSON = () => {
            const data = {
                exportedAt: new Date().toISOString(),
                sessionStart: new Date(sessionStats.sessionStart).toISOString(),
                snapshotCount: historyBuffer.length,
                snapshots: historyBuffer
            };
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `macsentinel-history-${Date.now()}.json`;
            a.click();
            URL.revokeObjectURL(url);
        };
    }
}

// Menu Bar Toggle
const menubarToggle = document.getElementById('menubar-toggle');
menubarToggle.addEventListener('click', () => {
    window.sys.hideToMenuBar();
});

// Mini Mode Toggle
const miniToggle = document.getElementById('mini-toggle');
miniToggle.addEventListener('click', toggleMiniMode);

async function toggleMiniMode() {
    isMiniMode = !isMiniMode;
    if (isMiniMode) {
        document.body.classList.add('mini-mode');
        await window.sys.resizeWindow({ width: 280, height: 200, alwaysOnTop: true });
        miniToggle.setAttribute('data-tooltip', 'Exit Mini Mode (Cmd+M)');
    } else {
        document.body.classList.remove('mini-mode');
        await window.sys.resizeWindow({ width: 800, height: 600, alwaysOnTop: false });
        miniToggle.setAttribute('data-tooltip', 'Mini Mode (Cmd+M)');
    }
}

const timeSlider = document.getElementById('time-slider');
const timeDisplay = document.getElementById('time-display');

// Apply persisted history length to slider
timeSlider.max = MAX_HISTORY;
timeSlider.value = MAX_HISTORY;

timeSlider.addEventListener('input', (e) => {
    const val = parseInt(e.target.value);
    if (val === MAX_HISTORY) {
        isTimeTraveling = false;
        timeDisplay.innerText = 'Live';
        // Resume live updates immediately
        if (currentSnapshot) restoreSnapshot(currentSnapshot);
    } else {
        isTimeTraveling = true;
        const secondsAgo = MAX_HISTORY - val;

        // Timestamp-based lookup for accuracy
        const now = Date.now();
        const targetTime = now - (secondsAgo * 1000);

        // Find closest snapshot
        let closestSnap = null;
        let minDiff = Infinity;

        for (const snap of historyBuffer) {
            const diff = Math.abs(snap.timestamp - targetTime);
            if (diff < minDiff) {
                minDiff = diff;
                closestSnap = snap;
            }
        }

        if (closestSnap) {
            // Format time
            const date = new Date(closestSnap.timestamp);
            const timeStr = date.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
            timeDisplay.innerText = `${timeStr} (-${secondsAgo}s)`;
            restoreSnapshot(closestSnap);
        } else {
            timeDisplay.innerText = `No Data (-${secondsAgo}s)`;
        }
    }
});

function saveSnapshot(cpu, mem, disk, net) {
    const snapshot = { cpu, mem, disk, net, timestamp: Date.now() };
    currentSnapshot = snapshot; // Keep latest for resume

    historyBuffer.push(snapshot);
    if (historyBuffer.length > MAX_HISTORY) {
        historyBuffer.shift();
    }
}

function restoreSnapshot(snap) {
    if (!snap) return;

    // CPU
    document.getElementById('cpu-load').innerText = Math.round(snap.cpu.currentLoad) + '%';
    document.getElementById('cpu-cores').innerText = `${snap.cpu.cpus.length} Cores`;
    const barsContainer = document.getElementById('cpu-bars');
    const bars = barsContainer.children;
    snap.cpu.cpus.forEach((c, i) => {
        if (bars[i]) bars[i].style.height = `${Math.max(5, c.load)}%`;
    });

    // Memory
    const usedGB = (snap.mem.active / 1024 / 1024 / 1024).toFixed(1);
    const totalGB = (snap.mem.total / 1024 / 1024 / 1024).toFixed(1);
    const percent = (snap.mem.active / snap.mem.total) * 100;
    document.getElementById('mem-used').innerText = `${usedGB} GB`;
    document.getElementById('mem-total').innerText = `of ${totalGB} GB`;
    document.getElementById('mem-progress').style.width = `${percent}%`;

    // Disk
    const root = snap.disk;
    if (root) {
        const freeGB = ((root.size - root.used) / 1024 / 1024 / 1024).toFixed(0);
        document.getElementById('disk-used').innerText = `${root.use.toFixed(0)}%`;
        document.getElementById('disk-free').innerText = `${freeGB} GB Free`;
        document.getElementById('disk-progress').style.width = `${root.use}%`;
    }

    // Network
    const formatSpeed = (bytes) => {
        if (bytes > 1024 * 1024) return (bytes / 1024 / 1024).toFixed(2) + ' MB/s';
        if (bytes > 1024) return (bytes / 1024).toFixed(2) + ' KB/s';
        return bytes.toFixed(2) + ' B/s';
    };
    const formatBytes = (bytes) => {
        if (bytes > 1024 * 1024 * 1024) return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
        if (bytes > 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
        return (bytes / 1024).toFixed(1) + ' KB';
    };

    document.getElementById('net-down').innerText = formatSpeed(snap.net.rx);
    document.getElementById('net-up').innerText = formatSpeed(snap.net.tx);
    document.getElementById('net-total-down').innerText = formatBytes(snap.net.totalRx);
    document.getElementById('net-total-up').innerText = formatBytes(snap.net.totalTx);
}

// Main loop tick - extracted so we can restart with new interval
async function mainLoopTick() {
    if (isTimeTraveling || isUpdating) return; // Pause updates if time traveling or already updating
    isUpdating = true;

    try {
        // Fetch all data in parallel for snapshot consistency
        const [cpu, mem, disks, net] = await Promise.all([
            window.sys.getCPU(),
            window.sys.getMemory(),
            window.sys.getDisk(),
            window.sys.getNetwork()
        ]);

        // Process Data
        // Disk
        const rootDisk = disks.find(d => d.mount === '/') || disks[0];

        // Network
        let rx = 0, tx = 0, totalRx = 0, totalTx = 0;
        if (Array.isArray(net)) {
            net.forEach(iface => {
                rx += iface.rx_sec;
                tx += iface.tx_sec;
                totalRx += iface.rx_bytes;
                totalTx += iface.tx_bytes;
            });
        }
        const netData = { rx, tx, totalRx, totalTx };

        // Save to history
        saveSnapshot(cpu, mem, rootDisk, netData);

        // Update session statistics and threshold warnings
        updateSessionStats(cpu, mem, netData);

        // Update UI (Live)
        restoreSnapshot({ cpu, mem, disk: rootDisk, net: netData });

        // Update battery and temperature (independent IPC calls)
        updateBattery();
        updateTemperature();

        // Update sparkline graphs from history buffer
        updateSparklines();

        // Zen Mode Logic
        const duration = 4 - (cpu.currentLoad / 100) * 3.5;
        document.body.style.setProperty('--breathing-speed', `${duration}s`);

        // Ensure bars exist
        const barsContainer = document.getElementById('cpu-bars');
        if (barsContainer.children.length !== cpu.cpus.length) {
            barsContainer.innerHTML = '';
            cpu.cpus.forEach(() => {
                const bar = document.createElement('div');
                bar.className = 'cpu-bar';
                barsContainer.appendChild(bar);
            });
        }

    } catch (e) {
        console.error('Main loop error:', e);
    } finally {
        isUpdating = false;
    }
}

function startMainLoop() {
    if (mainLoopHandle) clearInterval(mainLoopHandle);
    mainLoopHandle = setInterval(mainLoopTick, updateInterval);
}

// Cleanup on window close
window.addEventListener('beforeunload', () => {
    if (mainLoopHandle) {
        clearInterval(mainLoopHandle);
        mainLoopHandle = null;
    }
    if (modalInterval) {
        clearInterval(modalInterval);
        modalInterval = null;
    }
});

startMainLoop();

// Session Stats Modal
function showSessionStatsModal() {
    const formatDuration = (ms) => {
        const seconds = Math.floor(ms / 1000);
        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);
        if (hours > 0) return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
        if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
        return `${seconds}s`;
    };

    const formatBytes = (bytes) => {
        if (bytes > 1024 * 1024 * 1024) return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
        if (bytes > 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
        return (bytes / 1024).toFixed(1) + ' KB';
    };

    const avgCPU = sessionStats.cpuSamples.length > 0
        ? (sessionStats.cpuSamples.reduce((a, b) => a + b, 0) / sessionStats.cpuSamples.length).toFixed(1)
        : 0;
    const avgMemory = sessionStats.memorySamples.length > 0
        ? (sessionStats.memorySamples.reduce((a, b) => a + b, 0) / sessionStats.memorySamples.length).toFixed(1)
        : 0;

    const content = `
        <div class="modal-section-title">Session Duration</div>
        <div class="detail-row"><span class="detail-label">Started</span><span class="detail-value">${new Date(sessionStats.sessionStart).toLocaleTimeString()}</span></div>
        <div class="detail-row"><span class="detail-label">Duration</span><span class="detail-value">${formatDuration(Date.now() - sessionStats.sessionStart)}</span></div>

        <div class="modal-section-title">CPU Statistics</div>
        <div class="detail-row"><span class="detail-label">Peak Usage</span><span class="detail-value" style="color: var(--accent-cpu);">${sessionStats.peakCPU.toFixed(1)}%</span></div>
        <div class="detail-row"><span class="detail-label">Average Usage</span><span class="detail-value">${avgCPU}%</span></div>
        <div class="detail-row"><span class="detail-label">Samples</span><span class="detail-value">${sessionStats.cpuSamples.length}</span></div>

        <div class="modal-section-title">Memory Statistics</div>
        <div class="detail-row"><span class="detail-label">Peak Usage</span><span class="detail-value" style="color: var(--accent-mem);">${sessionStats.peakMemory.toFixed(1)}%</span></div>
        <div class="detail-row"><span class="detail-label">Average Usage</span><span class="detail-value">${avgMemory}%</span></div>

        <div class="modal-section-title">Network Statistics (This Session)</div>
        <div class="detail-row"><span class="detail-label">Total Downloaded</span><span class="detail-value" style="color: var(--accent-net);">${formatBytes(sessionStats.totalNetworkDown)}</span></div>
        <div class="detail-row"><span class="detail-label">Total Uploaded</span><span class="detail-value" style="color: var(--accent-net);">${formatBytes(sessionStats.totalNetworkUp)}</span></div>

        <div class="modal-section-title">Keyboard Shortcuts</div>
        <div class="detail-row"><span class="detail-label">Zen Mode</span><span class="detail-value">Cmd+Z</span></div>
        <div class="detail-row"><span class="detail-label">Process Hunter</span><span class="detail-value">Cmd+P</span></div>
        <div class="detail-row"><span class="detail-label">Session Stats</span><span class="detail-value">Cmd+S</span></div>
        <div class="detail-row"><span class="detail-label">Mini Mode</span><span class="detail-value">Cmd+M</span></div>
        <div class="detail-row"><span class="detail-label">Settings</span><span class="detail-value">Cmd+,</span></div>
        <div class="detail-row"><span class="detail-label">Close Modal</span><span class="detail-value">Esc</span></div>
    `;

    showModal('Session Statistics 📊', content);
}

// Update session stats with threshold warnings
// Cache DOM references for threshold warnings
const cpuCard = document.querySelector('.cpu-card');
const memCard = document.querySelector('.memory-card');

function updateSessionStats(cpu, mem, netData) {
    // Track CPU
    const cpuLoad = cpu.currentLoad;
    sessionStats.cpuSamples.push(cpuLoad);
    if (cpuLoad > sessionStats.peakCPU) sessionStats.peakCPU = cpuLoad;

    // Trim to prevent unbounded growth (keep last MAX_STAT_SAMPLES)
    if (sessionStats.cpuSamples.length > MAX_STAT_SAMPLES) {
        sessionStats.cpuSamples.shift();
    }

    // Track Memory
    const memPercent = (mem.active / mem.total) * 100;
    sessionStats.memorySamples.push(memPercent);
    if (memPercent > sessionStats.peakMemory) sessionStats.peakMemory = memPercent;

    // Trim to prevent unbounded growth
    if (sessionStats.memorySamples.length > MAX_STAT_SAMPLES) {
        sessionStats.memorySamples.shift();
    }

    // Track Network (session totals)
    if (sessionStats.initialNetworkDown === null) {
        sessionStats.initialNetworkDown = netData.totalRx;
        sessionStats.initialNetworkUp = netData.totalTx;
    }
    sessionStats.totalNetworkDown = netData.totalRx - sessionStats.initialNetworkDown;
    sessionStats.totalNetworkUp = netData.totalTx - sessionStats.initialNetworkUp;

    // Threshold Warnings
    if (cpuLoad > 90) {
        cpuCard.classList.add('warning-critical');
        cpuCard.classList.remove('warning-high');
    } else if (cpuLoad > 75) {
        cpuCard.classList.add('warning-high');
        cpuCard.classList.remove('warning-critical');
    } else {
        cpuCard.classList.remove('warning-high', 'warning-critical');
    }

    if (memPercent > 90) {
        memCard.classList.add('warning-critical');
        memCard.classList.remove('warning-high');
    } else if (memPercent > 85) {
        memCard.classList.add('warning-high');
        memCard.classList.remove('warning-critical');
    } else {
        memCard.classList.remove('warning-high', 'warning-critical');
    }
}

// Initial Load
updateGPU();
updateBattery();
updateTemperature();
