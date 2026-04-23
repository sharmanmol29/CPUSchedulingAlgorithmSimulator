# CPU Scheduling Algorithm Simulator

A complete, multi-file web application that simulates classic CPU scheduling algorithms with animated visualization, live queue tracking, process statistics, algorithm comparison, and local session persistence.

Built using only:

- `index.html`
- `style.css`
- `script.js`

No frameworks, no external libraries, no build tools.

---

## Features

### Implemented Scheduling Algorithms

- FCFS (First Come First Served)
- SJF Non-Preemptive
- SJF Preemptive (SRTF)
- Priority Non-Preemptive (lower number = higher priority)
- Priority Preemptive
- Round Robin (configurable Time Quantum)

### Input & Configuration

- Dynamic process table with add/delete rows
- Columns: PID, Arrival Time, Burst Time, Priority
- Algorithm selector
- Time Quantum input (enabled only for Round Robin)
- Random process generation
- Clear all processes
- Edge-case test scenario loader
- Algorithm verification button (invariant checks across all algorithms)

### Simulation Controls

- Start
- Pause
- Resume
- Step (1 time unit per action)
- Reset
- Speed slider (`0.25x` to `4x`)

### Visual Components

- Animated Gantt chart with:
  - timeline axis
  - process color coding
  - idle CPU segments
  - tooltip on segment hover
  - moving current-time marker
- Ready queue visualization
- Running process card
- Completed process cards

### Statistics & Export

- Per-process stats:
  - Completion Time
  - Waiting Time
  - Turnaround Time
  - Response Time
- Summary metrics:
  - Average WT
  - Average TAT
  - Throughput
  - CPU Utilization
- Sortable results table
- Best/Worst waiting time row highlighting
- Export results as CSV
- Export simulation data as JSON

### Comparison Mode

- Compare all algorithms on the same process set
- Side-by-side metrics table
- Pure CSS bar chart for Avg Waiting Time
- Winner highlight (lowest Avg WT)

### Persistence & UX

- Debounced autosave (`500ms`)
- Manual Save Session / Load Session
- Theme persistence
- Toast notifications for save/load/export/verification
- Dark theme by default + light mode toggle
- Responsive layout (desktop/tablet/mobile)
- Glassmorphism UI styling

---

## Project Structure

```text
CPUScheduler/
  index.html
  style.css
  script.js
  README.md
```

---

## Run Locally

Use any static file server from the project directory.

### Option A (Python)

```bash
py -m http.server 5500
```

Open:

```text
http://localhost:5500
```

### Option B (VS Code / Cursor Live Server)

Open `index.html` with your local static server extension.

---

## How to Use

1. Add processes (or use random/scenario load).
2. Select algorithm.
3. Set Time Quantum if using Round Robin.
4. Click **Start** to run simulation.
5. Use **Pause / Resume / Step / Reset** as needed.
6. Review final stats and export if required.
7. Use **Compare All Algorithms** for side-by-side evaluation.

---

## Verification Mode

The **Verify Algorithms** action runs all schedulers and checks invariants such as:

- total executed CPU burst equals sum of process bursts
- timeline continuity (no overlaps/gaps between segments)
- metric consistency formulas:
  - `TAT = Completion - Arrival`
  - `WT = TAT - Burst`
- non-negative waiting/response values

If checks pass, success is shown in a toast. If issues are found, a compact failure summary appears.

---

## Notes

- Priority field is disabled for non-priority algorithms.
- Round Robin tie handling is deterministic by arrival then PID.
- Idle CPU periods are explicitly represented in timeline and visualization.
- The app is fully client-side and stores session data in `localStorage`.

---

## Known Limitations

- Simulation accuracy is discrete at 1 time-unit granularity (no fractional CPU bursts).
- The current verification output is toast-based (compact), not a full diagnostic report panel.
- Very large timelines are scrollable, but dense data can reduce readability on small mobile screens.
- Session persistence is browser-local only; it does not sync across devices.
- Input validation displays inline errors, but does not currently auto-focus the first invalid field.

---

## Future Improvements

- Add a detailed verification report panel with per-algorithm pass/fail breakdown.
- Add import support for process sets via CSV/JSON files.
- Add optional context-switch overhead simulation and visualization.
- Add multi-level queue / multi-level feedback queue scheduling modes.
- Add chart zoom controls and mini-map navigation for extremely long timelines.
- Add accessibility enhancements (keyboard shortcuts, ARIA refinements, and high-contrast mode).
