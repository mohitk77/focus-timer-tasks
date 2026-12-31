export const MODES = Object.freeze({
  focus: "focus",
  shortBreak: "shortBreak",
  longBreak: "longBreak",
});

export const PRIORITIES = Object.freeze({
  high: "high",
  normal: "normal",
  low: "low",
});

export const AMBIENT_SOUNDS = Object.freeze({
  off: "off",
  rain: "rain",
  brown: "brown",
  cafe: "cafe",
});

const PRIORITY_RANK = {
  high: 0,
  normal: 1,
  low: 2,
};

const MAX_SESSION_LOG = 30;
const MAX_SCRATCHPAD_ITEMS = 50;

export const DEFAULT_SETTINGS = Object.freeze({
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  sessionsPerCycle: 4,
  dailyGoal: 8,
  autoStartNext: false,
  soundEnabled: true,
  ambientSound: AMBIENT_SOUNDS.off,
  ambientVolume: 40,
});

export function clampNumber(value, min, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export function cleanTag(tag) {
  return String(tag ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 24);
}

export function normalizeSettings(input = {}) {
  const validAmbient = new Set(Object.values(AMBIENT_SOUNDS));
  return {
    focusMinutes: clampNumber(input.focusMinutes, 1, 90, DEFAULT_SETTINGS.focusMinutes),
    shortBreakMinutes: clampNumber(
      input.shortBreakMinutes,
      1,
      30,
      DEFAULT_SETTINGS.shortBreakMinutes,
    ),
    longBreakMinutes: clampNumber(
      input.longBreakMinutes,
      1,
      60,
      DEFAULT_SETTINGS.longBreakMinutes,
    ),
    sessionsPerCycle: clampNumber(
      input.sessionsPerCycle,
      2,
      8,
      DEFAULT_SETTINGS.sessionsPerCycle,
    ),
    dailyGoal: clampNumber(input.dailyGoal, 1, 24, DEFAULT_SETTINGS.dailyGoal),
    autoStartNext: Boolean(input.autoStartNext),
    soundEnabled:
      input.soundEnabled === undefined ? DEFAULT_SETTINGS.soundEnabled : Boolean(input.soundEnabled),
    ambientSound: validAmbient.has(input.ambientSound)
      ? input.ambientSound
      : DEFAULT_SETTINGS.ambientSound,
    ambientVolume: clampNumber(input.ambientVolume, 0, 100, DEFAULT_SETTINGS.ambientVolume),
  };
}

export function getModeDurationMs(mode, settings = DEFAULT_SETTINGS) {
  const normalized = normalizeSettings(settings);
  if (mode === MODES.shortBreak) {
    return normalized.shortBreakMinutes * 60 * 1000;
  }
  if (mode === MODES.longBreak) {
    return normalized.longBreakMinutes * 60 * 1000;
  }
  return normalized.focusMinutes * 60 * 1000;
}

export function formatTime(remainingMs) {
  const safeMs = Math.max(0, Number(remainingMs) || 0);
  const totalSeconds = Math.ceil(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function computeRemainingMs(timer, now = Date.now()) {
  if (!timer || !timer.isRunning || !Number.isFinite(timer.endTimeMs)) {
    return Math.max(0, Number(timer?.remainingMs) || 0);
  }
  return Math.max(0, timer.endTimeMs - now);
}

export function getTodayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function shiftDate(date, deltaDays) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + deltaDays);
  return copy;
}

export function createSampleTasks(now = Date.now()) {
  return [
    {
      id: "task-sample-1",
      title: "Draft weekly priorities",
      priority: PRIORITIES.high,
      tag: "Work",
      estimate: 2,
      completedSessions: 0,
      done: false,
      createdAt: now - 3000,
    },
    {
      id: "task-sample-2",
      title: "Review open pull requests",
      priority: PRIORITIES.normal,
      tag: "Work",
      estimate: 2,
      completedSessions: 1,
      done: false,
      createdAt: now - 2000,
    },
    {
      id: "task-sample-3",
      title: "Organize inbox and bookmarks",
      priority: PRIORITIES.low,
      tag: "Admin",
      estimate: 1,
      completedSessions: 0,
      done: false,
      createdAt: now - 1000,
    },
  ];
}

export function createDefaultState(now = Date.now(), date = new Date()) {
  const settings = { ...DEFAULT_SETTINGS };
  const sampleTasks = createSampleTasks(now);
  return {
    version: 2,
    theme: "light",
    settings,
    tasks: sampleTasks,
    activeTaskId: sampleTasks[0].id,
    filter: "all",
    tagFilter: "all",
    sort: "priority",
    timer: {
      mode: MODES.focus,
      remainingMs: getModeDurationMs(MODES.focus, settings),
      totalMs: getModeDurationMs(MODES.focus, settings),
      isRunning: false,
      endTimeMs: null,
      completedInCycle: 0,
    },
    stats: {
      dateKey: getTodayKey(date),
      completedSessions: 0,
      focusedMinutes: 0,
    },
    history: {},
    sessionLog: [],
    scratchpad: [],
  };
}

function normalizeHistory(rawHistory) {
  const result = {};
  if (!rawHistory || typeof rawHistory !== "object") {
    return result;
  }
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  Object.entries(rawHistory).forEach(([key, value]) => {
    if (!datePattern.test(key) || !value || typeof value !== "object") {
      return;
    }
    const completedSessions = clampNumber(value.completedSessions, 0, 999, 0);
    const focusedMinutes = clampNumber(value.focusedMinutes, 0, 9999, 0);
    if (completedSessions > 0 || focusedMinutes > 0) {
      result[key] = { completedSessions, focusedMinutes };
    }
  });
  return result;
}

export function normalizeState(raw, now = Date.now(), date = new Date()) {
  const base = createDefaultState(now, date);
  if (!raw || typeof raw !== "object") {
    return base;
  }

  const settings = normalizeSettings(raw.settings);
  const validModes = new Set(Object.values(MODES));
  const validPriorities = new Set(Object.values(PRIORITIES));
  const validFilters = new Set(["all", "active", "done"]);
  const validSorts = new Set(["priority", "newest", "manual"]);

  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks
        .filter((task) => task && typeof task === "object" && typeof task.title === "string")
        .map((task, index) => {
          const title = task.title.trim().slice(0, 140);
          return {
            id:
              typeof task.id === "string" && task.id.trim()
                ? task.id.trim()
                : `task-migrated-${now}-${index}`,
            title: title || "Untitled task",
            priority: validPriorities.has(task.priority) ? task.priority : PRIORITIES.normal,
            tag: cleanTag(task.tag),
            estimate: clampNumber(task.estimate, 1, 8, 1),
            completedSessions: clampNumber(task.completedSessions, 0, 99, 0),
            done: Boolean(task.done),
            createdAt: Number.isFinite(task.createdAt) ? task.createdAt : now - index,
          };
        })
    : base.tasks;

  const mode = validModes.has(raw.timer?.mode) ? raw.timer.mode : MODES.focus;
  const totalMs = getModeDurationMs(mode, settings);
  const rawRemaining = Number(raw.timer?.remainingMs);
  const remainingMs = Number.isFinite(rawRemaining)
    ? Math.min(totalMs, Math.max(0, rawRemaining))
    : totalMs;

  const todayKey = getTodayKey(date);
  const history = normalizeHistory(raw.history);
  const stats =
    raw.stats && raw.stats.dateKey === todayKey
      ? {
          dateKey: todayKey,
          completedSessions: clampNumber(raw.stats.completedSessions, 0, 999, 0),
          focusedMinutes: clampNumber(raw.stats.focusedMinutes, 0, 9999, 0),
        }
      : {
          dateKey: todayKey,
          completedSessions: history[todayKey]?.completedSessions ?? 0,
          focusedMinutes: history[todayKey]?.focusedMinutes ?? 0,
        };

  if (stats.completedSessions > 0 || stats.focusedMinutes > 0) {
    history[todayKey] = {
      completedSessions: Math.max(stats.completedSessions, history[todayKey]?.completedSessions ?? 0),
      focusedMinutes: Math.max(stats.focusedMinutes, history[todayKey]?.focusedMinutes ?? 0),
    };
  }

  const sessionLog = Array.isArray(raw.sessionLog)
    ? raw.sessionLog
        .filter((entry) => entry && typeof entry === "object")
        .slice(0, MAX_SESSION_LOG)
        .map((entry, index) => ({
          id:
            typeof entry.id === "string" && entry.id.trim()
              ? entry.id.trim()
              : `log-${now}-${index}`,
          taskTitle: String(entry.taskTitle ?? "Unassigned focus").trim().slice(0, 140) || "Unassigned focus",
          minutes: clampNumber(entry.minutes, 1, 90, settings.focusMinutes),
          completedAt: Number.isFinite(entry.completedAt) ? entry.completedAt : now - index * 60000,
        }))
    : [];

  const scratchpad = Array.isArray(raw.scratchpad)
    ? raw.scratchpad
        .filter((item) => item && typeof item === "object" && typeof item.text === "string")
        .slice(0, MAX_SCRATCHPAD_ITEMS)
        .map((item, index) => ({
          id:
            typeof item.id === "string" && item.id.trim()
              ? item.id.trim()
              : `note-${now}-${index}`,
          text: item.text.trim().slice(0, 200),
          createdAt: Number.isFinite(item.createdAt) ? item.createdAt : now - index * 1000,
        }))
        .filter((item) => item.text.length > 0)
    : [];

  const activeTaskId = tasks.some((t) => t.id === raw.activeTaskId && !t.done)
    ? raw.activeTaskId
    : tasks.find((t) => !t.done)?.id ?? null;

  const rawTagFilter = typeof raw.tagFilter === "string" ? raw.tagFilter.trim() : "all";
  const tagFilter =
    rawTagFilter === "all" ||
    tasks.some((t) => t.tag && t.tag.toLowerCase() === rawTagFilter.toLowerCase())
      ? rawTagFilter
      : "all";

  return {
    version: 2,
    theme: raw.theme === "dark" ? "dark" : "light",
    settings,
    tasks,
    activeTaskId,
    filter: validFilters.has(raw.filter) ? raw.filter : "all",
    tagFilter,
    sort: validSorts.has(raw.sort) ? raw.sort : "priority",
    timer: {
      mode,
      remainingMs: remainingMs === 0 ? totalMs : remainingMs,
      totalMs,
      isRunning: false,
      endTimeMs: null,
      completedInCycle: clampNumber(
        raw.timer?.completedInCycle,
        0,
        settings.sessionsPerCycle - 1,
        0,
      ),
    },
    stats,
    history,
    sessionLog,
    scratchpad,
  };
}

export function createTask({
  id,
  title,
  priority = PRIORITIES.normal,
  tag = "",
  estimate = 1,
  now = Date.now(),
}) {
  const cleanedTitle = String(title ?? "").trim().slice(0, 140);
  if (!cleanedTitle) {
    throw new Error("Task title is required.");
  }
  const validPriority = Object.values(PRIORITIES).includes(priority)
    ? priority
    : PRIORITIES.normal;
  return {
    id: id || `task-${now}-${Math.random().toString(36).slice(2, 8)}`,
    title: cleanedTitle,
    priority: validPriority,
    tag: cleanTag(tag),
    estimate: clampNumber(estimate, 1, 8, 1),
    completedSessions: 0,
    done: false,
    createdAt: now,
  };
}

export function addTask(state, input) {
  const task = createTask(input);
  const tasks = [task, ...state.tasks];
  return {
    ...state,
    tasks,
    activeTaskId: state.activeTaskId ?? task.id,
  };
}

export function toggleTaskDone(state, taskId) {
  const tasks = state.tasks.map((task) =>
    task.id === taskId ? { ...task, done: !task.done } : task,
  );
  let activeTaskId = state.activeTaskId;
  const activeTask = tasks.find((t) => t.id === activeTaskId);
  if (!activeTask || activeTask.done) {
    activeTaskId = tasks.find((t) => !t.done)?.id ?? null;
  }
  return { ...state, tasks, activeTaskId };
}

export function updateTaskTitle(state, taskId, newTitle) {
  const cleaned = String(newTitle ?? "").trim().slice(0, 140);
  if (!cleaned) {
    return state;
  }
  const tasks = state.tasks.map((task) =>
    task.id === taskId ? { ...task, title: cleaned } : task,
  );
  return { ...state, tasks };
}

export function updateTaskDetails(state, taskId, { title, tag }) {
  const cleaned = String(title ?? "").trim().slice(0, 140);
  if (!cleaned) {
    return state;
  }
  const tasks = state.tasks.map((task) =>
    task.id === taskId
      ? { ...task, title: cleaned, tag: tag === undefined ? task.tag : cleanTag(tag) }
      : task,
  );
  return { ...state, tasks };
}

export function moveTask(state, taskId, direction) {
  const index = state.tasks.findIndex((t) => t.id === taskId);
  if (index === -1) return state;
  const targetIndex = index + (direction < 0 ? -1 : 1);
  if (targetIndex < 0 || targetIndex >= state.tasks.length) {
    return state;
  }
  const tasks = [...state.tasks];
  const [moved] = tasks.splice(index, 1);
  tasks.splice(targetIndex, 0, moved);
  return {
    ...state,
    tasks,
    sort: "manual",
  };
}

export function deleteTaskById(state, taskId) {
  const index = state.tasks.findIndex((task) => task.id === taskId);
  if (index === -1) {
    return { state, removed: null, index: -1 };
  }
  const removed = state.tasks[index];
  const tasks = state.tasks.filter((task) => task.id !== taskId);
  const activeTaskId =
    state.activeTaskId === taskId ? tasks.find((t) => !t.done)?.id ?? null : state.activeTaskId;
  const tagStillExists =
    state.tagFilter === "all" ||
    tasks.some((t) => t.tag && t.tag.toLowerCase() === state.tagFilter.toLowerCase());
  return {
    state: {
      ...state,
      tasks,
      activeTaskId,
      tagFilter: tagStillExists ? state.tagFilter : "all",
    },
    removed,
    index,
  };
}

export function restoreTask(state, task, index = 0) {
  if (!task || state.tasks.some((t) => t.id === task.id)) {
    return state;
  }
  const tasks = [...state.tasks];
  const safeIndex = Math.max(0, Math.min(tasks.length, index));
  tasks.splice(safeIndex, 0, task);
  return {
    ...state,
    tasks,
    activeTaskId: state.activeTaskId ?? (task.done ? null : task.id),
  };
}

export function clearCompletedTasks(state) {
  const tasks = state.tasks.filter((task) => !task.done);
  const tagStillExists =
    state.tagFilter === "all" ||
    tasks.some((t) => t.tag && t.tag.toLowerCase() === state.tagFilter.toLowerCase());
  return {
    ...state,
    tasks,
    tagFilter: tagStillExists ? state.tagFilter : "all",
    activeTaskId: tasks.some((t) => t.id === state.activeTaskId)
      ? state.activeTaskId
      : tasks[0]?.id ?? null,
  };
}

export function getUniqueTags(tasks) {
  const seen = new Map();
  tasks.forEach((task) => {
    const tag = cleanTag(task.tag);
    if (!tag) return;
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, tag);
    }
  });
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export function filterAndSortTasks(
  tasks,
  { filter = "all", tagFilter = "all", query = "", sort = "priority" } = {},
) {
  const normalizedQuery = String(query ?? "").trim().toLowerCase();
  const normalizedTag = String(tagFilter ?? "all").trim().toLowerCase();

  const filtered = tasks.filter((task) => {
    if (filter === "active" && task.done) return false;
    if (filter === "done" && !task.done) return false;
    if (normalizedTag !== "all" && cleanTag(task.tag).toLowerCase() !== normalizedTag) {
      return false;
    }
    if (normalizedQuery) {
      const hay = `${task.title} ${task.tag ?? ""}`.toLowerCase();
      if (!hay.includes(normalizedQuery)) {
        return false;
      }
    }
    return true;
  });

  if (sort === "manual") {
    return filtered.slice().sort((a, b) => Number(a.done) - Number(b.done));
  }

  return filtered.slice().sort((a, b) => {
    if (a.done !== b.done) {
      return a.done ? 1 : -1;
    }
    if (sort === "priority") {
      const rankDiff = (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
      if (rankDiff !== 0) return rankDiff;
    }
    return (b.createdAt ?? 0) - (a.createdAt ?? 0);
  });
}

export function getNextTransition(timer, settings = DEFAULT_SETTINGS) {
  const normalized = normalizeSettings(settings);
  if (timer.mode === MODES.focus) {
    const nextCompleted = (timer.completedInCycle || 0) + 1;
    if (nextCompleted >= normalized.sessionsPerCycle) {
      return {
        nextMode: MODES.longBreak,
        completedInCycle: 0,
        earnedFocusSession: true,
      };
    }
    return {
      nextMode: MODES.shortBreak,
      completedInCycle: nextCompleted,
      earnedFocusSession: true,
    };
  }
  return {
    nextMode: MODES.focus,
    completedInCycle: timer.completedInCycle || 0,
    earnedFocusSession: false,
  };
}

export function completeCurrentPhase(
  state,
  { date = new Date(), now = date.getTime(), countFocus = true } = {},
) {
  const todayKey = getTodayKey(date);
  const currentStats =
    state.stats.dateKey === todayKey
      ? state.stats
      : { dateKey: todayKey, completedSessions: 0, focusedMinutes: 0 };

  const transition = getNextTransition(state.timer, state.settings);
  const recordFocus = countFocus && transition.earnedFocusSession;

  const activeTask = state.tasks.find((task) => task.id === state.activeTaskId);
  const tasks =
    recordFocus && state.activeTaskId
      ? state.tasks.map((task) =>
          task.id === state.activeTaskId
            ? { ...task, completedSessions: (task.completedSessions || 0) + 1 }
            : task,
        )
      : state.tasks;

  const stats = recordFocus
    ? {
        dateKey: todayKey,
        completedSessions: currentStats.completedSessions + 1,
        focusedMinutes: currentStats.focusedMinutes + state.settings.focusMinutes,
      }
    : currentStats;

  const history = { ...(state.history || {}) };
  let sessionLog = Array.isArray(state.sessionLog) ? state.sessionLog : [];

  if (recordFocus) {
    const priorDay = history[todayKey] || { completedSessions: 0, focusedMinutes: 0 };
    history[todayKey] = {
      completedSessions: priorDay.completedSessions + 1,
      focusedMinutes: priorDay.focusedMinutes + state.settings.focusMinutes,
    };
    sessionLog = [
      {
        id: `log-${now}-${Math.random().toString(36).slice(2, 7)}`,
        taskTitle: activeTask ? activeTask.title : "Unassigned focus",
        minutes: state.settings.focusMinutes,
        completedAt: now,
      },
      ...sessionLog,
    ].slice(0, MAX_SESSION_LOG);
  }

  const nextDurationMs = getModeDurationMs(transition.nextMode, state.settings);

  return {
    ...state,
    tasks,
    stats,
    history,
    sessionLog,
    timer: {
      mode: transition.nextMode,
      totalMs: nextDurationMs,
      remainingMs: nextDurationMs,
      isRunning: false,
      endTimeMs: null,
      completedInCycle: transition.completedInCycle,
    },
  };
}

export function computeStreak(history = {}, date = new Date()) {
  const todayKey = getTodayKey(date);
  let cursor = (history[todayKey]?.completedSessions ?? 0) > 0 ? date : shiftDate(date, -1);
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const key = getTodayKey(cursor);
    if ((history[key]?.completedSessions ?? 0) > 0) {
      streak += 1;
      cursor = shiftDate(cursor, -1);
    } else {
      break;
    }
  }
  return streak;
}

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function getLast7DaysSeries(history = {}, date = new Date()) {
  const series = [];
  for (let offset = -6; offset <= 0; offset++) {
    const dayDate = shiftDate(date, offset);
    const key = getTodayKey(dayDate);
    const entry = history[key] || { completedSessions: 0, focusedMinutes: 0 };
    series.push({
      dateKey: key,
      label: offset === 0 ? "Today" : WEEKDAY_LABELS[dayDate.getDay()],
      completedSessions: entry.completedSessions,
      focusedMinutes: entry.focusedMinutes,
      isToday: offset === 0,
    });
  }
  return series;
}

export function addScratchpadItem(state, text, now = Date.now()) {
  const cleaned = String(text ?? "").trim().slice(0, 200);
  if (!cleaned) return state;
  const item = {
    id: `note-${now}-${Math.random().toString(36).slice(2, 7)}`,
    text: cleaned,
    createdAt: now,
  };
  return {
    ...state,
    scratchpad: [item, ...(state.scratchpad || [])].slice(0, MAX_SCRATCHPAD_ITEMS),
  };
}

export function deleteScratchpadItem(state, itemId) {
  return {
    ...state,
    scratchpad: (state.scratchpad || []).filter((item) => item.id !== itemId),
  };
}

export function promoteScratchpadToTask(state, itemId, now = Date.now()) {
  const item = (state.scratchpad || []).find((entry) => entry.id === itemId);
  if (!item) return state;
  const nextState = addTask(state, {
    title: item.text.slice(0, 140),
    priority: PRIORITIES.normal,
    tag: "Inbox",
    estimate: 1,
    now,
  });
  return deleteScratchpadItem(nextState, itemId);
}

export function clearSessionLog(state) {
  return {
    ...state,
    sessionLog: [],
  };
}

export function switchTimerMode(state, mode) {
  const validMode = Object.values(MODES).includes(mode) ? mode : MODES.focus;
  const durationMs = getModeDurationMs(validMode, state.settings);
  return {
    ...state,
    timer: {
      ...state.timer,
      mode: validMode,
      totalMs: durationMs,
      remainingMs: durationMs,
      isRunning: false,
      endTimeMs: null,
    },
  };
}

export function startTimer(state, now = Date.now()) {
  if (state.timer.isRunning) {
    return state;
  }
  const remainingMs =
    state.timer.remainingMs > 0
      ? state.timer.remainingMs
      : getModeDurationMs(state.timer.mode, state.settings);
  return {
    ...state,
    timer: {
      ...state.timer,
      remainingMs,
      isRunning: true,
      endTimeMs: now + remainingMs,
    },
  };
}

export function pauseTimer(state, now = Date.now()) {
  if (!state.timer.isRunning) {
    return state;
  }
  return {
    ...state,
    timer: {
      ...state.timer,
      remainingMs: computeRemainingMs(state.timer, now),
      isRunning: false,
      endTimeMs: null,
    },
  };
}

export function resetTimer(state) {
  const durationMs = getModeDurationMs(state.timer.mode, state.settings);
  return {
    ...state,
    timer: {
      ...state.timer,
      totalMs: durationMs,
      remainingMs: durationMs,
      isRunning: false,
      endTimeMs: null,
    },
  };
}

export function applySettings(state, nextSettingsInput) {
  const settings = normalizeSettings(nextSettingsInput);
  const nextTotalMs = getModeDurationMs(state.timer.mode, settings);
  const shouldResetRemaining = !state.timer.isRunning;
  return {
    ...state,
    settings,
    timer: {
      ...state.timer,
      totalMs: shouldResetRemaining ? nextTotalMs : state.timer.totalMs,
      remainingMs: shouldResetRemaining ? nextTotalMs : state.timer.remainingMs,
      completedInCycle: Math.min(state.timer.completedInCycle, settings.sessionsPerCycle - 1),
    },
  };
}
