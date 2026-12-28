# subvert-discord-bot — Architecture

> Source of truth for full layout, Discord intents, and `pm2` commands: `../PROJECT_CONTEXT.md` (and `../README.md` for ops/Discord setup).

## Repository Map
- `index.js` — Bot entry point; initializes client and loads allowlisted modules from `features/`.
- `enabled-features.json` — Explicit allowlist controlling which feature modules are active.
- `features/` — Modular, self-contained bot features (`recruitment.js`, `applications.js`, `char.js`, `help.js`, `raidLogs.js`, `wowToken.js`, `tempInvites.js`, `_template.js`).
- `lib/` — Shared API/integration helpers (Raider.IO, Warcraft Logs, Blizzard API, character card generation).

## Runtime & Permission Boundaries
- **Discord Intents & Settings:** `Server Members Intent` and `Message Content Intent` enabled; `Public Bot` off.
- **Role Ordering:** Bot role must stay positioned above `Hired Gun`, with raid recruits forum permissions preserved.
- **Local Runtime State (Gitignored):** `wcl-state.json`, `wow-token-state.json`, `temp-invites-state.json`.