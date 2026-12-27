const { SlashCommandBuilder, MessageFlags } = require('discord.js');

const FORM_URL = process.env.FORM_URL;

const GREETING =
  'Thank you for your interest in Subvert! Please fill out our guild application form and an officer will be in contact with you.';

// Don't re-send the same two messages if someone keeps typing (per user).
const COOLDOWN_MS = 60_000;
const lastReplied = new Map();

function onCooldown(userId) {
  const now = Date.now();
  if (now - (lastReplied.get(userId) || 0) < COOLDOWN_MS) return true;
  lastReplied.set(userId, now);
  return false;
}

module.exports = {
  name: 'recruitment',
  automatic: 'DM me or @mention me and I will send the guild application form.',

  commands: [
    new SlashCommandBuilder()
      .setName('apply')
      .setDescription('Get the link to the guild application form'),
  ],

  async onInteraction(interaction) {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'apply') return;
    await interaction.reply({ content: GREETING, flags: MessageFlags.Ephemeral });
    await interaction.followUp({ content: FORM_URL, flags: MessageFlags.Ephemeral });
  },

  async onMessage(message, client) {
    if (message.author.bot) return;

    const isDM = message.guild === null;
    // Only a direct @bot mention counts, not @everyone/@here or role pings.
    const mentionsBot = message.mentions.has(client.user, {
      ignoreEveryone: true,
      ignoreRoles: true,
    });
    const isApplyCommand = message.content.trim().toLowerCase() === '!apply';

    // Any DM to the bot, any @mention of it, or !apply in a channel.
    if (!isDM && !mentionsBot && !isApplyCommand) return;
    if (!isApplyCommand && onCooldown(message.author.id)) return;

    await message.reply(GREETING);
    await message.channel.send(FORM_URL);
  },
};
