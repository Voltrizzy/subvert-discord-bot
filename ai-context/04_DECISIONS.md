# subvert-discord-bot — Architecture Decisions

- **Allowlisted modular features (`enabled-features.json`):** New features are copied from `features/_template.js` and only load when explicitly enabled, keeping one bot process easy to debug and roll back.
- **Shared `lib/` integration layer:** Keeps Raider.IO, Warcraft Logs, Blizzard, and character-card logic centralized so individual features stay small and consistent.
- **Local JSON state files over a DB:** Lightweight state (`wcl-state.json`, `wow-token-state.json`, `temp-invites-state.json`) avoids unnecessary database overhead on the `pm2` VM and stays untracked in Git.
- **Single-source instruction files:** `AGENTS.md` and `PROJECT_CONTEXT.md` hold the authoritative rules; `CLAUDE.md`, `GEMINI.md`, and `.github/copilot-instructions.md` act as thin pointers.