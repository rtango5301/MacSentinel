# CLAUDE.md - MacSentinel AI Development Guide

This document provides guidance for AI assistants working with the MacSentinel codebase.

## Project Overview

MacSentinel is a minimal, colorful activity monitor for macOS built with Electron. It provides real-time system metrics visualization with a dark-themed UI and interactive features including time-travel history, zen mode breathing effects, and process hunting capabilities.

## Quick Reference

```bash
# Install dependencies
npm install

# Run the application
npm start

# No tests configured yet
npm test  # Currently exits with error
```

## Project Structure

```
MacSentinel/
├── main.js           # Electron main process - window creation & IPC handlers
├── preload.js        # IPC bridge - exposes secure window.sys API
├── renderer.js       # Frontend logic - UI updates, state management, DOM
├── index.html        # HTML structure - cards, modals, time-travel slider
├── styles.css        # Dark theme styling - CSS custom properties, animations
├── package.json      # Project manifest - npm scripts, dependencies
└── README.md         # User-facing documentation
```

## Architecture

### Three-Process Model (Electron Pattern)

1. **Main Process** (`main.js`)
   - Creates BrowserWindow with hidden title bar
   - Handles all IPC requests for system metrics
   - Uses `systeminformation` library for all data
   - Security: nodeIntegration disabled, contextIsolation enabled

2. **Preload Script** (`preload.js`)
   - Bridges Main ↔ Renderer via contextBridge
   - Exposes `window.sys` API to renderer
   - All methods return Promises (IPC invoke pattern)

3. **Renderer Process** (`renderer.js`)
   - Manages UI state and DOM updates
   - 1-second refresh interval for all metrics
   - Maintains 60-second history buffer for time-travel
   - Handles modals, animations, and user interactions

### Data Flow

```
User Action → Renderer (DOM event)
            → window.sys.method() (preload bridge)
            → ipcRenderer.invoke() (IPC channel)
            → Main process handler
            → systeminformation API
            → Response back through IPC
            → Renderer updates DOM
```

## Key APIs

### window.sys (Exposed via Preload)

```javascript
// Basic metrics (called every 1s)
window.sys.getCPU()      // Returns currentLoad object
window.sys.getMemory()   // Returns mem object
window.sys.getDisk()     // Returns fsSize array
window.sys.getNetwork()  // Returns networkStats array
window.sys.getGPU()      // Returns graphics object

// Detailed info (for modals)
window.sys.getCPUDetails()     // cpu, speed, temp, currentLoad, processes
window.sys.getDiskDetails()    // diskLayout, disksIO
window.sys.getNetworkDetails() // networkInterfaces

// Process control
window.sys.getProcesses()      // All running processes
window.sys.killProcess(pid)    // Terminate by PID
```

### IPC Channel Naming

- Basic metrics: `get-{resource}-metrics`
- Detailed info: `get-{resource}-details`
- Actions: `{verb}-{resource}` (e.g., `kill-process`)

## Code Conventions

### JavaScript

- **Module System**: CommonJS (`require`/`module.exports`)
- **Async Pattern**: async/await throughout, no raw Promises
- **Error Handling**: try-catch in all async operations
- **Naming**: camelCase for functions and variables
- **State**: Simple module-level globals (no state management library)

### CSS

- **Class Names**: kebab-case (e.g., `cpu-card`, `modal-overlay`)
- **ID Names**: Descriptive prefixes (e.g., `cpu-load`, `mem-progress`)
- **Custom Properties**: Theme colors defined in `:root`
- **Layout**: CSS Grid for card layout, Flexbox for components

### HTML

- **IDs**: Used for JavaScript hooks (metrics display, buttons)
- **Classes**: Used for styling
- **Semantic**: Section elements for logical grouping

## Theme Colors

```css
:root {
  --bg-dark: #1e1e1e;      /* Main background */
  --card-bg: #2d2d2d;      /* Card background */
  --cpu-color: #007aff;    /* Blue */
  --mem-color: #34c759;    /* Green */
  --disk-color: #ff9500;   /* Orange */
  --network-color: #af52de; /* Purple */
  --gpu-color: #ff2d55;    /* Pink */
}
```

## Key Implementation Details

### Time Travel Feature
- Circular buffer stores last 60 snapshots (1 per second)
- Each snapshot has timestamp and full metrics clone
- Lookup uses timestamp matching, not array index
- Live updates pause while user is scrubbing

### Process Hunter Safety
- Critical system processes are protected (kernel_task, launchd, WindowServer, etc.)
- User processes sorted to top for easy access
- Kill operations wrapped in try-catch with user feedback

### Zen Mode
- CSS animation duration tied to CPU load percentage
- Range: 4s (idle) → 0.5s (100% load)
- Toggle state persists only during session

## Adding New Features

### Adding a New Metric Card

1. **main.js**: Add IPC handler using `systeminformation`
   ```javascript
   ipcMain.handle('get-newmetric-metrics', async () => {
       return await si.newMetric();
   });
   ```

2. **preload.js**: Expose in window.sys
   ```javascript
   getNewMetric: () => ipcRenderer.invoke('get-newmetric-metrics')
   ```

3. **index.html**: Add card structure with appropriate IDs

4. **renderer.js**: Add to update loop in `updateMetrics()`

5. **styles.css**: Style with consistent theme colors

### Adding a New Modal

1. Add click handler on card: `card.addEventListener('click', showNewModal)`
2. Create modal content function that returns HTML string
3. Use existing `showModal(title, contentFn)` pattern
4. Modal auto-refreshes at 1s interval while open

## Common Patterns

### Fetching Metrics
```javascript
async function updateMetrics() {
    try {
        const data = await window.sys.getMetric();
        document.getElementById('metric-display').textContent = data.value;
    } catch (error) {
        console.error('Failed to fetch metric:', error);
    }
}
```

### Formatting Utilities
```javascript
formatBytes(bytes)    // Returns "X.XX GB" or "X.XX MB"
formatSpeed(bytes)    // Returns "X.XX MB/s" or "X.XX KB/s"
formatGB(bytes)       // Returns "X.XX GB"
```

### Deep Clone for Snapshots
```javascript
const snapshot = JSON.parse(JSON.stringify(currentData));
```

## Dependencies

| Package | Purpose |
|---------|---------|
| electron | Desktop app framework |
| systeminformation | Cross-platform system metrics |

Both are devDependencies (bundled in build).

## Build & Distribution

Currently no build script configured. To add distribution:

```bash
npm install electron-builder --save-dev
```

Add to package.json:
```json
"scripts": {
  "build": "electron-builder --mac"
}
```

## Testing

No test framework configured yet. The `test` directory exists but is empty.

## Security Considerations

- Context isolation is enabled - renderer cannot access Node.js directly
- All system access goes through explicit IPC handlers
- Process killing is restricted to non-critical processes via UI
- No external network requests - all data is local

## File Quick Reference

| File | Lines | Purpose |
|------|-------|---------|
| renderer.js | ~655 | Main UI logic, state, DOM updates |
| styles.css | ~594 | All styling, animations, theming |
| index.html | ~116 | HTML structure, card layout |
| main.js | ~99 | Electron setup, IPC handlers |
| preload.js | ~18 | Secure IPC bridge |

## Debugging Tips

- Use Electron DevTools (Cmd+Option+I in app)
- Console logs from renderer appear in DevTools
- Console logs from main process appear in terminal
- Check IPC handler names match between main.js and preload.js
