require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  MessageFlags,
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMembers, // privileged: enable "Server Members Intent" in the Developer Portal
    GatewayIntentBits.GuildInvites, // lets the bot see which invite a new member used
    GatewayIntentBits.GuildVoiceStates, // lets the bot notice when a guest joins voice
  ],
  partials: [Partials.Channel],
  // Default for every message the bot sends: never ping anyone unless a feature
  // explicitly allows it (raidLogs allows exactly one role).
  allowedMentions: { parse: [] },
});

// ---------------------------------------------------------------------------
// Feature loader (default-deny). Only features listed in enabled-features.json are
// loaded. A file dropped into ./features does nothing until its name is added there.
// To add a feature: create features/<name>.js, add "<name>" to enabled-features.json,
// restart. See features/_template.js.
// ---------------------------------------------------------------------------
let enabled;
try {
  enabled = JSON.parse(fs.readFileSync(path.join(__dirname, 'enabled-features.json'), 'utf8'));
  if (!Array.isArray(enabled) || !enabled.every((n) => /^[A-Za-z0-9_-]+$/.test(n))) {
    throw new Error('must be a JSON array of simple feature names');
  }
} catch (err) {
  console.error(`[bot] Cannot read enabled-features.json (${err.message}). Refusing to start.`);
  process.exit(1);
}

const features = [];
const featuresDir = path.join(__dirname, 'features');
const onDisk = fs
  .readdirSync(featuresDir)
  .filter((f) => f.endsWith('.js') && !f.startsWith('_'))
  .map((f) => f.slice(0, -3));

for (const name of onDisk) {
  if (!enabled.includes(name)) {
    console.warn(`[bot] features/${name}.js is NOT enabled (not in enabled-features.json); ignoring.`);
  }
}
for (const name of enabled) {
  if (!onDisk.includes(name)) {
    console.warn(`[bot] "${name}" is enabled but features/${name}.js does not exist.`);
    continue;
  }
  try {
    const feature = require(path.join(featuresDir, `${name}.js`));
    feature.name = name;
    features.push(feature);
    console.log(`[bot] Loaded feature: ${name}`);
  } catch (err) {
    console.error(`[bot] Failed to load ${name}:`, err);
  }
}
client.features = features; // lets /help describe what is enabled

const registeredCommands = new Set(
  features.flatMap((f) => (f.commands || []).map((c) => c.name)),
);

// Run a hook on every feature; one feature crashing never takes down the others.
async function runHook(hook, ...args) {
  for (const f of features) {
    if (typeof f[hook] !== 'function') continue;
    try {
      await f[hook](...args, client);
    } catch (err) {
      console.error(`[${f.name}] ${hook} error:`, err);
    }
  }
}

async function deployCommands() {
  const body = features.flatMap((f) => (f.commands || []).map((c) => c.toJSON()));
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  try {
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body });
    console.log(`[bot] Registered ${body.length} slash command(s).`);
  } catch (err) {
    console.error('[bot] Error deploying commands:', err);
  }
}

// Only act inside your own server (or in DMs). Anything from another server is ignored.
const inScope = (guildId) => guildId == null || guildId === GUILD_ID;

// If the bot is ever added to a different server, it leaves immediately.
async function leaveForeignGuilds() {
  for (const guild of client.guilds.cache.values()) {
    if (guild.id !== GUILD_ID) {
      console.warn(`[bot] Leaving unauthorized server: ${guild.name} (${guild.id})`);
      await guild.leave().catch((e) => console.error('[bot] leave failed:', e.message));
    }
  }
}
client.on('guildCreate', (guild) => {
  if (guild.id !== GUILD_ID) {
    console.warn(`[bot] Added to unauthorized server ${guild.name} (${guild.id}); leaving.`);
    guild.leave().catch((e) => console.error('[bot] leave failed:', e.message));
  }
});

client.once('clientReady', async () => {
  console.log(`[bot] Logged in as ${client.user.tag}!`);
  await leaveForeignGuilds();
  await deployCommands();
  runHook('onReady');
});

client.on('interactionCreate', async (interaction) => {
  if (!inScope(interaction.guildId)) return;
  // Slash commands must be one we registered; anything else is refused outright.
  if (interaction.isChatInputCommand() && !registeredCommands.has(interaction.commandName)) {
    await interaction
      .reply({ content: 'Unknown command.', flags: MessageFlags.Ephemeral })
      .catch(() => {});
    return;
  }
  runHook('onInteraction', interaction);
});

client.on('messageCreate', (message) => {
  // Ignore our own messages only. Webhook/bot posts reach features so they can react
  // to them (e.g. applications). Features that don't want bots must skip them themselves.
  if (message.author.id === client.user.id) return;
  if (!inScope(message.guildId)) return;
  runHook('onMessage', message);
});

// Member join/leave, only for your own server.
client.on('guildMemberAdd', (member) => {
  if (member.guild.id === GUILD_ID) runHook('onMemberJoin', member);
});
client.on('guildMemberRemove', (member) => {
  if (member.guild.id === GUILD_ID) runHook('onMemberLeave', member);
});
client.on('voiceStateUpdate', (oldState, newState) => {
  if (newState.guild.id === GUILD_ID) runHook('onVoiceStateUpdate', oldState, newState);
});

process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));

client.login(TOKEN);
