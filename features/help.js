// /help: lists what the bot can do. Built automatically from the enabled features,
// so it can never drift out of date: a feature appears here only if it is loaded.
const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');

module.exports = {
  name: 'help',

  commands: [new SlashCommandBuilder().setName('help').setDescription('See what this bot can do')],

  async onInteraction(interaction, client) {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'help') return;

    const commandLines = [];
    const automaticLines = [];
    for (const feature of client.features || []) {
      for (const command of feature.commands || []) {
        const json = command.toJSON();
        const options = (json.options || [])
          .map((o) => (o.required ? `<${o.name}>` : `[${o.name}]`))
          .join(' ');
        commandLines.push(`**/${json.name}** ${options}\n${json.description}`.replace(/ \n/, '\n'));
      }
      if (feature.automatic) automaticLines.push(`• ${feature.automatic}`);
    }

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('What this bot can do')
      .setDescription(
        "This bot only does the things listed here. It doesn't run arbitrary commands, code or queries, and it doesn't answer free-form questions.",
      );
    if (commandLines.length) {
      embed.addFields({ name: 'Slash commands', value: commandLines.join('\n\n').slice(0, 1024) });
    }
    if (automaticLines.length) {
      embed.addFields({ name: 'Works automatically', value: automaticLines.join('\n').slice(0, 1024) });
    }

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
