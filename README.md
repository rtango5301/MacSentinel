# MacSentinel 🖥️

MacSentinel is a minimal, colorful activity monitor for macOS built with Electron. It provides real-time insights into your system's performance with a clean, dark-mode aesthetic.

![MacSentinel Screenshot](https://via.placeholder.com/800x600?text=MacSentinel+Screenshot)

## Features

### 📊 Real-time Monitoring
*   **CPU**: Load percentage, per-core usage bars, and core count.
*   **Memory**: Used vs. Total RAM with visual progress bar.
*   **Disk**: Storage usage and free space.
*   **Network**: Real-time Download/Upload speeds and **Total Data Transferred**.
*   **GPU**: Model name and VRAM usage.

### 🧘 Zen Mode
*   A unique "Breathing Light" effect that syncs with your CPU load.
*   **Low Load**: Slow, calming blue glow (4s cycle).
*   **High Load**: Fast, alert glow (0.5s cycle).
*   Toggle it with the 🧘 button in the title bar.

### 🔍 Details on Tap
*   Click any card to reveal deep insights:
    *   **CPU**: Temperature, Speed, Process Count, **Per-Core Usage Bars**.
    *   **Memory**: Swap usage, **Used vs. Available Stacked Bar**.
    *   **Disk**: I/O speeds (Read/Write ops), Physical disk layout, **Mount Usage Bars**.
    *   **Network**: IP Address, MAC Address, Interface type, **Live Traffic Bars**.
    *   **GPU**: Monitor resolutions, Vendor details.
*   **Real-time Updates**: Modal data refreshes every second while open.

### ⏪ Time Travel
*   Scrub back through the last **60 seconds** of history.
*   See exactly what your system was doing moments ago.
*   **Precision**: Timestamp-based lookup ensures you see the exact snapshot.

### 👻 Ghost Process Hunter
*   Identify and terminate resource-hogging background processes.
*   **Smart Sorting**: Automatically sorts by highest resource usage (CPU/Mem).
*   **Safety First**:
    *   🔴 **Critical System Processes** are locked and highlighted in red.
    *   🟢 **Safe User Processes** are highlighted in green and appear at the top.
*   **Tooltips**: Hover over icons for quick explanations.

## Installation

### From Source
1.  **Clone the repository**:
    ```bash
    git clone https://github.com/yourusername/MacSentinel.git
    cd MacSentinel
    ```

2.  **Install dependencies**:
    ```bash
    npm install
    ```

3.  **Run the app**:
    ```bash
    npm start
    ```

## Building for macOS
To create a standalone `.dmg` or `.app`:

1.  Install `electron-builder`:
    ```bash
    npm install electron-builder --save-dev
    ```

2.  Add a build script to `package.json`:
    ```json
    "scripts": {
      "build": "electron-builder --mac"
    }
    ```

3.  Run the build:
    ```bash
    npm run build
    ```

## Tech Stack
*   **Electron**: Application framework.
*   **Node.js**: Backend logic.
*   **SystemInformation**: System metrics library.
*   **HTML/CSS/JS**: User Interface.

## License
MIT
