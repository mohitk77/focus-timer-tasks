import {
  AMBIENT_SOUNDS,
  MODES,
  addScratchpadItem,
  addTask,
  applySettings,
  clearCompletedTasks,
  clearSessionLog,
  completeCurrentPhase,
  computeRemainingMs,
  computeStreak,
  deleteScratchpadItem,
  deleteTaskById,
  filterAndSortTasks,
  formatTime,
  getLast7DaysSeries,
  getTodayKey,
  getUniqueTags,
  moveTask,
  normalizeState,
  pauseTimer,
  promoteScratchpadToTask,
  resetTimer,
  restoreTask,
  startTimer,
  switchTimerMode,
  toggleTaskDone,
  updateTaskDetails,
} from "./state.js";
import { loadState, saveState } from "./storage.js";
import { playChime, setAmbientSound, setAmbientVolume, stopAmbientSound } from "./sound.js";

const RING_CIRCUMFERENCE = 2 * Math.PI * 104;

const PHASE_COPY = {
  [MODES.focus]: { label: "Deep work", startLabel: "Start focus", name: "Focus" },
  [MODES.shortBreak]: { label: "Short rest", startLabel: "Start break", name: "Short break" },
  [MODES.longBreak]: { label: "Recharge", startLabel: "Start break", name: "Long break" },
};

const AMBIENT_LABELS = {
  [AMBIENT_SOUNDS.off]: "Off",
  [AMBIENT_SOUNDS.rain]: "Rain",
  [AMBIENT_SOUNDS.brown]: "Brown noise",
  [AMBIENT_SOUNDS.cafe]: "Cafe",
};

let state = loadState();
let searchQuery = "";
let editingTaskId = null;
let lastDeleted = null;
let toastTimer = null;
let tickIntervalId = null;
let lastNonOffAmbient =
  state.settings.ambientSound !== AMBIENT_SOUNDS.off
    ? state.settings.ambientSound
    : AMBIENT_SOUNDS.rain;
let ambientActiveInSession = false;

const el = {
  html: document.documentElement,
  themeToggle: document.getElementById("theme-toggle"),
  themeIconMoon: document.getElementById("theme-icon-moon"),
  themeIconSun: document.getElementById("theme-icon-sun"),
  dailyStatsText: document.getElementById("daily-stats-text"),
  modeTabs: Array.from(document.querySelectorAll("[data-mode]")),
  timerRingProgress: document.getElementById("timer-ring-progress"),
  timerPhaseLabel: document.getElementById("timer-phase-label"),
  timerDisplay: document.getElementById("timer-display"),
  cycleDots: document.getElementById("cycle-dots"),
  activeTaskTitle: document.getElementById("active-task-title"),
  timerStartBtn: document.getElementById("timer-start-btn"),
  timerResetBtn: document.getElementById("timer-reset-btn"),
  timerSkipBtn: document.getElementById("timer-skip-btn"),
  timerCompleteBtn: document.getElementById("timer-complete-btn"),
  ambientButtons: Array.from(document.querySelectorAll("[data-ambient]")),
  ambientVolumeInput: document.getElementById("ambient-volume-input"),
  ambientVolumeValue: document.getElementById("ambient-volume-value"),
  settingsPanel: document.getElementById("settings-panel"),
  settingsForm: document.getElementById("settings-form"),
  settingFocus: document.getElementById("setting-focus-minutes"),
  settingShort: document.getElementById("setting-short-minutes"),
  settingLong: document.getElementById("setting-long-minutes"),
  settingCycle: document.getElementById("setting-cycle-count"),
  settingDailyGoal: document.getElementById("setting-daily-goal"),
  settingAutoStart: document.getElementById("setting-auto-start"),
  settingSound: document.getElementById("setting-sound"),
  taskSummaryText: document.getElementById("task-summary-text"),
  clearCompletedBtn: document.getElementById("clear-completed-btn"),
  taskForm: document.getElementById("task-form"),
  taskTitleInput: document.getElementById("task-title-input"),
  taskPriorityInput: document.getElementById("task-priority-input"),
  taskEstimateInput: document.getElementById("task-estimate-input"),
  taskTagInput: document.getElementById("task-tag-input"),
  taskFormError: document.getElementById("task-form-error"),
  taskSearchInput: document.getElementById("task-search-input"),
  filterButtons: Array.from(document.querySelectorAll("[data-filter]")),
  tagFilterRow: document.getElementById("tag-filter-row"),
  taskSortSelect: document.getElementById("task-sort-select"),
  taskList: document.getElementById("task-list"),
  emptyState: document.getElementById("empty-state"),
  emptyStateTitle: document.getElementById("empty-state-title"),
  emptyStateBody: document.getElementById("empty-state-body"),
  goalSummaryText: document.getElementById("goal-summary-text"),
  streakBadge: document.getElementById("streak-badge"),
  goalPercentText: document.getElementById("goal-percent-text"),
  goalProgressbar: document.getElementById("goal-progressbar"),
  goalFill: document.getElementById("goal-fill"),
  weekChart: document.getElementById("week-chart"),
  sessionLogList: document.getElementById("session-log-list"),
  sessionLogEmpty: document.getElementById("session-log-empty"),
  clearLogBtn: document.getElementById("clear-log-btn"),
  exportBtn: document.getElementById("export-btn"),
  importBtn: document.getElementById("import-btn"),
  importFileInput: document.getElementById("import-file-input"),
  scratchpadForm: document.getElementById("scratchpad-form"),
  scratchpadInput: document.getElementById("scratchpad-input"),
  scratchpadCount: document.getElementById("scratchpad-count"),
  scratchpadList: document.getElementById("scratchpad-list"),
  scratchpadEmpty: document.getElementById("scratchpad-empty"),
  toast: document.getElementById("toast"),
  toastMessage: document.getElementById("toast-message"),
  toastUndoBtn: document.getElementById("toast-undo-btn"),
  srAnnouncer: document.getElementById("sr-announcer"),
};

el.timerRingProgress.style.strokeDasharray = String(RING_CIRCUMFERENCE);

function announce(message) {
  el.srAnnouncer.textContent = "";
  window.setTimeout(() => {
    el.srAnnouncer.textContent = message;
  }, 20);
}

function showToast(message, { undoable = false } = {}) {
  window.clearTimeout(toastTimer);
  el.toastMessage.textContent = message;
  el.toastUndoBtn.classList.toggle("hidden", !undoable);
  el.toast.classList.remove("hidden");
  toastTimer = window.setTimeout(() => {
    el.toast.classList.add("hidden");
    if (undoable) {
      lastDeleted = null;
    }
  }, 5000);
}

function formatClockTime(timestamp) {
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function persistAndRender() {
  saveState(state);
  render();
}

function syncTickLoop() {
  if (state.timer.isRunning && tickIntervalId === null) {
    tickIntervalId = window.setInterval(handleTick, 250);
  } else if (!state.timer.isRunning && tickIntervalId !== null) {
    window.clearInterval(tickIntervalId);
    tickIntervalId = null;
  }
}

function finishFocusPhase(reason = "completed") {
  const finishedMode = state.timer.mode;
  state = completeCurrentPhase(state, { countFocus: true });
  if (state.settings.soundEnabled) {
    playChime(finishedMode === MODES.focus ? "focus" : "break");
  }
  const nextCopy = PHASE_COPY[state.timer.mode];
  const message =
    finishedMode === MODES.focus
      ? reason === "manual"
        ? `Session logged! Next up: ${nextCopy.name.toLowerCase()}.`
        : `Focus session complete. Time for ${nextCopy.name.toLowerCase()}.`
      : "Break complete. Ready to focus again.";
  announce(message);
  showToast(message);
  if (reason !== "manual" && state.settings.autoStartNext) {
    state = startTimer(state, Date.now());
  }
  persistAndRender();
  syncTickLoop();
}

function handleTick() {
  const remainingMs = computeRemainingMs(state.timer, Date.now());
  if (remainingMs <= 0) {
    finishFocusPhase("completed");
    return;
  }
  renderTimerVisuals(remainingMs);
}

function renderTimerVisuals(remainingMs = computeRemainingMs(state.timer, Date.now())) {
  const formatted = formatTime(remainingMs);
  const totalSeconds = Math.ceil(Math.max(0, remainingMs) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const phaseCopy = PHASE_COPY[state.timer.mode];

  el.timerDisplay.textContent = formatted;
  el.timerDisplay.setAttribute(
    "aria-label",
    `${minutes} ${minutes === 1 ? "minute" : "minutes"} ${seconds} ${seconds === 1 ? "second" : "seconds"} remaining`,
  );
  el.timerPhaseLabel.textContent = phaseCopy.label;
  el.timerStartBtn.textContent = state.timer.isRunning ? "Pause" : phaseCopy.startLabel;
  el.timerCompleteBtn.classList.toggle("hidden", state.timer.mode !== MODES.focus);

  const totalMs = Math.max(1, state.timer.totalMs);
  const progress = Math.min(1, Math.max(0, 1 - remainingMs / totalMs));
  const dashOffset = RING_CIRCUMFERENCE * progress;
  el.timerRingProgress.style.strokeDashoffset = String(dashOffset);

  document.title = state.timer.isRunning
    ? `${formatted} · ${phaseCopy.name} — Tempo`
    : "Tempo — Focus Timer & Tasks";
}

function renderCycleDots() {
  const total = state.settings.sessionsPerCycle;
  const completed = state.timer.completedInCycle;
  el.cycleDots.textContent = "";
  el.cycleDots.setAttribute(
    "aria-label",
    `${completed} of ${total} focus sessions completed in current cycle`,
  );
  for (let i = 0; i < total; i++) {
    const dot = document.createElement("span");
    dot.className = i < completed ? "cycle-dot cycle-dot--filled" : "cycle-dot";
    el.cycleDots.appendChild(dot);
  }
}

function renderAmbientControls() {
  const activeKind = state.settings.ambientSound;
  el.ambientButtons.forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.ambient === activeKind));
  });
  el.ambientVolumeInput.value = String(state.settings.ambientVolume);
  el.ambientVolumeValue.textContent =
    activeKind === AMBIENT_SOUNDS.off ? "Off" : `${state.settings.ambientVolume}%`;
  el.ambientVolumeInput.disabled = activeKind === AMBIENT_SOUNDS.off;
}

function renderTagFilters() {
  const tags = getUniqueTags(state.tasks);
  if (tags.length === 0) {
    el.tagFilterRow.classList.add("hidden");
    el.tagFilterRow.textContent = "";
    return;
  }

  el.tagFilterRow.classList.remove("hidden");
  el.tagFilterRow.textContent = "";

  const allChip = document.createElement("button");
  allChip.className = "tag-chip";
  allChip.type = "button";
  allChip.setAttribute("aria-pressed", String(state.tagFilter === "all"));
  allChip.textContent = "All tags";
  allChip.addEventListener("click", () => {
    state = { ...state, tagFilter: "all" };
    persistAndRender();
  });
  el.tagFilterRow.appendChild(allChip);

  tags.forEach((tag) => {
    const chip = document.createElement("button");
    chip.className = "tag-chip";
    chip.type = "button";
    const pressed = state.tagFilter.toLowerCase() === tag.toLowerCase();
    chip.setAttribute("aria-pressed", String(pressed));
    chip.textContent = `#${tag}`;
    chip.addEventListener("click", () => {
      state = { ...state, tagFilter: pressed ? "all" : tag };
      persistAndRender();
    });
    el.tagFilterRow.appendChild(chip);
  });
}

function renderTasks() {
  renderTagFilters();

  const visibleTasks = filterAndSortTasks(state.tasks, {
    filter: state.filter,
    tagFilter: state.tagFilter,
    query: searchQuery,
    sort: state.sort,
  });

  const activeCount = state.tasks.filter((task) => !task.done).length;
  const doneCount = state.tasks.length - activeCount;
  el.taskSummaryText.textContent = `${activeCount} active · ${doneCount} completed`;
  el.clearCompletedBtn.classList.toggle("hidden", doneCount === 0);

  el.filterButtons.forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.filter === state.filter));
  });
  el.taskSortSelect.value = state.sort;

  el.taskList.textContent = "";

  if (visibleTasks.length === 0) {
    el.emptyState.classList.remove("hidden");
    if (state.tasks.length === 0) {
      el.emptyStateTitle.textContent = "Your queue is clear";
      el.emptyStateBody.textContent = "Add a task above to pair it with your next focus session.";
    } else {
      el.emptyStateTitle.textContent = "No tasks match your view";
      el.emptyStateBody.textContent = "Try clearing the search query, tag, or status filter.";
    }
    return;
  }

  el.emptyState.classList.add("hidden");

  visibleTasks.forEach((task) => {
    const item = document.createElement("li");
    const isActive = task.id === state.activeTaskId && !task.done;
    const rawIndex = state.tasks.findIndex((t) => t.id === task.id);

    item.className = [
      "task-card",
      isActive ? "task-card--active" : "",
      task.done ? "task-card--done" : "",
    ]
      .filter(Boolean)
      .join(" ");

    if (editingTaskId === task.id) {
      const form = document.createElement("form");
      form.className = "task-edit-form";

      const fieldsRow = document.createElement("div");
      fieldsRow.className = "task-edit-fields";

      const input = document.createElement("input");
      input.id = `edit-input-${task.id}`;
      input.className = "input";
      input.type = "text";
      input.maxLength = 140;
      input.value = task.title;
      input.required = true;
      input.setAttribute("aria-label", `Edit title for ${task.title}`);

      const tagInput = document.createElement("input");
      tagInput.id = `edit-tag-${task.id}`;
      tagInput.className = "input";
      tagInput.type = "text";
      tagInput.maxLength = 24;
      tagInput.value = task.tag || "";
      tagInput.setAttribute("list", "tag-suggestions");
      tagInput.placeholder = "Tag (optional)";
      tagInput.setAttribute("aria-label", `Edit tag for ${task.title}`);

      fieldsRow.append(input, tagInput);

      const btnRow = document.createElement("div");
      btnRow.className = "task-edit-buttons";

      const saveBtn = document.createElement("button");
      saveBtn.className = "button button--primary";
      saveBtn.type = "submit";
      saveBtn.textContent = "Save";

      const cancelBtn = document.createElement("button");
      cancelBtn.className = "button button--secondary";
      cancelBtn.type = "button";
      cancelBtn.textContent = "Cancel";
      cancelBtn.addEventListener("click", () => {
        editingTaskId = null;
        render();
      });

      btnRow.append(saveBtn, cancelBtn);

      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const trimmed = input.value.trim();
        if (!trimmed) {
          input.focus();
          return;
        }
        state = updateTaskDetails(state, task.id, { title: trimmed, tag: tagInput.value });
        editingTaskId = null;
        announce(`Updated task to ${trimmed}.`);
        persistAndRender();
      });

      form.append(fieldsRow, btnRow);
      item.appendChild(form);
      el.taskList.appendChild(item);
      window.requestAnimationFrame(() => input.focus());
      return;
    }

    const mainRow = document.createElement("div");
    mainRow.className = "task-card__main";

    const checkLabel = document.createElement("label");
    checkLabel.className = "task-check-label";
    const checkboxId = `task-check-${task.id}`;
    checkLabel.setAttribute("for", checkboxId);

    const checkbox = document.createElement("input");
    checkbox.id = checkboxId;
    checkbox.className = "task-checkbox";
    checkbox.type = "checkbox";
    checkbox.checked = task.done;
    checkbox.setAttribute("aria-label", `Mark "${task.title}" as ${task.done ? "active" : "done"}`);
    checkbox.addEventListener("change", () => {
      state = toggleTaskDone(state, task.id);
      announce(`${task.title} marked ${!task.done ? "complete" : "active"}.`);
      persistAndRender();
    });
    checkLabel.appendChild(checkbox);

    const body = document.createElement("div");
    body.className = "task-card__body";

    const title = document.createElement("p");
    title.className = "task-card__title";
    title.textContent = task.title;

    const meta = document.createElement("div");
    meta.className = "task-card__meta";

    const badge = document.createElement("span");
    badge.className = `priority-badge priority-badge--${task.priority}`;
    badge.textContent =
      task.priority === "high" ? "High" : task.priority === "low" ? "Low" : "Normal";
    meta.appendChild(badge);

    if (task.tag) {
      const tagBadge = document.createElement("span");
      tagBadge.className = "task-tag-badge";
      tagBadge.textContent = `#${task.tag}`;
      meta.appendChild(tagBadge);
    }

    const sessionCount = document.createElement("span");
    sessionCount.className = "session-count";
    sessionCount.textContent = `${task.completedSessions}/${task.estimate} sessions`;
    meta.appendChild(sessionCount);

    body.append(title, meta);
    mainRow.append(checkLabel, body);

    const actions = document.createElement("div");
    actions.className = "task-card__actions";

    if (!task.done) {
      const focusBtn = document.createElement("button");
      focusBtn.className = "task-action-btn task-action-btn--focus";
      focusBtn.type = "button";
      focusBtn.setAttribute("aria-pressed", String(isActive));
      focusBtn.setAttribute("aria-label", `Focus on "${task.title}"`);
      focusBtn.textContent = isActive ? "Focusing" : "Focus";
      focusBtn.addEventListener("click", () => {
        state = { ...state, activeTaskId: task.id };
        announce(`Now focusing on ${task.title}.`);
        persistAndRender();
      });
      actions.appendChild(focusBtn);
    }

    const upBtn = document.createElement("button");
    upBtn.className = "task-action-btn";
    upBtn.type = "button";
    upBtn.textContent = "↑";
    upBtn.disabled = rawIndex <= 0;
    upBtn.setAttribute("aria-label", `Move "${task.title}" up`);
    upBtn.addEventListener("click", () => {
      state = moveTask(state, task.id, -1);
      announce(`Moved ${task.title} up.`);
      persistAndRender();
    });

    const downBtn = document.createElement("button");
    downBtn.className = "task-action-btn";
    downBtn.type = "button";
    downBtn.textContent = "↓";
    downBtn.disabled = rawIndex === state.tasks.length - 1;
    downBtn.setAttribute("aria-label", `Move "${task.title}" down`);
    downBtn.addEventListener("click", () => {
      state = moveTask(state, task.id, 1);
      announce(`Moved ${task.title} down.`);
      persistAndRender();
    });

    const editBtn = document.createElement("button");
    editBtn.className = "task-action-btn";
    editBtn.type = "button";
    editBtn.setAttribute("aria-label", `Edit "${task.title}"`);
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => {
      editingTaskId = task.id;
      render();
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "task-action-btn task-action-btn--danger";
    deleteBtn.type = "button";
    deleteBtn.setAttribute("aria-label", `Delete "${task.title}"`);
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", () => {
      const result = deleteTaskById(state, task.id);
      if (result.removed) {
        state = result.state;
        lastDeleted = { task: result.removed, index: result.index };
        persistAndRender();
        showToast(`Deleted "${result.removed.title}".`, { undoable: true });
        announce(`Deleted ${result.removed.title}. Press undo to restore.`);
      }
    });

    actions.append(upBtn, downBtn, editBtn, deleteBtn);
    item.append(mainRow, actions);
    el.taskList.appendChild(item);
  });
}

function renderInsights() {
  const goal = state.settings.dailyGoal;
  const doneToday = state.stats.completedSessions;
  const pct = Math.min(100, Math.round((doneToday / Math.max(1, goal)) * 100));
  const streak = computeStreak(state.history, new Date());

  el.goalSummaryText.textContent = `${doneToday} of ${goal} daily sessions completed`;
  el.streakBadge.textContent = `${streak} day streak`;
  el.goalPercentText.textContent = `${pct}%`;
  el.goalProgressbar.setAttribute("aria-valuemax", String(goal));
  el.goalProgressbar.setAttribute("aria-valuenow", String(Math.min(doneToday, goal)));
  el.goalFill.style.width = `${pct}%`;

  const series = getLast7DaysSeries(state.history, new Date());
  const maxSessions = Math.max(goal, ...series.map((day) => day.completedSessions), 1);

  el.weekChart.textContent = "";
  series.forEach((day) => {
    const li = document.createElement("li");
    li.className = [
      "week-bar",
      day.isToday ? "week-bar--today" : "",
      day.completedSessions > 0 ? "week-bar--has-data" : "",
    ]
      .filter(Boolean)
      .join(" ");
    li.setAttribute(
      "aria-label",
      `${day.label}: ${day.completedSessions} sessions, ${day.focusedMinutes} minutes`,
    );

    const count = document.createElement("span");
    count.className = "week-bar__count";
    count.textContent = String(day.completedSessions);

    const track = document.createElement("div");
    track.className = "week-bar__track";

    const fill = document.createElement("div");
    fill.className = "week-bar__fill";
    const heightPct =
      day.completedSessions === 0
        ? 0
        : Math.max(10, Math.round((day.completedSessions / maxSessions) * 100));
    fill.style.height = `${heightPct}%`;
    track.appendChild(fill);

    const label = document.createElement("span");
    label.className = "week-bar__label";
    label.textContent = day.label;

    li.append(count, track, label);
    el.weekChart.appendChild(li);
  });

  const logs = state.sessionLog || [];
  el.clearLogBtn.classList.toggle("hidden", logs.length === 0);
  el.sessionLogEmpty.classList.toggle("hidden", logs.length > 0);
  el.sessionLogList.textContent = "";

  logs.slice(0, 8).forEach((entry) => {
    const li = document.createElement("li");
    li.className = "session-log-item";

    const title = document.createElement("span");
    title.className = "session-log-item__title";
    title.textContent = entry.taskTitle;

    const meta = document.createElement("span");
    meta.className = "session-log-item__meta";
    meta.textContent = `${entry.minutes}m · ${formatClockTime(entry.completedAt)}`;

    li.append(title, meta);
    el.sessionLogList.appendChild(li);
  });
}

function renderScratchpad() {
  const items = state.scratchpad || [];
  el.scratchpadCount.textContent = `${items.length} ${items.length === 1 ? "note" : "notes"}`;
  el.scratchpadEmpty.classList.toggle("hidden", items.length > 0);
  el.scratchpadList.textContent = "";

  items.forEach((item) => {
    const li = document.createElement("li");
    li.className = "scratchpad-item";

    const text = document.createElement("p");
    text.className = "scratchpad-item__text";
    text.textContent = item.text;

    const footer = document.createElement("div");
    footer.className = "scratchpad-item__footer";

    const time = document.createElement("span");
    time.className = "scratchpad-item__time";
    time.textContent = formatClockTime(item.createdAt);

    const actions = document.createElement("div");
    actions.className = "scratchpad-item__actions";

    const promoteBtn = document.createElement("button");
    promoteBtn.className = "task-action-btn";
    promoteBtn.type = "button";
    promoteBtn.textContent = "To task";
    promoteBtn.setAttribute("aria-label", `Convert "${item.text}" to a task`);
    promoteBtn.addEventListener("click", () => {
      state = promoteScratchpadToTask(state, item.id, Date.now());
      showToast("Note moved to task queue.");
      announce(`Moved note to task queue: ${item.text}.`);
      persistAndRender();
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "task-action-btn task-action-btn--danger";
    deleteBtn.type = "button";
    deleteBtn.textContent = "Remove";
    deleteBtn.setAttribute("aria-label", `Remove note "${item.text}"`);
    deleteBtn.addEventListener("click", () => {
      state = deleteScratchpadItem(state, item.id);
      announce("Removed scratchpad note.");
      persistAndRender();
    });

    actions.append(promoteBtn, deleteBtn);
    footer.append(time, actions);
    li.append(text, footer);
    el.scratchpadList.appendChild(li);
  });
}

function renderSettings() {
  el.settingFocus.value = String(state.settings.focusMinutes);
  el.settingShort.value = String(state.settings.shortBreakMinutes);
  el.settingLong.value = String(state.settings.longBreakMinutes);
  el.settingCycle.value = String(state.settings.sessionsPerCycle);
  el.settingDailyGoal.value = String(state.settings.dailyGoal);
  el.settingAutoStart.checked = state.settings.autoStartNext;
  el.settingSound.checked = state.settings.soundEnabled;
}

function render() {
  const isDark = state.theme === "dark";
  el.html.dataset.theme = state.theme;
  el.html.dataset.phase = state.timer.mode;

  el.themeToggle.setAttribute("aria-pressed", String(isDark));
  el.themeToggle.setAttribute("aria-label", isDark ? "Switch to light theme" : "Switch to dark theme");
  el.themeIconMoon.classList.toggle("hidden", isDark);
  el.themeIconSun.classList.toggle("hidden", !isDark);

  const sessionsLabel = state.stats.completedSessions === 1 ? "session" : "sessions";
  el.dailyStatsText.textContent = `${state.stats.completedSessions} ${sessionsLabel} · ${state.stats.focusedMinutes} min today`;

  el.modeTabs.forEach((tab) => {
    const selected = tab.dataset.mode === state.timer.mode;
    tab.setAttribute("aria-selected", String(selected));
    tab.setAttribute("tabindex", selected ? "0" : "-1");
  });

  const activeTask = state.tasks.find((task) => task.id === state.activeTaskId && !task.done);
  el.activeTaskTitle.textContent = activeTask ? activeTask.title : "Pick an active task to pair";

  renderTimerVisuals();
  renderCycleDots();
  renderAmbientControls();
  renderSettings();
  renderTasks();
  renderInsights();
  renderScratchpad();
  syncTickLoop();
}

function toggleStartPause() {
  if (state.timer.isRunning) {
    state = pauseTimer(state, Date.now());
    announce("Timer paused.");
  } else {
    state = startTimer(state, Date.now());
    announce(`${PHASE_COPY[state.timer.mode].name} timer started.`);
  }
  persistAndRender();
}

function handleReset() {
  state = resetTimer(state);
  announce("Timer reset.");
  persistAndRender();
}

function handleSkip() {
  state = completeCurrentPhase(state, { countFocus: false });
  announce(`Skipped to ${PHASE_COPY[state.timer.mode].name.toLowerCase()}.`);
  persistAndRender();
}

function selectMode(mode) {
  if (state.timer.mode === mode) return;
  state = switchTimerMode(state, mode);
  announce(`Switched to ${PHASE_COPY[mode].name}.`);
  persistAndRender();
}

function selectAmbient(kind) {
  if (kind !== AMBIENT_SOUNDS.off) {
    lastNonOffAmbient = kind;
    ambientActiveInSession = true;
    setAmbientSound(kind, state.settings.ambientVolume);
  } else {
    ambientActiveInSession = false;
    stopAmbientSound();
  }
  state = {
    ...state,
    settings: { ...state.settings, ambientSound: kind },
  };
  announce(`Ambient sound set to ${AMBIENT_LABELS[kind] ?? "Off"}.`);
  persistAndRender();
}

function toggleAmbientMute() {
  if (state.settings.ambientSound === AMBIENT_SOUNDS.off) {
    selectAmbient(lastNonOffAmbient);
  } else {
    selectAmbient(AMBIENT_SOUNDS.off);
  }
}

el.themeToggle.addEventListener("click", () => {
  state = { ...state, theme: state.theme === "dark" ? "light" : "dark" };
  persistAndRender();
});

el.timerStartBtn.addEventListener("click", toggleStartPause);
el.timerResetBtn.addEventListener("click", handleReset);
el.timerSkipBtn.addEventListener("click", handleSkip);
el.timerCompleteBtn.addEventListener("click", () => {
  if (state.timer.mode !== MODES.focus) return;
  finishFocusPhase("manual");
});

el.ambientButtons.forEach((button) => {
  button.addEventListener("click", () => {
    selectAmbient(button.dataset.ambient);
  });
});

el.ambientVolumeInput.addEventListener("input", () => {
  const nextVolume = Number(el.ambientVolumeInput.value);
  state = {
    ...state,
    settings: { ...state.settings, ambientVolume: nextVolume },
  };
  el.ambientVolumeValue.textContent =
    state.settings.ambientSound === AMBIENT_SOUNDS.off ? "Off" : `${nextVolume}%`;
  if (ambientActiveInSession && state.settings.ambientSound !== AMBIENT_SOUNDS.off) {
    setAmbientVolume(nextVolume);
  }
  saveState(state);
});

el.modeTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => {
    selectMode(tab.dataset.mode);
  });
  tab.addEventListener("keydown", (event) => {
    let nextIndex = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % el.modeTabs.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + el.modeTabs.length) % el.modeTabs.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = el.modeTabs.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      const target = el.modeTabs[nextIndex];
      target.focus();
      selectMode(target.dataset.mode);
    }
  });
});

el.settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  state = applySettings(state, {
    ...state.settings,
    focusMinutes: el.settingFocus.value,
    shortBreakMinutes: el.settingShort.value,
    longBreakMinutes: el.settingLong.value,
    sessionsPerCycle: el.settingCycle.value,
    dailyGoal: el.settingDailyGoal.value,
    autoStartNext: el.settingAutoStart.checked,
    soundEnabled: el.settingSound.checked,
  });
  persistAndRender();
  showToast("Timer preferences updated.");
  announce("Timer preferences updated.");
});

el.taskForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const title = el.taskTitleInput.value.trim();
  if (!title) {
    el.taskFormError.textContent = "Please enter a task name before adding.";
    el.taskFormError.classList.remove("hidden");
    el.taskTitleInput.focus();
    return;
  }
  el.taskFormError.classList.add("hidden");
  state = addTask(state, {
    title,
    priority: el.taskPriorityInput.value,
    tag: el.taskTagInput.value,
    estimate: el.taskEstimateInput.value,
  });
  el.taskTitleInput.value = "";
  el.taskEstimateInput.value = "1";
  el.taskTagInput.value = "";
  announce(`Added task ${title}.`);
  persistAndRender();
  el.taskTitleInput.focus();
});

el.taskTitleInput.addEventListener("input", () => {
  if (!el.taskFormError.classList.contains("hidden") && el.taskTitleInput.value.trim()) {
    el.taskFormError.classList.add("hidden");
  }
});

el.taskSearchInput.addEventListener("input", () => {
  searchQuery = el.taskSearchInput.value;
  renderTasks();
});

el.filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    state = { ...state, filter: button.dataset.filter };
    persistAndRender();
  });
});

el.taskSortSelect.addEventListener("change", () => {
  state = { ...state, sort: el.taskSortSelect.value };
  persistAndRender();
});

el.clearCompletedBtn.addEventListener("click", () => {
  state = clearCompletedTasks(state);
  announce("Cleared completed tasks.");
  persistAndRender();
});

el.clearLogBtn.addEventListener("click", () => {
  state = clearSessionLog(state);
  announce("Cleared session log.");
  persistAndRender();
});

el.scratchpadForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = el.scratchpadInput.value.trim();
  if (!text) {
    el.scratchpadInput.focus();
    return;
  }
  state = addScratchpadItem(state, text, Date.now());
  el.scratchpadInput.value = "";
  announce("Saved note to scratchpad.");
  persistAndRender();
});

el.exportBtn.addEventListener("click", () => {
  try {
    const payload = JSON.stringify(state, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `tempo-backup-${getTodayKey()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Backup exported as JSON.");
  } catch {
    showToast("Could not export backup.");
  }
});

el.importBtn.addEventListener("click", () => {
  el.importFileInput.value = "";
  el.importFileInput.click();
});

el.importFileInput.addEventListener("change", async () => {
  const file = el.importFileInput.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    state = normalizeState(parsed);
    editingTaskId = null;
    stopAmbientSound();
    ambientActiveInSession = false;
    persistAndRender();
    showToast("Backup imported successfully.");
    announce("Backup imported successfully.");
  } catch {
    showToast("Invalid JSON backup file.");
    announce("Import failed. File is not valid JSON.");
  }
});

el.toastUndoBtn.addEventListener("click", () => {
  if (!lastDeleted) return;
  state = restoreTask(state, lastDeleted.task, lastDeleted.index);
  announce(`Restored ${lastDeleted.task.title}.`);
  lastDeleted = null;
  el.toast.classList.add("hidden");
  persistAndRender();
});

window.addEventListener("beforeunload", () => {
  stopAmbientSound();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (editingTaskId) {
      editingTaskId = null;
      render();
      return;
    }
    if (document.activeElement === el.taskSearchInput && el.taskSearchInput.value) {
      el.taskSearchInput.value = "";
      searchQuery = "";
      renderTasks();
      return;
    }
    if (el.settingsPanel.open) {
      el.settingsPanel.open = false;
    }
    return;
  }

  const tag = document.activeElement?.tagName;
  const isEditable =
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    document.activeElement?.isContentEditable;
  if (isEditable || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }

  if (event.key === "/") {
    event.preventDefault();
    el.taskSearchInput.focus();
    return;
  }

  if (event.key === " " && tag !== "BUTTON" && tag !== "A" && tag !== "SUMMARY") {
    event.preventDefault();
    toggleStartPause();
    return;
  }

  if (event.key.toLowerCase() === "r") {
    event.preventDefault();
    handleReset();
    return;
  }

  if (event.key.toLowerCase() === "m") {
    event.preventDefault();
    toggleAmbientMute();
  }
});

render();
