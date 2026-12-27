Read `PROJECT_CONTEXT.md` (and `README.md` for ops details) before editing files.

- **Architecture:** Modular Node.js 18+ bot starting at `index.js`; features live in `features/` (copy `features/_template.js` for new ones) and only load if allowlisted in `enabled-features.json`.
- **Integrations & permissions:** Keep shared helpers in `lib/` (Raider.IO, Warcraft Logs, Blizzard, character card) intact, maintain Discord intents (*Server Members Intent*, *Message Content Intent*, *Public Bot* off) and role ordering above `Hired Gun`, and preserve raid recruits forum permissions.
- **State & secrets:** Never commit `.env` or runtime JSON files (`wcl-state.json`, `wow-token-state.json`, `temp-invites-state.json`).
- **Runtime:** Keep edits scoped and verify against `pm2 start index.js --name discord-bot` and `pm2 save`.