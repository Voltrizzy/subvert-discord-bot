Read `PROJECT_CONTEXT.md` (and `README.md` for ops details) before editing files.

- **Architecture:** Modular Node.js 18+ bot starting at `index.js`; features live in `features/` (copy `features/_template.js` for new ones) and only load if listed in `enabled-features.json`.
- **Integrations & permissions:** Respect Raider.IO, Warcraft Logs, and Blizzard helpers in `lib/`, keep *Server Members Intent* and *Message Content Intent* on with *Public Bot* off, and preserve bot role hierarchy above `Hired Gun` plus forum post permissions.
- **State & secrets:** Never commit `.env` or runtime JSON files (`wcl-state.json`, `wow-token-state.json`, `temp-invites-state.json`).
- **Runtime:** Verify changes against `pm2 start index.js --name discord-bot` and `pm2 save` workflows.