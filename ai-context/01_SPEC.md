# subvert-discord-bot — Product Spec

**Stack:** Node.js 18+ (`discord.js`), deployed via `pm2` on a Linux VM (`pm2 start index.js --name discord-bot`).

## Goal
A single, modular Discord bot for the *World of Warcraft* guild `<Subvert>` made of small, independently switchable features controlled via `enabled-features.json`.

## Core Features (MVP Scope)
- **Recruitment & Applications:** Automates raid recruit forum workflows and application notifications.
- **Character & Log Lookups:** Raider.IO and Warcraft Logs lookups plus character card rendering (`char.js`, `raidLogs.js`).
- **WoW Token Tracking:** Monitors and posts WoW Token price updates (`wowToken.js`).
- **Temporary Guest Invites:** Manages temporary invite tracking and cleanup (`tempInvites.js`).
- **Help Command:** Surfaces active bot commands (`help.js`).

## Non-Goals / Out of Scope
- Committing `.env` secrets or runtime JSON state files (`wcl-state.json`, `wow-token-state.json`, `temp-invites-state.json`).
- Running a separate database when local JSON state files suffice for lightweight tracking.
- Loading features automatically without explicit allowlisting in `enabled-features.json`.