# MacSentinel - Feasibility & Implementation Plan

## Goal
Create a minimal, colorful macOS activity monitor tool ("MacSentinel") to track CPU, GPU, Disk, and Network usage.

## Technology Stack: **Electron + Node.js**
*   **Why**: Reliable build process, easy access to system metrics via `systeminformation`, and flexible UI with HTML/CSS.
*   **Libraries**:
    *   `electron`: App runtime.
    *   `systeminformation`: Cross-platform system monitoring.

## Core Metrics Feasibility

### 1. CPU Usage
*   **Method**: `si.currentLoad()` from `systeminformation`.
*   **Status**: Implemented.

### 2. Memory (RAM)
*   **Method**: `si.mem()` returns free, used, active, available.
*   **Status**: Implemented.

### 3. Disk Usage
*   **Method**: `si.fsSize()` returns size, used, available for all mounts.
*   **Status**: Implemented.

### 4. Network Usage
*   **Method**: `si.networkStats()` returns rx_sec (download) and tx_sec (upload).
*   **Status**: Implemented.

### 5. GPU Usage
*   **Method**: `si.graphics()` returns controllers.
*   **Status**: Implemented (Static info + VRAM).

---

## Viral Features Feasibility Analysis

### 1. "Zen Mode" Breathing Light 🧘
*   **Feasibility**: **High**
*   **Implementation**: Use CSS `@keyframes` mapped to CPU load values.
*   **Status**: Implemented.

### 2. Dynamic Island Integration 🏝️
*   **Feasibility**: **Low / Hard** (in Electron)
*   **Constraint**: macOS does not provide a public API for third-party apps to "dock" into the Dynamic Island area natively like iOS.

### 3. "Time Travel" Rewind ⏪
*   **Feasibility**: **High**
*   **Implementation**: Maintain a circular buffer (array) of the last 60 seconds of metrics.
*   **Status**: Implemented.

### 4. Eco-Score Gamification 🌱
*   **Feasibility**: **High**
*   **Implementation**: Calculate a score based on `si.currentLoad()` and `si.battery()`.

### 5. "Focus Shield" (Do Not Disturb Trigger) 🛡️
*   **Feasibility**: **Medium**
*   **Implementation**: Execute a shell command to run a specific Apple Shortcut that toggles Focus modes.

### 6. AR/3D Desktop Widget 🧊
*   **Feasibility**: **High**
*   **Implementation**: Use `Three.js` or `Spline` in a transparent Electron window.

### 7. "Ghost Process" Hunter 👻
*   **Feasibility**: **High**
*   **Implementation**: Use `si.processes()` to list apps. Filter by "high CPU" AND "no visible window".
*   **Status**: Implemented (with Safety Locks & Smart Sorting).

### 8. Touch Bar Visualizer (Retro) 🎹
*   **Feasibility**: **High**
*   **Implementation**: Electron has a built-in `TouchBar` API.

### 9. Voice Assistant ("Hey Sentinel") 🗣️
*   **Feasibility**: **Medium**
*   **Implementation**: Use the Web Speech API.

### 10. Peer Comparison (Anonymized) 📊
*   **Feasibility**: **High** (Requires Backend)
*   **Implementation**: Needs a simple external server to store and aggregate anonymized stats.

---

## Project Structure
```text
MacSentinel/
├── package.json
├── main.js              # Electron Main Process
├── preload.js           # Bridge between Main and Renderer
├── index.html           # UI Structure
├── renderer.js          # UI Logic
├── styles.css           # UI Styling
└── README.md            # Documentation
```
