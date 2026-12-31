# Tempo

A calm, accessible Pomodoro focus timer, task queue, ambient sound mixer, scratchpad, and daily progress tracker built with plain semantic HTML, CSS custom properties, and zero-dependency ES modules.

## Features

- **Focus Timer** — wall-clock countdown (`Focus` / `Short break` / `Long break`), SVG progress ring, automatic Pomodoro cycle tracking, optional chime, and early **Finish & log session** action.
- **Ambient Sound Mixer** — Web Audio API synthesized `Rain`, `Brown noise`, and `Cafe` soundscapes with live volume control (zero external audio files).
- **Task Queue** — create, edit inline, complete, delete with undo toast, search, filter by status or `#tag`, and reorder manually (`↑` / `↓`).
- **Progress & History** — configurable daily session goal bar, consecutive-day streak counter, 7-day activity chart, and recent completed sessions log.
- **Session Scratchpad** — park stray thoughts during a focus session and promote them directly into your task queue (`#Inbox`).
- **Backup & Restore** — export and validated import of your local state as JSON.
- **Accessibility & Themes** — warm light and dark themes (WCAG AA+ contrast), `≥48px` tap targets, keyboard navigation, ARIA live announcements, and `prefers-reduced-motion` support.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Start or pause timer |
| `R` | Reset timer |
| `M` | Toggle ambient sound |
| `/` | Focus task search |
| `Esc` | Cancel inline edit, clear search, or close preferences |

## Running Locally

```bash
python3 -m http.server 4173
```

Open `http://127.0.0.1:4173/` in your browser. All data is saved locally in `localStorage`.

## Tests

```bash
npm test
```

Runs the Node built-in test runner against `tests/state.test.js`.
