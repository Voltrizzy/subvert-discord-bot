// Keeps ONE message in a channel up to date with the US retail WoW Token price.
// Every WOW_TOKEN_INTERVAL_HOURS (default 2) it edits that message in place instead of
// posting a new one. The message ID is remembered in wow-token-state.json; if someone
// deletes the message, the next update posts a fresh one and remembers that instead.
//
// Needs a free Blizzard API client (https://develop.battle.net/access/clients) and a
// channel: BLIZZARD_CLIENT_ID, BLIZZARD_CLIENT_SECRET, TOKEN_CHANNEL_ID in .env.
const fs = require('fs');
const path = require('path');
const { EmbedBuilder } = require('discord.js');
const blizzard = require('../lib/blizzard');

const CHANNEL_ID = process.env.TOKEN_CHANNEL_ID;
const INTERVAL_HOURS = Number(process.env.WOW_TOKEN_INTERVAL_HOURS) || 2;
const STATE_FILE = path.join(__dirname, '..', 'wow-token-state.json');
const MAX_HISTORY = 200;

const REQUIRED = ['BLIZZARD_CLIENT_ID', 'BLIZZARD_CLIENT_SECRET', 'TOKEN_CHANNEL_ID'];
const missing = REQUIRED.filter((k) => !process.env[k]);

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return { messageId: s.messageId || null, history: Array.isArray(s.history) ? s.history : [] };
  } catch {
    return { messageId: null, history: [] };
  }
}
const saveState = (s) => fs.writeFileSync(STATE_FILE, JSON.stringify(s));

const fmt = (n) => Math.round(n).toLocaleString('en-US');

// Tiny text chart of recent prices, like the trend line on Wowhead.
function sparkline(values) {
  const blocks = '▁▂▃▄▅▆▇█';
  const min = Math.min(...values);
  const max = Math.max(...values);
  return values
    .map((v) => blocks[max === min ? 3 : Math.round(((v - min) / (max - min)) * (blocks.length - 1))])
    .join('');
}

function buildEmbed(history) {
  const latest = history[history.length - 1];
  const prev = history[history.length - 2];
  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle('WoW Token')
    .setDescription(`## ${fmt(latest.gold)} 🪙`)
    .setFooter({ text: 'US retail · price from Blizzard' })
    .setTimestamp(new Date(latest.t));

  if (prev) {
    const d = latest.gold - prev.gold;
    const change = d === 0 ? '► no change' : `${d > 0 ? '▲ +' : '▼ −'}${fmt(Math.abs(d))}`;
    embed.addFields({ name: 'Since last update', value: change, inline: true });
  }
  const dayAgo = latest.t - 24 * 3600 * 1000;
  const lastDay = history.filter((h) => h.t >= dayAgo).map((h) => h.gold);
  if (lastDay.length > 1) {
    embed.addFields({
      name: 'Last 24h',
      value: `Low ${fmt(Math.min(...lastDay))} · High ${fmt(Math.max(...lastDay))}`,
      inline: true,
    });
  }
  if (history.length > 2) {
    const recent = history.slice(-24).map((h) => h.gold);
    embed.addFields({ name: 'Trend', value: `\`${sparkline(recent)}\`` });
  }
  return embed;
}

async function updateTokenMessage(client) {
  const data = await blizzard.get('us', '/data/wow/token/index', 'dynamic-us');
  if (typeof data.price !== 'number') throw new Error('unexpected token response');

  const state = loadState();
  const point = { t: data.last_updated_timestamp || Date.now(), gold: data.price / 10_000 };
  const last = state.history[state.history.length - 1];
  if (!last || last.t !== point.t) state.history.push(point);
  state.history = state.history.slice(-MAX_HISTORY);

  const channel = await client.channels.fetch(CHANNEL_ID);
  const embed = buildEmbed(state.history);
  const existing = state.messageId
    ? await channel.messages.fetch(state.messageId).catch(() => null)
    : null;

  if (existing) {
    await existing.edit({ embeds: [embed] });
  } else {
    const sent = await channel.send({ embeds: [embed] });
    state.messageId = sent.id;
  }
  saveState(state);
}

module.exports = {
  name: 'wowToken',
  automatic: 'One message in the token channel shows the current US WoW Token price and is updated every 2 hours.',

  onReady(client) {
    if (missing.length) {
      console.warn(`[wowToken] Disabled; missing env vars: ${missing.join(', ')}`);
      return;
    }
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        await updateTokenMessage(client);
      } catch (err) {
        console.error('[wowToken] Update failed:', err.message);
      } finally {
        running = false;
      }
    };
    tick();
    setInterval(tick, INTERVAL_HOURS * 3600_000);
    console.log(`[wowToken] Updating every ${INTERVAL_HOURS}h.`);
  },
};
