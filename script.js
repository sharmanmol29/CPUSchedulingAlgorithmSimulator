(() => {
  "use strict";

  const CONFIG = {
    defaultQuantum: 2,
    defaultSpeed: 1,
    unitWidth: 28,
    autoSaveDelay: 500,
    toastMs: 3000,
    sample: [
      { pid: "P1", arrival: 0, burst: 7, priority: 2 },
      { pid: "P2", arrival: 2, burst: 4, priority: 1 },
      { pid: "P3", arrival: 4, burst: 1, priority: 4 },
      { pid: "P4", arrival: 5, burst: 4, priority: 3 }
    ],
    algorithms: [
      "FCFS", "SJF_NP", "SJF_P", "PRIORITY_NP", "PRIORITY_P", "RR"
    ],
    labels: {
      FCFS: "FCFS",
      SJF_NP: "SJF (NP)",
      SJF_P: "SJF (SRTF)",
      PRIORITY_NP: "Priority (NP)",
      PRIORITY_P: "Priority (P)",
      RR: "Round Robin"
    },
    scenarios: {
      allAtZero: [
        { pid: "P1", arrival: 0, burst: 5, priority: 2 },
        { pid: "P2", arrival: 0, burst: 3, priority: 1 },
        { pid: "P3", arrival: 0, burst: 8, priority: 4 },
        { pid: "P4", arrival: 0, burst: 2, priority: 3 }
      ],
      singleProcess: [
        { pid: "P1", arrival: 3, burst: 6, priority: 2 }
      ],
      idleGap: [
        { pid: "P1", arrival: 0, burst: 2, priority: 2 },
        { pid: "P2", arrival: 6, burst: 4, priority: 1 },
        { pid: "P3", arrival: 8, burst: 1, priority: 3 }
      ],
      ties: [
        { pid: "P1", arrival: 0, burst: 4, priority: 2 },
        { pid: "P2", arrival: 0, burst: 4, priority: 2 },
        { pid: "P3", arrival: 1, burst: 4, priority: 2 },
        { pid: "P4", arrival: 1, burst: 4, priority: 2 }
      ],
      rrLargeQuantum: [
        { pid: "P1", arrival: 0, burst: 3, priority: 2 },
        { pid: "P2", arrival: 1, burst: 2, priority: 1 },
        { pid: "P3", arrival: 2, burst: 1, priority: 3 }
      ],
      largeSet: []
    },
    speedMap: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4],
    storageKey: "cpuSchedulerSessionV1"
  };

  const state = {
    processes: [],
    algorithm: "FCFS",
    quantum: CONFIG.defaultQuantum,
    speed: CONFIG.defaultSpeed,
    simState: "idle",
    simResult: null,
    currentTime: 0,
    timer: null,
    stepCursor: 0,
    sort: { key: "pid", dir: "asc" },
    theme: "dark",
    saveDebounce: null,
    selectedScenario: "allAtZero"
  };

  /**
   * @param {string} pid Process ID text.
   * @returns {number} Stable numeric rank for PID.
   * @description Converts PID strings to deterministic ordering ranks.
   */
  function pidRank(pid) {
    const numeric = String(pid).replace(/[^\d]/g, "");
    return numeric ? Number(numeric) : Number.MAX_SAFE_INTEGER;
  }

  /**
   * @param {Object} process Raw process object.
   * @returns {Object} Normalized process object.
   * @description Creates an immutable-like normalized process copy.
   */
  function normalizeProcess(process) {
    return {
      pid: String(process.pid).trim(),
      arrival: Number(process.arrival),
      burst: Number(process.burst),
      priority: Number(process.priority)
    };
  }

  /**
   * @param {Object[]} processes Input processes.
   * @returns {Object[]} Sorted process list.
   * @description Sorts by arrival then PID for deterministic ties.
   */
  function sortByArrivalPid(processes) {
    return [...processes].sort((a, b) => {
      if (a.arrival !== b.arrival) return a.arrival - b.arrival;
      return pidRank(a.pid) - pidRank(b.pid);
    });
  }

  /**
   * @param {Object[]} base Base process list.
   * @returns {Object} Runtime bookkeeping object.
   * @description Builds mutable runtime maps for simulations.
   */
  function createRuntime(base) {
    const map = {};
    base.forEach((p) => {
      map[p.pid] = {
        pid: p.pid,
        arrival: p.arrival,
        burst: p.burst,
        remaining: p.burst,
        priority: p.priority,
        start: null,
        completion: null
      };
    });
    return map;
  }

  /**
   * @param {Object[]} timeline Gantt timeline segments.
   * @param {Object} runtime Process runtime map.
   * @param {Object[]} processes Original processes.
   * @returns {Object} Simulation outcome.
   * @description Produces final stats, snapshots, and summary values.
   */
  function finalizeResult(timeline, runtime, processes) {
    const perProcess = processes.map((proc) => {
      const run = runtime[proc.pid];
      const turnaround = run.completion - proc.arrival;
      const waiting = turnaround - proc.burst;
      const response = run.start - proc.arrival;
      return {
        pid: proc.pid,
        arrival: proc.arrival,
        burst: proc.burst,
        priority: proc.priority,
        completion: run.completion,
        waiting,
        turnaround,
        response
      };
    });
    const summary = StatsCalculator.computeSummary(perProcess, timeline);
    const snapshots = StatsCalculator.buildSnapshots(timeline, processes);
    return { timeline, perProcess, summary, snapshots };
  }

  /**
   * @param {Object[]} processes Process list.
   * @returns {Object} FCFS result.
   * @description Simulates First Come First Served non-preemptive policy.
   */
  function runFCFS(processes) {
    const sorted = sortByArrivalPid(processes);
    const runtime = createRuntime(sorted);
    const timeline = [];
    let t = 0;
    sorted.forEach((proc) => {
      if (t < proc.arrival) {
        timeline.push({ pid: "IDLE", start: t, end: proc.arrival });
        t = proc.arrival;
      }
      const run = runtime[proc.pid];
      run.start = t;
      run.remaining = 0;
      run.completion = t + proc.burst;
      timeline.push({ pid: proc.pid, start: t, end: t + proc.burst });
      t += proc.burst;
    });
    return finalizeResult(timeline, runtime, sorted);
  }

  /**
   * @param {Object[]} processes Process list.
   * @returns {Object} SJF NP result.
   * @description Simulates shortest job first non-preemptive scheduling.
   */
  function runSJFNonPreemptive(processes) {
    const sorted = sortByArrivalPid(processes);
    const runtime = createRuntime(sorted);
    const timeline = [];
    const done = new Set();
    let t = 0;
    while (done.size < sorted.length) {
      const ready = sorted.filter((p) => p.arrival <= t && !done.has(p.pid));
      if (!ready.length) {
        const nextArrival = sorted.find((p) => !done.has(p.pid)).arrival;
        timeline.push({ pid: "IDLE", start: t, end: nextArrival });
        t = nextArrival;
        continue;
      }
      ready.sort((a, b) => a.burst - b.burst || a.arrival - b.arrival || pidRank(a.pid) - pidRank(b.pid));
      const chosen = ready[0];
      const run = runtime[chosen.pid];
      run.start = t;
      run.remaining = 0;
      run.completion = t + chosen.burst;
      timeline.push({ pid: chosen.pid, start: t, end: t + chosen.burst });
      t += chosen.burst;
      done.add(chosen.pid);
    }
    return finalizeResult(timeline, runtime, sorted);
  }

  /**
   * @param {Object[]} processes Process list.
   * @returns {Object} SRTF result.
   * @description Simulates preemptive SJF by shortest remaining time.
   */
  function runSRTF(processes) {
    return runPreemptive(processes, (a, b) => {
      return a.remaining - b.remaining || a.arrival - b.arrival || pidRank(a.pid) - pidRank(b.pid);
    });
  }

  /**
   * @param {Object[]} processes Process list.
   * @returns {Object} Priority NP result.
   * @description Simulates priority non-preemptive scheduling.
   */
  function runPriorityNonPreemptive(processes) {
    const sorted = sortByArrivalPid(processes);
    const runtime = createRuntime(sorted);
    const timeline = [];
    const done = new Set();
    let t = 0;
    while (done.size < sorted.length) {
      const ready = sorted.filter((p) => p.arrival <= t && !done.has(p.pid));
      if (!ready.length) {
        const nextArrival = sorted.find((p) => !done.has(p.pid)).arrival;
        timeline.push({ pid: "IDLE", start: t, end: nextArrival });
        t = nextArrival;
        continue;
      }
      ready.sort((a, b) => a.priority - b.priority || a.arrival - b.arrival || pidRank(a.pid) - pidRank(b.pid));
      const chosen = ready[0];
      const run = runtime[chosen.pid];
      run.start = t;
      run.remaining = 0;
      run.completion = t + chosen.burst;
      timeline.push({ pid: chosen.pid, start: t, end: t + chosen.burst });
      t += chosen.burst;
      done.add(chosen.pid);
    }
    return finalizeResult(timeline, runtime, sorted);
  }

  /**
   * @param {Object[]} processes Process list.
   * @returns {Object} Priority P result.
   * @description Simulates preemptive priority scheduling.
   */
  function runPriorityPreemptive(processes) {
    return runPreemptive(processes, (a, b) => {
      return a.priority - b.priority || a.arrival - b.arrival || pidRank(a.pid) - pidRank(b.pid);
    });
  }

  /**
   * @param {Object[]} processes Process list.
   * @param {number} quantum Round robin quantum.
   * @returns {Object} RR result.
   * @description Simulates round robin with stable PID tie handling.
   */
  function runRoundRobin(processes, quantum) {
    const sorted = sortByArrivalPid(processes);
    const runtime = createRuntime(sorted);
    const timeline = [];
    const queue = [];
    const arrivalsByTime = groupArrivals(sorted);
    let t = 0;
    let completed = 0;
    while (completed < sorted.length) {
      enqueueArrivals(queue, arrivalsByTime[t] || []);
      if (!queue.length) {
        const next = findNextArrival(arrivalsByTime, t);
        timeline.push({ pid: "IDLE", start: t, end: next });
        t = next;
        enqueueArrivals(queue, arrivalsByTime[t] || []);
      }
      const currentPid = queue.shift();
      const run = runtime[currentPid];
      if (run.start === null) run.start = t;
      let slice = Math.min(quantum, run.remaining);
      while (slice > 0) {
        appendOrMergeSegment(timeline, currentPid, t, t + 1);
        t += 1;
        run.remaining -= 1;
        enqueueArrivals(queue, arrivalsByTime[t] || []);
        slice -= 1;
        if (run.remaining === 0) break;
      }
      if (run.remaining === 0) {
        run.completion = t;
        completed += 1;
      } else {
        queue.push(currentPid);
      }
    }
    return finalizeResult(timeline, runtime, sorted);
  }

  /**
   * @param {Object[]} processes Process list.
   * @param {Function} compare Comparator for selecting running process.
   * @returns {Object} Preemptive schedule result.
   * @description Generic unit-step preemptive engine for SRTF/Priority.
   */
  function runPreemptive(processes, compare) {
    const sorted = sortByArrivalPid(processes);
    const runtime = createRuntime(sorted);
    const timeline = [];
    let t = 0;
    let completed = 0;
    while (completed < sorted.length) {
      const ready = sorted.filter((p) => p.arrival <= t && runtime[p.pid].remaining > 0);
      if (!ready.length) {
        const nextArrival = sorted.find((p) => runtime[p.pid].remaining > 0).arrival;
        timeline.push({ pid: "IDLE", start: t, end: nextArrival });
        t = nextArrival;
        continue;
      }
      ready.sort((a, b) => compare(runtime[a.pid], runtime[b.pid]));
      const chosen = runtime[ready[0].pid];
      if (chosen.start === null) chosen.start = t;
      appendOrMergeSegment(timeline, chosen.pid, t, t + 1);
      chosen.remaining -= 1;
      t += 1;
      if (chosen.remaining === 0) {
        chosen.completion = t;
        completed += 1;
      }
    }
    return finalizeResult(timeline, runtime, sorted);
  }

  /**
   * @param {Object[]} sorted Sorted process list.
   * @returns {Object} Arrival dictionary.
   * @description Groups process IDs by arrival time for queue operations.
   */
  function groupArrivals(sorted) {
    const grouped = {};
    sorted.forEach((p) => {
      if (!grouped[p.arrival]) grouped[p.arrival] = [];
      grouped[p.arrival].push(p.pid);
      grouped[p.arrival].sort((a, b) => pidRank(a) - pidRank(b));
    });
    return grouped;
  }

  /**
   * @param {string[]} queue Queue storage.
   * @param {string[]} arrivals Newly arrived PIDs.
   * @returns {void}
   * @description Enqueues arrivals preserving sorted PID order.
   */
  function enqueueArrivals(queue, arrivals) {
    arrivals.forEach((pid) => queue.push(pid));
  }

  /**
   * @param {Object[]} timeline Timeline segments.
   * @param {string} pid Process ID or IDLE.
   * @param {number} start Start time.
   * @param {number} end End time.
   * @returns {void}
   * @description Merges consecutive segments for same PID.
   */
  function appendOrMergeSegment(timeline, pid, start, end) {
    const prev = timeline[timeline.length - 1];
    if (prev && prev.pid === pid && prev.end === start) {
      prev.end = end;
      return;
    }
    timeline.push({ pid, start, end });
  }

  /**
   * @param {Object} arrivals Arrival map keyed by time.
   * @param {number} time Current time.
   * @returns {number} Next arrival time.
   * @description Finds the nearest future arrival index.
   */
  function findNextArrival(arrivals, time) {
    const times = Object.keys(arrivals).map(Number).filter((v) => v > time);
    return Math.min(...times);
  }

  const SimulationEngine = {
    /**
     * @returns {void}
     * @description Starts simulation from initial state.
     */
    start() {
      const validation = UIController.getAndValidateProcesses();
      if (!validation.ok) return;
      const processes = validation.processes;
      state.processes = processes;
      state.simResult = SimulationEngine.runAlgorithm(processes);
      state.currentTime = 0;
      state.stepCursor = 0;
      state.simState = "running";
      GanttRenderer.prepare(state.simResult.timeline, processes);
      QueueRenderer.reset();
      UIController.renderResults(null);
      UIController.setButtons();
      SimulationEngine.scheduleTick();
    },

    /**
     * @param {Object[]} processes Input process list.
     * @returns {Object} Algorithm result object.
     * @description Dispatches to selected algorithm implementation.
     */
    runAlgorithm(processes) {
      if (state.algorithm === "FCFS") return runFCFS(processes);
      if (state.algorithm === "SJF_NP") return runSJFNonPreemptive(processes);
      if (state.algorithm === "SJF_P") return runSRTF(processes);
      if (state.algorithm === "PRIORITY_NP") return runPriorityNonPreemptive(processes);
      if (state.algorithm === "PRIORITY_P") return runPriorityPreemptive(processes);
      return runRoundRobin(processes, state.quantum);
    },

    /**
     * @returns {void}
     * @description Schedules the next time-unit tick with speed scaling.
     */
    scheduleTick() {
      if (state.simState !== "running") return;
      clearTimeout(state.timer);
      const delay = Math.max(45, Math.round(400 / state.speed));
      state.timer = setTimeout(() => SimulationEngine.tick(), delay);
    },

    /**
     * @returns {void}
     * @description Advances simulation by exactly one time unit.
     */
    tick() {
      if (!state.simResult || state.simState !== "running") return;
      const total = state.simResult.summary.totalTime;
      if (state.currentTime >= total) {
        SimulationEngine.complete();
        return;
      }
      state.currentTime += 1;
      const snapshot = state.simResult.snapshots[state.currentTime] || null;
      GanttRenderer.renderProgress(state.currentTime);
      QueueRenderer.render(snapshot);
      if (state.currentTime >= total) {
        SimulationEngine.complete();
        return;
      }
      SimulationEngine.scheduleTick();
    },

    /**
     * @returns {void}
     * @description Pauses active simulation loop.
     */
    pause() {
      if (state.simState !== "running") return;
      state.simState = "paused";
      clearTimeout(state.timer);
      UIController.setButtons();
    },

    /**
     * @returns {void}
     * @description Resumes simulation from paused state.
     */
    resume() {
      if (state.simState !== "paused") return;
      state.simState = "running";
      UIController.setButtons();
      SimulationEngine.scheduleTick();
    },

    /**
     * @returns {void}
     * @description Steps simulation one time unit without autoplay.
     */
    step() {
      if (state.simState === "idle" || state.simState === "completed") SimulationEngine.start();
      SimulationEngine.pause();
      SimulationEngine.tick();
      UIController.setButtons();
    },

    /**
     * @returns {void}
     * @description Completes simulation and renders final stats.
     */
    complete() {
      state.simState = "completed";
      clearTimeout(state.timer);
      QueueRenderer.render(state.simResult.snapshots[state.simResult.summary.totalTime] || null);
      UIController.renderResults(state.simResult);
      UIController.setButtons();
    },

    /**
     * @returns {void}
     * @description Clears simulation visuals and returns to idle.
     */
    reset() {
      clearTimeout(state.timer);
      state.simState = "idle";
      state.currentTime = 0;
      state.stepCursor = 0;
      state.simResult = null;
      GanttRenderer.clear();
      QueueRenderer.reset();
      UIController.renderResults(null);
      UIController.setButtons();
    }
  };

  const GanttRenderer = {
    /**
     * @param {Object[]} timeline Full timeline.
     * @param {Object[]} processes Process list.
     * @returns {void}
     * @description Initializes chart scale and clears previous content.
     */
    prepare(timeline, processes) {
      const axis = document.getElementById("timelineAxis");
      const track = document.getElementById("ganttTrack");
      axis.innerHTML = "";
      track.innerHTML = "";
      const total = timeline.length ? timeline[timeline.length - 1].end : 0;
      axis.style.width = `${Math.max(total, 1) * CONFIG.unitWidth}px`;
      track.style.width = `${Math.max(total, 1) * CONFIG.unitWidth}px`;
      for (let i = 0; i <= total; i += 1) {
        const tick = document.createElement("span");
        tick.className = "axis-tick mono";
        tick.textContent = String(i);
        axis.appendChild(tick);
      }
      timeline.forEach((segment) => track.appendChild(GanttRenderer.makeSegment(segment, processes)));
      GanttRenderer.renderProgress(0);
    },

    /**
     * @param {Object} segment Timeline segment.
     * @param {Object[]} processes Process list.
     * @returns {HTMLElement} Segment element.
     * @description Creates a single styled segment for the gantt row.
     */
    makeSegment(segment, processes) {
      const el = document.createElement("div");
      const dur = segment.end - segment.start;
      el.className = `segment ${segment.pid === "IDLE" ? "idle" : ""}`;
      el.style.width = `${dur * CONFIG.unitWidth}px`;
      el.dataset.start = String(segment.start);
      el.dataset.end = String(segment.end);
      el.dataset.tip = `${segment.pid}: ${segment.start} -> ${segment.end} (${dur})`;
      el.textContent = segment.pid;
      if (segment.pid !== "IDLE") el.style.background = colorForPid(segment.pid, processes);
      return el;
    },

    /**
     * @param {number} currentTime Current simulation time.
     * @returns {void}
     * @description Applies clipping so timeline animates left-to-right.
     */
    renderProgress(currentTime) {
      const marker = document.getElementById("timeMarker");
      const x = currentTime * CONFIG.unitWidth;
      marker.style.transform = `translateX(${x}px)`;
      const segments = [...document.querySelectorAll(".segment")];
      segments.forEach((seg) => {
        const start = Number(seg.dataset.start);
        const end = Number(seg.dataset.end);
        const total = end - start;
        const shown = Math.max(0, Math.min(currentTime - start, total));
        seg.style.opacity = shown > 0 ? "1" : "0.2";
        seg.style.clipPath = `inset(0 ${(total - shown) * CONFIG.unitWidth}px 0 0)`;
      });
    },

    /**
     * @returns {void}
     * @description Clears gantt and marker to initial empty state.
     */
    clear() {
      document.getElementById("timelineAxis").innerHTML = "";
      document.getElementById("ganttTrack").innerHTML = "";
      document.getElementById("timeMarker").style.transform = "translateX(0)";
    }
  };

  const QueueRenderer = {
    /**
     * @returns {void}
     * @description Resets queue, running card, and completed list.
     */
    reset() {
      document.getElementById("readyQueue").innerHTML = "";
      document.getElementById("completedList").innerHTML = "";
      QueueRenderer.setRunningIdle();
    },

    /**
     * @param {Object|null} snapshot Snapshot at current time.
     * @returns {void}
     * @description Renders queue, running info, and completed cards.
     */
    render(snapshot) {
      if (!snapshot) return;
      QueueRenderer.renderReady(snapshot.ready);
      QueueRenderer.renderRunning(snapshot.running, snapshot.turnElapsed);
      QueueRenderer.renderCompleted(snapshot.completed);
    },

    /**
     * @param {Object[]} readyList Waiting processes.
     * @returns {void}
     * @description Paints ready queue pills in exact queue order.
     */
    renderReady(readyList) {
      const wrap = document.getElementById("readyQueue");
      wrap.innerHTML = "";
      readyList.forEach((item) => {
        const pill = document.createElement("div");
        pill.className = "queue-pill mono";
        pill.style.borderLeftColor = colorForPid(item.pid, state.processes);
        pill.textContent = `${item.pid} | rem:${item.remaining} | pr:${item.priority}`;
        wrap.appendChild(pill);
      });
    },

    /**
     * @param {Object|null} running Running process details.
     * @param {number} turnElapsed Current turn elapsed value.
     * @returns {void}
     * @description Updates active running process card or idle state.
     */
    renderRunning(running, turnElapsed) {
      if (!running) {
        QueueRenderer.setRunningIdle();
        return;
      }
      const card = document.getElementById("runningCard");
      card.classList.add("active");
      card.classList.remove("idle");
      card.style.borderColor = colorForPid(running.pid, state.processes);
      card.querySelector(".pid").textContent = running.pid;
      document.getElementById("runOriginal").textContent = String(running.burst);
      document.getElementById("runRemaining").textContent = String(running.remaining);
      document.getElementById("runTurnElapsed").textContent = String(turnElapsed);
    },

    /**
     * @returns {void}
     * @description Displays CPU idle state on running process card.
     */
    setRunningIdle() {
      const card = document.getElementById("runningCard");
      card.classList.remove("active");
      card.classList.add("idle");
      card.style.borderColor = "var(--border-color)";
      card.querySelector(".pid").textContent = "CPU IDLE";
      document.getElementById("runOriginal").textContent = "-";
      document.getElementById("runRemaining").textContent = "-";
      document.getElementById("runTurnElapsed").textContent = "0";
    },

    /**
     * @param {Object[]} completed Completed process records.
     * @returns {void}
     * @description Paints completion cards with core metrics.
     */
    renderCompleted(completed) {
      const wrap = document.getElementById("completedList");
      wrap.innerHTML = "";
      completed.forEach((item) => {
        const card = document.createElement("div");
        card.className = "done-card mono";
        card.style.borderLeftColor = colorForPid(item.pid, state.processes);
        card.textContent = `${item.pid} | C:${item.completion} TAT:${item.turnaround} WT:${item.waiting}`;
        wrap.appendChild(card);
      });
    }
  };

  const StatsCalculator = {
    /**
     * @param {Object[]} rows Per-process results.
     * @param {Object[]} timeline Full timeline.
     * @returns {Object} Summary metrics object.
     * @description Calculates averages, throughput, and utilization.
     */
    computeSummary(rows, timeline) {
      const n = rows.length || 1;
      const avgWaiting = rows.reduce((s, r) => s + r.waiting, 0) / n;
      const avgTurnaround = rows.reduce((s, r) => s + r.turnaround, 0) / n;
      const totalBurst = rows.reduce((s, r) => s + r.burst, 0);
      const totalTime = timeline.length ? timeline[timeline.length - 1].end : 0;
      const throughput = totalTime > 0 ? rows.length / totalTime : 0;
      const cpuUtil = totalTime > 0 ? (totalBurst / totalTime) * 100 : 0;
      return { avgWaiting, avgTurnaround, throughput, cpuUtil, totalTime };
    },

    /**
     * @param {Object[]} timeline Segment list.
     * @param {Object[]} processes Original process list.
     * @returns {Object[]} Snapshot list indexed by time.
     * @description Builds per-time simulation snapshots for UI playback.
     */
    buildSnapshots(timeline, processes) {
      const total = timeline.length ? timeline[timeline.length - 1].end : 0;
      const base = createRuntime(processes);
      const snapshots = [];
      let turnElapsed = 0;
      let prevPid = "IDLE";
      for (let t = 0; t <= total; t += 1) {
        const runningPid = StatsCalculator.runningAt(timeline, t);
        turnElapsed = runningPid && runningPid === prevPid ? turnElapsed + 1 : (runningPid ? 1 : 0);
        prevPid = runningPid || "IDLE";
        const running = runningPid ? base[runningPid] : null;
        if (runningPid) base[runningPid].remaining -= 1;
        const ready = StatsCalculator.readyAt(processes, base, t, runningPid);
        const completed = StatsCalculator.completedAt(processes, base, timeline);
        snapshots[t + 1] = { ready, running: running ? { ...running } : null, turnElapsed, completed };
      }
      return snapshots;
    },

    /**
     * @param {Object[]} timeline Segment list.
     * @param {number} time Time index.
     * @returns {string|null} Running PID at time.
     * @description Finds active PID by checking containing timeline segment.
     */
    runningAt(timeline, time) {
      const seg = timeline.find((s) => s.start <= time && s.end > time);
      return seg && seg.pid !== "IDLE" ? seg.pid : null;
    },

    /**
     * @param {Object[]} processes Process list.
     * @param {Object} runtime Runtime map.
     * @param {number} time Time index.
     * @param {string|null} runningPid Running PID.
     * @returns {Object[]} Ready list.
     * @description Collects arrived, unfinished, non-running processes.
     */
    readyAt(processes, runtime, time, runningPid) {
      return processes
        .filter((p) => p.arrival <= time && runtime[p.pid].remaining > 0 && p.pid !== runningPid)
        .sort((a, b) => a.arrival - b.arrival || pidRank(a.pid) - pidRank(b.pid))
        .map((p) => ({ pid: p.pid, remaining: runtime[p.pid].remaining, priority: p.priority }));
    },

    /**
     * @param {Object[]} processes Process list.
     * @param {Object} runtime Runtime map.
     * @param {Object[]} timeline Segment list.
     * @returns {Object[]} Completed card rows.
     * @description Returns all process cards finished at or before time.
     */
    completedAt(processes, runtime, timeline) {
      return processes
        .filter((p) => runtime[p.pid].remaining <= 0)
        .sort((a, b) => pidRank(a.pid) - pidRank(b.pid))
        .map((p) => {
          const completion = findCompletionTime(timeline, p.pid);
          const turnaround = completion - p.arrival;
          return { pid: p.pid, completion, turnaround, waiting: turnaround - p.burst };
        });
    }
  };

  const StorageManager = {
    /**
     * @returns {void}
     * @description Writes current input, options, and theme to localStorage.
     */
    save() {
      const payload = {
        processes: state.processes,
        algorithm: state.algorithm,
        quantum: state.quantum,
        theme: state.theme,
        selectedScenario: state.selectedScenario
      };
      localStorage.setItem(CONFIG.storageKey, JSON.stringify(payload));
    },

    /**
     * @returns {Object|null} Saved session payload or null.
     * @description Reads and parses persisted session from storage.
     */
    load() {
      const raw = localStorage.getItem(CONFIG.storageKey);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch (error) {
        return null;
      }
    },

    /**
     * @returns {void}
     * @description Performs debounced autosave after input changes.
     */
    debounceSave() {
      clearTimeout(state.saveDebounce);
      state.saveDebounce = setTimeout(() => StorageManager.save(), CONFIG.autoSaveDelay);
    }
  };

  const AlgorithmComparator = {
    /**
     * @returns {void}
     * @description Runs all algorithms and shows side-by-side metrics.
     */
    runAndShow() {
      const validation = UIController.getAndValidateProcesses();
      if (!validation.ok) return;
      const list = validation.processes;
      const results = CONFIG.algorithms.map((key) => {
        const res = key === "RR" ? runRoundRobin(list, state.quantum) : SimulationEngine.runAlgorithmForKey(key, list);
        return { key, label: CONFIG.labels[key], summary: res.summary };
      });
      AlgorithmComparator.renderTable(results);
      AlgorithmComparator.renderBars(results);
      UIController.showCompareModal(true);
    },

    /**
     * @param {Object[]} rows Comparison rows.
     * @returns {void}
     * @description Renders the algorithm comparison metric table.
     */
    renderTable(rows) {
      const bestKey = [...rows].sort((a, b) => a.summary.avgWaiting - b.summary.avgWaiting)[0].key;
      const body = document.getElementById("comparisonBody");
      body.innerHTML = "";
      rows.forEach((row) => {
        const tr = document.createElement("tr");
        if (row.key === bestKey) tr.className = "winner";
        tr.innerHTML = `
          <td>${row.label}</td>
          <td class="mono">${row.summary.avgWaiting.toFixed(2)}</td>
          <td class="mono">${row.summary.avgTurnaround.toFixed(2)}</td>
          <td class="mono">${row.summary.throughput.toFixed(3)}</td>
          <td class="mono">${row.summary.cpuUtil.toFixed(2)}%</td>
        `;
        body.appendChild(tr);
      });
    },

    /**
     * @param {Object[]} rows Comparison rows.
     * @returns {void}
     * @description Renders pure-CSS bar chart for avg waiting comparison.
     */
    renderBars(rows) {
      const max = Math.max(...rows.map((r) => r.summary.avgWaiting), 1);
      const best = [...rows].sort((a, b) => a.summary.avgWaiting - b.summary.avgWaiting)[0].key;
      const wrap = document.getElementById("comparisonBars");
      wrap.innerHTML = "";
      rows.forEach((row) => {
        const line = document.createElement("div");
        line.className = "bar-row";
        const width = (row.summary.avgWaiting / max) * 100;
        line.innerHTML = `
          <span>${row.label}</span>
          <div class="bar ${row.key === best ? "winner" : ""}" style="width:${width}%"></div>
          <strong class="mono">${row.summary.avgWaiting.toFixed(2)}</strong>
        `;
        wrap.appendChild(line);
      });
    }
  };

  const SimulationVerifier = {
    /**
     * @param {Object[]} processes Process list to verify against.
     * @returns {{ok:boolean,message:string}} Verification result.
     * @description Runs all algorithms and checks timeline/stat invariants.
     */
    verifyAll(processes) {
      const errors = [];
      CONFIG.algorithms.forEach((key) => {
        const result = SimulationEngine.runAlgorithmForKey(key, processes);
        const issues = SimulationVerifier.validateResult(result, processes);
        issues.forEach((issue) => errors.push(`${CONFIG.labels[key]}: ${issue}`));
      });
      if (!errors.length) return { ok: true, message: "All algorithms passed invariant checks." };
      const preview = errors.slice(0, 2).join(" | ");
      return { ok: false, message: `${errors.length} verification issue(s): ${preview}` };
    },

    /**
     * @param {Object} result Algorithm simulation result.
     * @param {Object[]} processes Input processes.
     * @returns {string[]} Validation issues list.
     * @description Validates schedule integrity and metric consistency.
     */
    validateResult(result, processes) {
      const issues = [];
      const timeline = result.timeline;
      const cpuBurst = timeline.filter((s) => s.pid !== "IDLE").reduce((sum, s) => sum + (s.end - s.start), 0);
      const expectedBurst = processes.reduce((sum, p) => sum + p.burst, 0);
      if (cpuBurst !== expectedBurst) issues.push("CPU executed burst sum mismatch.");
      for (let i = 1; i < timeline.length; i += 1) {
        if (timeline[i - 1].end !== timeline[i].start) issues.push("Timeline has gap or overlap.");
      }
      result.perProcess.forEach((row) => {
        if (row.completion < row.arrival) issues.push(`Invalid completion for ${row.pid}.`);
        if (row.waiting < 0 || row.response < 0) issues.push(`Negative waiting/response for ${row.pid}.`);
        if (row.turnaround !== row.completion - row.arrival) issues.push(`TAT mismatch for ${row.pid}.`);
        if (row.waiting !== row.turnaround - row.burst) issues.push(`WT mismatch for ${row.pid}.`);
      });
      return issues;
    }
  };

  const UIController = {
    /**
     * @returns {void}
     * @description Wires all DOM events for controls and inputs.
     */
    bindEvents() {
      UIController.bindTopControls();
      UIController.bindInputControls();
      UIController.bindSimulationControls();
      UIController.bindResultsControls();
      UIController.bindModalControls();
    },

    /**
     * @returns {void}
     * @description Binds theme and save/load session buttons.
     */
    bindTopControls() {
      document.getElementById("themeToggle").addEventListener("click", UIController.toggleTheme);
      document.getElementById("saveSessionBtn").addEventListener("click", () => UIController.manualSave());
      document.getElementById("loadSessionBtn").addEventListener("click", () => UIController.manualLoad());
    },

    /**
     * @returns {void}
     * @description Binds process-table and algorithm input controls.
     */
    bindInputControls() {
      document.getElementById("addProcessBtn").addEventListener("click", () => UIController.addProcessRow());
      document.getElementById("randomBtn").addEventListener("click", () => UIController.randomGenerate());
      document.getElementById("clearBtn").addEventListener("click", () => UIController.clearAll());
      document.getElementById("loadScenarioBtn").addEventListener("click", () => UIController.loadScenario());
      document.getElementById("verifyBtn").addEventListener("click", () => UIController.verifyAlgorithms());
      document.getElementById("scenarioSelect").addEventListener("change", UIController.handleScenarioChange);
      document.getElementById("algorithmSelect").addEventListener("change", UIController.handleAlgorithmChange);
      document.getElementById("timeQuantum").addEventListener("input", UIController.handleQuantumInput);
      document.getElementById("compareBtn").addEventListener("click", () => AlgorithmComparator.runAndShow());
      document.getElementById("processTableBody").addEventListener("input", UIController.handleTableInput);
      document.getElementById("processTableBody").addEventListener("click", UIController.handleDeleteClick);
    },

    /**
     * @returns {void}
     * @description Binds simulation state machine controls.
     */
    bindSimulationControls() {
      document.getElementById("startBtn").addEventListener("click", () => SimulationEngine.start());
      document.getElementById("pauseBtn").addEventListener("click", () => SimulationEngine.pause());
      document.getElementById("resumeBtn").addEventListener("click", () => SimulationEngine.resume());
      document.getElementById("stepBtn").addEventListener("click", () => SimulationEngine.step());
      document.getElementById("resetBtn").addEventListener("click", () => SimulationEngine.reset());
      document.getElementById("speedSlider").addEventListener("input", UIController.handleSpeedChange);
    },

    /**
     * @returns {void}
     * @description Binds export and sortable table controls.
     */
    bindResultsControls() {
      document.getElementById("exportCsvBtn").addEventListener("click", UIController.exportCSV);
      document.getElementById("exportJsonBtn").addEventListener("click", UIController.exportJSON);
      document.querySelectorAll("#resultsTable thead th[data-sort]").forEach((th) => {
        th.addEventListener("click", () => UIController.sortResults(th.dataset.sort));
      });
    },

    /**
     * @returns {void}
     * @description Binds compare modal open/close interactions.
     */
    bindModalControls() {
      document.getElementById("closeCompareBtn").addEventListener("click", () => UIController.showCompareModal(false));
      document.getElementById("compareModal").addEventListener("click", (event) => {
        if (event.target.id === "compareModal") UIController.showCompareModal(false);
      });
    },

    /**
     * @returns {void}
     * @description Adds a process row with optional initial data.
     */
    addProcessRow(data = null) {
      const tbody = document.getElementById("processTableBody");
      const index = tbody.children.length + 1;
      const defaults = data || { pid: `P${index}`, arrival: 0, burst: 1, priority: 1 };
      const row = document.createElement("tr");
      row.innerHTML = `
        <td><input type="text" class="pid-input" value="${defaults.pid}" /><small class="error-msg"></small></td>
        <td><input type="number" class="arrival-input mono" min="0" value="${defaults.arrival}" /><small class="error-msg"></small></td>
        <td><input type="number" class="burst-input mono" min="1" value="${defaults.burst}" /><small class="error-msg"></small></td>
        <td class="priority-col"><input type="number" class="priority-input mono" min="1" value="${defaults.priority}" /><small class="error-msg"></small></td>
        <td><button class="btn btn-outline delete-row" type="button">Delete</button></td>
      `;
      tbody.appendChild(row);
      UIController.applyPriorityState();
      UIController.syncProcessesFromTable();
      StorageManager.debounceSave();
    },

    /**
     * @returns {void}
     * @description Generates random 4-6 process rows with sensible ranges.
     */
    randomGenerate() {
      UIController.clearAll(false);
      const count = 4 + Math.floor(Math.random() * 3);
      for (let i = 1; i <= count; i += 1) {
        UIController.addProcessRow({
          pid: `P${i}`,
          arrival: Math.floor(Math.random() * 9),
          burst: 1 + Math.floor(Math.random() * 10),
          priority: 1 + Math.floor(Math.random() * 5)
        });
      }
      showToast("Random processes generated.");
    },

    /**
     * @param {boolean} showToastFlag Whether to show toast message.
     * @returns {void}
     * @description Removes all process rows and resets simulation state.
     */
    clearAll(showToastFlag = true) {
      document.getElementById("processTableBody").innerHTML = "";
      UIController.syncProcessesFromTable();
      SimulationEngine.reset();
      if (showToastFlag) showToast("All processes cleared.");
    },

    /**
     * @returns {void}
     * @description Loads selected edge-case scenario into process table.
     */
    loadScenario() {
      const key = state.selectedScenario;
      const rows = key === "largeSet" ? buildLargeScenario() : CONFIG.scenarios[key];
      UIController.clearAll(false);
      rows.forEach((proc) => UIController.addProcessRow(proc));
      if (key === "rrLargeQuantum") {
        state.algorithm = "RR";
        state.quantum = 20;
        document.getElementById("algorithmSelect").value = "RR";
        document.getElementById("timeQuantum").value = "20";
        UIController.applyQuantumState();
      }
      showToast("Scenario loaded.");
    },

    /**
     * @returns {void}
     * @description Verifies all algorithm invariants for current process set.
     */
    verifyAlgorithms() {
      const validation = UIController.getAndValidateProcesses();
      if (!validation.ok) return;
      const outcome = SimulationVerifier.verifyAll(validation.processes);
      showToast(outcome.message);
    },

    /**
     * @returns {void}
     * @description Updates selected scenario state from dropdown.
     */
    handleScenarioChange() {
      state.selectedScenario = document.getElementById("scenarioSelect").value;
      StorageManager.debounceSave();
    },

    /**
     * @returns {void}
     * @description Keeps state.processes synchronized with table values.
     */
    syncProcessesFromTable() {
      state.processes = UIController.readProcessesFromTable();
    },

    /**
     * @returns {Object[]} Parsed process list.
     * @description Reads all process rows from the input table.
     */
    readProcessesFromTable() {
      const rows = [...document.querySelectorAll("#processTableBody tr")];
      return rows.map((row) => normalizeProcess({
        pid: row.querySelector(".pid-input").value,
        arrival: row.querySelector(".arrival-input").value,
        burst: row.querySelector(".burst-input").value,
        priority: row.querySelector(".priority-input").value
      }));
    },

    /**
     * @returns {{ok:boolean, processes:Object[]}} Validation result.
     * @description Validates process inputs and returns normalized data.
     */
    getAndValidateProcesses() {
      const processes = UIController.readProcessesFromTable();
      const errors = validateProcesses(processes, state.algorithm, state.quantum);
      UIController.renderValidation(errors);
      return { ok: errors.length === 0, processes };
    },

    /**
     * @param {Object[]} errors Validation errors.
     * @returns {void}
     * @description Prints inline and global validation feedback.
     */
    renderValidation(errors) {
      document.querySelectorAll("#processTableBody small.error-msg").forEach((el) => (el.textContent = ""));
      document.getElementById("processError").textContent = "";
      document.getElementById("quantumError").textContent = "";
      if (!errors.length) return;
      const global = [];
      errors.forEach((err) => {
        if (err.type === "quantum") document.getElementById("quantumError").textContent = err.message;
        if (err.type === "global") global.push(err.message);
        if (err.type === "row") UIController.renderRowFieldError(err);
      });
      document.getElementById("processError").textContent = global.join(" ");
    },

    /**
     * @param {Object} err Row-level validation error object.
     * @returns {void}
     * @description Writes an inline error message under a table field.
     */
    renderRowFieldError(err) {
      const row = document.querySelectorAll("#processTableBody tr")[err.rowIndex];
      if (!row) return;
      const selectorMap = {
        pid: ".pid-input",
        arrival: ".arrival-input",
        burst: ".burst-input",
        priority: ".priority-input"
      };
      const input = row.querySelector(selectorMap[err.field]);
      if (!input) return;
      const small = input.parentElement.querySelector("small.error-msg");
      if (small) small.textContent = err.message;
    },

    /**
     * @returns {void}
     * @description Updates algorithm state and dependent input visibility.
     */
    handleAlgorithmChange() {
      state.algorithm = document.getElementById("algorithmSelect").value;
      UIController.applyPriorityState();
      UIController.applyQuantumState();
      StorageManager.debounceSave();
    },

    /**
     * @returns {void}
     * @description Updates quantum state from input control.
     */
    handleQuantumInput() {
      state.quantum = Number(document.getElementById("timeQuantum").value);
      StorageManager.debounceSave();
    },

    /**
     * @returns {void}
     * @description Applies quantum field enabled/visible rules.
     */
    applyQuantumState() {
      const field = document.getElementById("quantumField");
      const input = document.getElementById("timeQuantum");
      const enabled = state.algorithm === "RR";
      field.style.visibility = enabled ? "visible" : "hidden";
      input.disabled = !enabled;
    },

    /**
     * @returns {void}
     * @description Disables priority input visuals for non-priority algorithms.
     */
    applyPriorityState() {
      const enabled = state.algorithm.includes("PRIORITY");
      document.querySelectorAll(".priority-col").forEach((cell) => cell.classList.toggle("priority-disabled", !enabled));
      document.querySelectorAll(".priority-input").forEach((input) => (input.disabled = !enabled));
    },

    /**
     * @returns {void}
     * @description Handles process table edits with autosave trigger.
     */
    handleTableInput() {
      UIController.syncProcessesFromTable();
      StorageManager.debounceSave();
    },

    /**
     * @param {MouseEvent} event Click event.
     * @returns {void}
     * @description Deletes clicked process row and syncs state.
     */
    handleDeleteClick(event) {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.classList.contains("delete-row")) return;
      target.closest("tr").remove();
      UIController.syncProcessesFromTable();
      StorageManager.debounceSave();
    },

    /**
     * @returns {void}
     * @description Updates playback speed and on-screen speed label.
     */
    handleSpeedChange() {
      state.speed = Number(document.getElementById("speedSlider").value);
      document.getElementById("speedLabel").textContent = `${state.speed.toFixed(2)}×`;
      if (state.simState === "running") SimulationEngine.scheduleTick();
    },

    /**
     * @returns {void}
     * @description Enables and disables control buttons by state machine.
     */
    setButtons() {
      const s = state.simState;
      setDisabled("startBtn", !(s === "idle" || s === "completed"));
      setDisabled("pauseBtn", s !== "running");
      setDisabled("resumeBtn", s !== "paused");
      setDisabled("stepBtn", !(s === "idle" || s === "paused" || s === "completed"));
      setDisabled("resetBtn", s === "idle");
    },

    /**
     * @param {Object|null} result Simulation result.
     * @returns {void}
     * @description Renders sortable results table and summary row.
     */
    renderResults(result) {
      const panel = document.getElementById("resultsPanel");
      if (!result) {
        panel.classList.add("hidden");
        document.getElementById("resultsBody").innerHTML = "";
        document.getElementById("resultsSummary").innerHTML = "";
        return;
      }
      panel.classList.remove("hidden");
      const rows = sortRows(result.perProcess, state.sort.key, state.sort.dir);
      UIController.renderResultRows(rows);
      UIController.renderSummary(result.summary);
    },

    /**
     * @param {Object[]} rows Sorted result rows.
     * @returns {void}
     * @description Paints process result table body with row highlighting.
     */
    renderResultRows(rows) {
      const body = document.getElementById("resultsBody");
      body.innerHTML = "";
      const minWait = Math.min(...rows.map((r) => r.waiting));
      const maxWait = Math.max(...rows.map((r) => r.waiting));
      rows.forEach((row) => {
        const tr = document.createElement("tr");
        if (row.waiting === minWait) tr.classList.add("best-row");
        if (row.waiting === maxWait) tr.classList.add("worst-row");
        tr.innerHTML = `
          <td>${row.pid}</td><td class="mono">${row.arrival}</td><td class="mono">${row.burst}</td>
          <td class="mono">${row.priority}</td><td class="mono">${row.completion}</td>
          <td class="mono">${row.waiting}</td><td class="mono">${row.turnaround}</td><td class="mono">${row.response}</td>
        `;
        body.appendChild(tr);
      });
    },

    /**
     * @param {Object} summary Summary metrics.
     * @returns {void}
     * @description Renders the bottom summary row of results table.
     */
    renderSummary(summary) {
      const foot = document.getElementById("resultsSummary");
      foot.innerHTML = `
        <tr>
          <th colspan="2">Avg WT: <span class="mono">${summary.avgWaiting.toFixed(2)}</span></th>
          <th colspan="2">Avg TAT: <span class="mono">${summary.avgTurnaround.toFixed(2)}</span></th>
          <th colspan="2">Throughput: <span class="mono">${summary.throughput.toFixed(3)}</span></th>
          <th colspan="2">CPU Util: <span class="mono">${summary.cpuUtil.toFixed(2)}%</span></th>
        </tr>
      `;
    },

    /**
     * @param {string} key Sort key.
     * @returns {void}
     * @description Toggles sorting state and re-renders result rows.
     */
    sortResults(key) {
      if (!state.simResult) return;
      if (state.sort.key === key) state.sort.dir = state.sort.dir === "asc" ? "desc" : "asc";
      else state.sort = { key, dir: "asc" };
      UIController.renderResults(state.simResult);
    },

    /**
     * @returns {void}
     * @description Exports current result table to CSV download.
     */
    exportCSV() {
      if (!state.simResult) return;
      const headers = ["PID", "Arrival", "Burst", "Priority", "Completion", "Waiting", "Turnaround", "Response"];
      const lines = [headers.join(",")];
      state.simResult.perProcess.forEach((r) => lines.push([r.pid, r.arrival, r.burst, r.priority, r.completion, r.waiting, r.turnaround, r.response].join(",")));
      downloadFile("cpu-schedule-results.csv", lines.join("\n"), "text/csv");
      showToast("CSV exported.");
    },

    /**
     * @returns {void}
     * @description Exports full simulation result object to JSON.
     */
    exportJSON() {
      if (!state.simResult) return;
      downloadFile("cpu-schedule-results.json", JSON.stringify(state.simResult, null, 2), "application/json");
      showToast("JSON exported.");
    },

    /**
     * @returns {void}
     * @description Toggles between dark and light themes.
     */
    toggleTheme() {
      state.theme = state.theme === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", state.theme);
      StorageManager.debounceSave();
    },

    /**
     * @returns {void}
     * @description Manually saves current session to storage.
     */
    manualSave() {
      state.processes = UIController.readProcessesFromTable();
      StorageManager.save();
      showToast("Session saved.");
    },

    /**
     * @returns {void}
     * @description Loads last saved session and applies to UI.
     */
    manualLoad() {
      const saved = StorageManager.load();
      if (!saved) {
        showToast("No saved session found.");
        return;
      }
      applySession(saved);
      showToast("Session loaded.");
    },

    /**
     * @param {boolean} show Whether modal should be shown.
     * @returns {void}
     * @description Opens or closes the comparison modal.
     */
    showCompareModal(show) {
      const modal = document.getElementById("compareModal");
      modal.classList.toggle("hidden", !show);
      modal.setAttribute("aria-hidden", String(!show));
    }
  };

  /**
   * @param {string} id Element id.
   * @param {boolean} disabled Disabled state.
   * @returns {void}
   * @description Convenience wrapper for button enabled states.
   */
  function setDisabled(id, disabled) {
    const el = document.getElementById(id);
    if (el) el.disabled = disabled;
  }

  /**
   * @param {Object[]} processes Process list.
   * @param {string} algorithm Selected algorithm.
   * @param {number} quantum Round-robin quantum.
   * @returns {Object[]} Validation errors.
   * @description Validates all process and global input constraints.
   */
  function validateProcesses(processes, algorithm, quantum) {
    const errs = [];
    if (!processes.length) errs.push({ type: "global", message: "At least 1 process is required." });
    const pidSet = new Set();
    processes.forEach((p, i) => {
      if (!p.pid) errs.push({ type: "row", rowIndex: i, field: "pid", message: "PID is required." });
      if (pidSet.has(p.pid)) errs.push({ type: "row", rowIndex: i, field: "pid", message: "Duplicate PID." });
      pidSet.add(p.pid);
      if (!Number.isFinite(p.arrival) || p.arrival < 0) errs.push({ type: "row", rowIndex: i, field: "arrival", message: "Arrival >= 0 required." });
      if (!Number.isFinite(p.burst) || p.burst < 1) errs.push({ type: "row", rowIndex: i, field: "burst", message: "Burst >= 1 required." });
      if (!Number.isFinite(p.priority) || p.priority < 1) errs.push({ type: "row", rowIndex: i, field: "priority", message: "Priority >= 1 required." });
    });
    if (algorithm === "RR" && (!Number.isFinite(quantum) || quantum < 1)) errs.push({ type: "quantum", message: "Time quantum must be >= 1." });
    return errs;
  }

  /**
   * @param {Object[]} rows Result rows.
   * @param {string} key Sort key.
   * @param {string} dir Sort direction.
   * @returns {Object[]} Sorted rows.
   * @description Sorts results table data by selected key/direction.
   */
  function sortRows(rows, key, dir) {
    const sorted = [...rows].sort((a, b) => {
      const va = key === "pid" ? pidRank(a.pid) : a[key];
      const vb = key === "pid" ? pidRank(b.pid) : b[key];
      return va > vb ? 1 : va < vb ? -1 : 0;
    });
    return dir === "asc" ? sorted : sorted.reverse();
  }

  /**
   * @param {Object[]} timeline Timeline segments.
   * @param {string} pid Process ID.
   * @returns {number} Completion time.
   * @description Returns the final end time segment for a process.
   */
  function findCompletionTime(timeline, pid) {
    const segs = timeline.filter((s) => s.pid === pid);
    return segs[segs.length - 1].end;
  }

  /**
   * @param {string} pid Process ID.
   * @param {Object[]} processes Process list.
   * @returns {string} HSL color value.
   * @description Generates deterministic vivid process colors by PID.
   */
  function colorForPid(pid, processes) {
    const list = processes.map((p) => p.pid).sort((a, b) => pidRank(a) - pidRank(b));
    const index = Math.max(0, list.indexOf(pid));
    const hue = (index * 57 + 210) % 360;
    return `hsl(${hue} 78% 54%)`;
  }

  /**
   * @param {string} filename Download file name.
   * @param {string} content File content.
   * @param {string} type MIME type.
   * @returns {void}
   * @description Triggers browser download for text payloads.
   */
  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  /**
   * @param {string} message Toast message.
   * @returns {void}
   * @description Shows temporary toast notification in bottom-right.
   */
  function showToast(message) {
    const wrap = document.getElementById("toastContainer");
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    wrap.appendChild(toast);
    setTimeout(() => toast.remove(), CONFIG.toastMs);
  }

  /**
   * @param {Object} session Session payload.
   * @returns {void}
   * @description Applies a saved session into all input controls.
   */
  function applySession(session) {
    document.getElementById("processTableBody").innerHTML = "";
    (session.processes || []).forEach((proc) => UIController.addProcessRow(proc));
    state.algorithm = session.algorithm || "FCFS";
    state.quantum = Number(session.quantum || CONFIG.defaultQuantum);
    state.theme = session.theme || "dark";
    state.selectedScenario = session.selectedScenario || "allAtZero";
    document.getElementById("algorithmSelect").value = state.algorithm;
    document.getElementById("timeQuantum").value = String(state.quantum);
    document.getElementById("scenarioSelect").value = state.selectedScenario;
    document.documentElement.setAttribute("data-theme", state.theme);
    UIController.applyPriorityState();
    UIController.applyQuantumState();
    UIController.syncProcessesFromTable();
  }

  /**
   * @returns {void}
   * @description Populates default sample rows for first load.
   */
  function loadDefaultSample() {
    CONFIG.sample.forEach((proc) => UIController.addProcessRow(proc));
  }

  /**
   * @returns {Object[]} Large deterministic process set.
   * @description Builds 24 processes to stress timeline scrolling behavior.
   */
  function buildLargeScenario() {
    const rows = [];
    for (let i = 1; i <= 24; i += 1) {
      rows.push({
        pid: `P${i}`,
        arrival: i % 9,
        burst: (i % 10) + 1,
        priority: (i % 5) + 1
      });
    }
    return rows;
  }

  /**
   * @returns {void}
   * @description Initializes application modules and restores session.
   */
  function init() {
    SimulationEngine.runAlgorithmForKey = (key, processes) => {
      if (key === "FCFS") return runFCFS(processes);
      if (key === "SJF_NP") return runSJFNonPreemptive(processes);
      if (key === "SJF_P") return runSRTF(processes);
      if (key === "PRIORITY_NP") return runPriorityNonPreemptive(processes);
      if (key === "PRIORITY_P") return runPriorityPreemptive(processes);
      return runRoundRobin(processes, state.quantum);
    };
    UIController.bindEvents();
    const saved = StorageManager.load();
    if (saved) applySession(saved);
    else loadDefaultSample();
    document.getElementById("scenarioSelect").value = state.selectedScenario;
    UIController.applyQuantumState();
    UIController.applyPriorityState();
    UIController.setButtons();
    document.getElementById("speedSlider").value = String(CONFIG.defaultSpeed);
    document.getElementById("speedLabel").textContent = `${CONFIG.defaultSpeed.toFixed(2)}×`;
  }

  document.addEventListener("DOMContentLoaded", init);
})();
