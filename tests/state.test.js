import test from "node:test";
import assert from "node:assert/strict";
import {
  AMBIENT_SOUNDS,
  MODES,
  PRIORITIES,
  addScratchpadItem,
  addTask,
  applySettings,
  clearCompletedTasks,
  clearSessionLog,
  completeCurrentPhase,
  computeRemainingMs,
  computeStreak,
  createDefaultState,
  deleteScratchpadItem,
  deleteTaskById,
  filterAndSortTasks,
  formatTime,
  getLast7DaysSeries,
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
  updateTaskTitle,
} from "../src/state.js";

test("formatTime formats MM:SS and rounds up partial seconds", () => {
  assert.equal(formatTime(25 * 60 * 1000), "25:00");
  assert.equal(formatTime(59_100), "01:00");
  assert.equal(formatTime(59_000), "00:59");
  assert.equal(formatTime(10), "00:01");
  assert.equal(formatTime(0), "00:00");
  assert.equal(formatTime(-500), "00:00");
});

test("start, computeRemainingMs, pause, and reset use wall-clock time", () => {
  const initial = createDefaultState(1000, new Date("2026-12-31T10:00:00Z"));
  const started = startTimer(initial, 10_000);
  assert.equal(started.timer.isRunning, true);
  assert.equal(started.timer.endTimeMs, 10_000 + 25 * 60 * 1000);
  assert.equal(computeRemainingMs(started.timer, 15_000), 25 * 60 * 1000 - 5_000);

  const paused = pauseTimer(started, 20_000);
  assert.equal(paused.timer.isRunning, false);
  assert.equal(paused.timer.endTimeMs, null);
  assert.equal(paused.timer.remainingMs, 25 * 60 * 1000 - 10_000);

  const reset = resetTimer(paused);
  assert.equal(reset.timer.remainingMs, 25 * 60 * 1000);
});

test("completeCurrentPhase updates cycle, history, sessionLog, and streak", () => {
  const date = new Date(2026, 11, 31, 10, 0, 0);
  let state = createDefaultState(1000, date);
  const targetTaskId = state.activeTaskId;

  for (let i = 1; i <= 3; i++) {
    state = completeCurrentPhase(state, { date, now: 1000 + i });
    assert.equal(state.timer.mode, MODES.shortBreak);
    assert.equal(state.timer.completedInCycle, i);
    assert.equal(state.stats.completedSessions, i);
    assert.equal(state.stats.focusedMinutes, i * 25);

    state = completeCurrentPhase(state, { date, now: 2000 + i });
    assert.equal(state.timer.mode, MODES.focus);
  }

  state = completeCurrentPhase(state, { date, now: 3000 });
  assert.equal(state.timer.mode, MODES.longBreak);
  assert.equal(state.timer.completedInCycle, 0);
  assert.equal(state.stats.completedSessions, 4);
  assert.equal(state.stats.focusedMinutes, 100);
  assert.equal(state.history["2026-12-31"].completedSessions, 4);
  assert.equal(state.sessionLog.length, 4);
  assert.equal(computeStreak(state.history, date), 1);
  assert.equal(
    state.tasks.find((task) => task.id === targetTaskId).completedSessions,
    4,
  );

  const cleared = clearSessionLog(state);
  assert.equal(cleared.sessionLog.length, 0);
});

test("computeStreak and getLast7DaysSeries summarize multi-day history", () => {
  const today = new Date(2026, 11, 31, 12, 0, 0);
  const history = {
    "2026-12-30": { completedSessions: 2, focusedMinutes: 50 },
    "2026-12-29": { completedSessions: 3, focusedMinutes: 75 },
    "2026-12-27": { completedSessions: 1, focusedMinutes: 25 },
  };
  assert.equal(computeStreak(history, today), 2);
  const series = getLast7DaysSeries(history, today);
  assert.equal(series.length, 7);
  assert.equal(series[6].dateKey, "2026-12-31");
  assert.equal(series[6].label, "Today");
  assert.equal(series[5].completedSessions, 2);
});

test("skipping focus phase with countFocus false does not inflate stats", () => {
  const date = new Date(2026, 11, 31, 10, 0, 0);
  const initial = createDefaultState(1000, date);
  const skipped = completeCurrentPhase(initial, { date, countFocus: false });
  assert.equal(skipped.timer.mode, MODES.shortBreak);
  assert.equal(skipped.stats.completedSessions, 0);
  assert.equal(skipped.stats.focusedMinutes, 0);
  assert.equal(skipped.sessionLog.length, 0);
});

test("task CRUD, tags, details, reordering, and restore", () => {
  let state = createDefaultState(1000);
  state = addTask(state, {
    id: "custom-1",
    title: "  Write docs  ",
    priority: PRIORITIES.high,
    tag: "  Docs ",
    estimate: 3,
    now: 5000,
  });
  assert.equal(state.tasks[0].title, "Write docs");
  assert.equal(state.tasks[0].tag, "Docs");
  assert.deepEqual(getUniqueTags(state.tasks), ["Admin", "Docs", "Work"]);

  state = updateTaskTitle(state, "custom-1", "Write release notes");
  assert.equal(state.tasks[0].title, "Write release notes");

  state = updateTaskDetails(state, "custom-1", { title: "Ship release notes", tag: "Launch" });
  assert.equal(state.tasks[0].title, "Ship release notes");
  assert.equal(state.tasks[0].tag, "Launch");

  state = moveTask(state, "custom-1", 1);
  assert.equal(state.sort, "manual");
  assert.equal(state.tasks[1].id, "custom-1");

  state = toggleTaskDone(state, state.activeTaskId);
  const cleared = clearCompletedTasks(state);
  assert.equal(cleared.tasks.length, state.tasks.length - 1);

  const { state: deletedState, removed, index } = deleteTaskById(state, "custom-1");
  assert.equal(removed.id, "custom-1");
  assert.equal(deletedState.tasks.some((t) => t.id === "custom-1"), false);

  const restored = restoreTask(deletedState, removed, index);
  assert.equal(restored.tasks[index].id, "custom-1");
});

test("scratchpad add, promote to task, and delete", () => {
  let state = createDefaultState(1000);
  state = addScratchpadItem(state, "Remember to renew domain", 5000);
  assert.equal(state.scratchpad.length, 1);
  const noteId = state.scratchpad[0].id;

  state = promoteScratchpadToTask(state, noteId, 6000);
  assert.equal(state.scratchpad.length, 0);
  assert.equal(state.tasks[0].title, "Remember to renew domain");
  assert.equal(state.tasks[0].tag, "Inbox");

  state = addScratchpadItem(state, "Temporary note", 7000);
  state = deleteScratchpadItem(state, state.scratchpad[0].id);
  assert.equal(state.scratchpad.length, 0);
});

test("filterAndSortTasks respects status, tagFilter, search query, and manual order", () => {
  const tasks = [
    { id: "1", title: "Low task", tag: "Admin", priority: "low", done: false, createdAt: 300 },
    { id: "2", title: "High alpha", tag: "Work", priority: "high", done: false, createdAt: 100 },
    { id: "3", title: "Done high", tag: "Work", priority: "high", done: true, createdAt: 400 },
    { id: "4", title: "Normal beta", tag: "Study", priority: "normal", done: false, createdAt: 200 },
  ];

  const allPriority = filterAndSortTasks(tasks, { filter: "all", sort: "priority" });
  assert.deepEqual(allPriority.map((t) => t.id), ["2", "4", "1", "3"]);

  const manual = filterAndSortTasks(tasks, { filter: "all", sort: "manual" });
  assert.deepEqual(manual.map((t) => t.id), ["1", "2", "4", "3"]);

  const byTag = filterAndSortTasks(tasks, { filter: "active", tagFilter: "work" });
  assert.deepEqual(byTag.map((t) => t.id), ["2"]);
});

test("normalizeState migrates v1 data and clamps invalid durations", () => {
  const normalized = normalizeState(
    {
      theme: "dark",
      settings: {
        focusMinutes: 500,
        shortBreakMinutes: 0,
        longBreakMinutes: "bad",
        dailyGoal: 99,
        ambientSound: "invalid",
        ambientVolume: 150,
      },
      timer: { mode: MODES.focus, remainingMs: 99999999, isRunning: true, completedInCycle: 9 },
      stats: { dateKey: "1999-01-01", completedSessions: 42, focusedMinutes: 900 },
    },
    1000,
    new Date(2026, 11, 31, 10, 0, 0),
  );

  assert.equal(normalized.version, 2);
  assert.equal(normalized.theme, "dark");
  assert.equal(normalized.settings.focusMinutes, 90);
  assert.equal(normalized.settings.shortBreakMinutes, 1);
  assert.equal(normalized.settings.longBreakMinutes, 15);
  assert.equal(normalized.settings.dailyGoal, 24);
  assert.equal(normalized.settings.ambientSound, AMBIENT_SOUNDS.off);
  assert.equal(normalized.settings.ambientVolume, 100);
  assert.equal(normalized.timer.isRunning, false);
  assert.equal(normalized.stats.completedSessions, 0);
});

test("applySettings and switchTimerMode update timer duration safely", () => {
  let state = createDefaultState(1000);
  state = applySettings(state, { ...state.settings, focusMinutes: 30, shortBreakMinutes: 7 });
  assert.equal(state.timer.remainingMs, 30 * 60 * 1000);
  state = switchTimerMode(state, MODES.shortBreak);
  assert.equal(state.timer.mode, MODES.shortBreak);
  assert.equal(state.timer.remainingMs, 7 * 60 * 1000);
});
