const fs = require('fs');
const path = require('path');
const { EmbedBuilder, SlashCommandBuilder } = require('discord.js');

const wcl = require('../lib/wcl');

const { LOGS_CHANNEL_ID } = process.env;
// Subvert's Warcraft Logs guild ID (warcraftlogs.com/guild/id/833187).
const WCL_GUILD_ID = Number(process.env.WCL_GUILD_ID) || 833187;
// Role pinged on each new log (Subvert Raider). Override with RAIDER_ROLE_ID in .env.
const PING_ROLE_ID = process.env.RAIDER_ROLE_ID || '1570798276905672815';
const POLL_MINUTES = Number(process.env.WCL_POLL_MINUTES) || 5;
const STATE_FILE = path.join(__dirname, '..', 'wcl-state.json');

const REQUIRED = [
  'WCL_CLIENT_ID', 'WCL_CLIENT_SECRET', 'LOGS_CHANNEL_ID',
];
const missing = REQUIRED.filter((k) => !process.env[k]);

const REPORTS_QUERY = `
query ($guildID: Int!, $limit: Int!) {
  reportData {
    reports(guildID: $guildID, limit: $limit) {
      data {
        code
        title
        startTime
        endTime
        owner { name }
        zone { name }
      }
    }
  }
}`;

async function fetchReports(limit = 10) {
  const data = await wcl.query(REPORTS_QUERY, { guildID: WCL_GUILD_ID, limit });
  return data.reportData.reports.data;
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return null; // null => first run
  }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function reportEmbed(r) {
  const wcl = `https://www.warcraftlogs.com/reports/${r.code}`;
  const analyzer = `https://wowanalyzer.com/report/${r.code}`;
  const wipefest = `https://www.wipefest.gg/report/${r.code}`;
  // Discord renders <t:...> in each viewer's own timezone and locale.
  const ts = Math.floor(r.startTime / 1000);
  return new EmbedBuilder()
    .setColor(0xed4245)
    .setDescription(
      `**<t:${ts}:F> | <t:${ts}:R>**\n\n` +
        `**[Warcraft Logs](${wcl}) • [Wipefest](${wipefest}) • [WoWAnalyzer](${analyzer})**`,
    );
}

async function checkForNewReports(client) {
  const reports = await fetchReports(10);
  const state = loadState();

  // First run: record existing reports without spamming the channel.
  if (!state) {
    saveState({ posted: reports.map((r) => r.code) });
    console.log(`[raidLogs] First run: recorded ${reports.length} existing reports, none posted.`);
    return;
  }

  const known = new Set(state.posted);
  const fresh = reports.filter((r) => !known.has(r.code));
  if (fresh.length === 0) return;

  const channel = await client.channels.fetch(LOGS_CHANNEL_ID);
  for (const r of fresh.reverse()) { // oldest first
    await channel.send({
      content: `⚔️ <@&${PING_ROLE_ID}> Logs ⚔️`,
      embeds: [reportEmbed(r)],
      allowedMentions: { roles: [PING_ROLE_ID] },
    });
    known.add(r.code);
    saveState({ posted: [...known].slice(-200) });
  }
}

module.exports = {
  name: 'raidLogs',
  automatic: 'New Warcraft Logs reports are posted to the logs channel as they appear.',

  commands: missing.length
    ? []
    : [
        new SlashCommandBuilder()
          .setName('logs')
          .setDescription('Show the most recent guild Warcraft Logs reports'),
      ],

  onReady(client) {
    if (missing.length) {
      console.warn(`[raidLogs] Disabled; missing env vars: ${missing.join(', ')}`);
      return;
    }
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        await checkForNewReports(client);
      } catch (err) {
        console.error('[raidLogs] Poll failed:', err.message);
      } finally {
        running = false;
      }
    };
    tick();
    setInterval(tick, POLL_MINUTES * 60_000);
    console.log(`[raidLogs] Monitoring guild ${WCL_GUILD_ID} every ${POLL_MINUTES} min.`);
  },

  async onInteraction(interaction) {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'logs') return;
    await interaction.deferReply();
    try {
      const reports = await fetchReports(5);
      if (!reports.length) {
        await interaction.editReply('No reports found for the guild yet.');
        return;
      }
      await interaction.editReply({ content: 'Latest guild logs:', embeds: reports.map(reportEmbed) });
    } catch (err) {
      console.error('[raidLogs] /logs failed:', err);
      await interaction.editReply('Could not fetch logs from Warcraft Logs right now.');
    }
  },
};
