# Subvert Guild Bot

A single Discord bot made of small, switchable features.

## Layout

```
index.js                 loader: logs in, registers commands, routes events
enabled-features.json    allowlist: only features listed here are loaded
features/                one file per feature
  recruitment.js         /apply, DM and @mention replies with the application form
  applications.js        character lookup + Interview/Accept/Decline buttons on form submissions; recruit forum post on Accept
  char.js                /char name realm
  help.js                /help (built from the enabled features)
  raidLogs.js            posts new Warcraft Logs reports, /logs
  wowToken.js            one auto-updating WoW Token price message
  tempInvites.js         /tempinvite, /tempguests, guest role + push-to-talk agreement
  _template.js           copy this to start a new feature
lib/                     shared helpers (Raider.IO, Warcraft Logs, Blizzard, character card)
```

## Add a feature

1. Copy `features/_template.js` to `features/<name>.js` and edit it.
2. Add `"<name>"` to `enabled-features.json` (files not listed there never load).
3. Restart the bot.

## Run

Needs Node 18+. Copy `.env.example` to `.env`, fill it in, then:

```
npm install
pm2 start index.js --name discord-bot
pm2 save
```

## Discord setup checklist

- Developer Portal: enable **Server Members Intent** and **Message Content Intent**; turn **Public Bot** off.
- Bot role permissions: View Channels, Send Messages, Embed Links, Read History, Mention Roles,
  Use Application Commands, Create Invite, Manage Roles, Kick Members, Mute Members, Manage Server.
- The bot's role must sit above the Hired Gun role.
- On the raid recruits forum the bot needs View Channel, Send Messages (shown as "Create Posts"),
  Send Messages in Posts, Embed Links and Read Message History.

## Local files created at runtime (not committed)

`wcl-state.json`, `wow-token-state.json`, `temp-invites-state.json`
