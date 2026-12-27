// 1. Copy this file and rename it (no leading underscore), e.g. features/ping.js
// 2. Add its name ("ping") to enabled-features.json. Files not listed there are never loaded.
// 3. Restart the bot.
// Every hook and field is optional; delete what you don't need.
const { SlashCommandBuilder } = require('discord.js');

module.exports = {
  name: 'example',

  // Optional: one line describing anything this feature does on its own (no command).
  // Shown by /help under "Works automatically". Slash commands are listed automatically.
  automatic: 'Does something in the background.',

  // Slash commands this feature adds (auto-registered on startup).
  commands: [
    new SlashCommandBuilder().setName('ping').setDescription('Replies with pong'),
  ],

  // Runs once when the bot is logged in. Start timers/pollers here.
  onReady(client) {},

  // Runs for every interaction; check commandName and ignore the rest.
  async onInteraction(interaction, client) {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'ping') return;
    await interaction.reply('pong');
  },

  // Runs for every non-bot message.
  async onMessage(message, client) {},
};
