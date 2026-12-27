# subvert-discord-bot — Project Context

Single source of truth for the **Subvert** Discord bot (`Voltrizzy/subvert-discord-bot`), built as a modular Node.js bot with allowlisted features.

## Stack & Runtime
- **Runtime:** Node.js 18+ (JavaScript / CommonJS-style scripts, entrypoint `index.js`)
- **Process Manager:** `pm2` (`pm2 start index.js --name discord-bot && pm2 save`)
- **Feature Gating:** `enabled-features.json` allowlist (features not listed are never loaded)
- **External Integrations:** Raider.IO, Warcraft Logs, Blizzard APIs, and Discord application/forum workflows

## Repository Layout
- `index.js` — Loader: logs in, registers commands, routes events
- `enabled-features.json` — Allowlist of active features
- `features/` — One file per feature:
  - `recruitment.js` — `/apply`, DM and `@mention` replies with the application form
  - `applications.js` — Character lookup + Interview/Accept/Decline buttons on form submissions; recruit forum post on Accept
  - `char.js` — `/char name realm`
  - `help.js` — `/help` (built from enabled features)
  - `raidLogs.js` — Posts new Warcraft Logs reports, `/logs`
  - `wowToken.js` — Single auto-updating WoW Token price message
  - `tempInvites.js` — `/tempinvite`, `/tempguests`, guest role + push-to-talk agreement
  - `_template.js` — Starter template for new features
- `lib/` — Shared helpers (Raider.IO, Warcraft Logs, Blizzard, character card)
- `.env.example` — Environment variable template

## Local Runtime State (Not Committed)
- `wcl-state.json`
- `wow-token-state.json`
- `temp-invites-state.json`

## Common Commands
- `npm install` — Install dependencies
- `pm2 start index.js --name discord-bot` — Start or run the bot under `pm2`
- `pm2 save` — Persist `pm2` process list

## Key Conventions & Workflows
- **Adding a feature:** Copy `features/_template.js` to `features/<name>.js`, add `"<name>"` to `enabled-features.json`, and restart the bot.
- **Secrets & state:** Never commit `.env` or runtime JSON state files (`wcl-state.json`, `wow-token-state.json`, `temp-invites-state.json`).
- **Discord & role requirements:** Keep *Server Members Intent* and *Message Content Intent* enabled with *Public Bot* off; ensure the bot role sits above the Hired Gun role and has forum post/message permissions on the raid recruits forum.