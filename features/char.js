// /char name [realm] [region]: quick character card (Raider.IO stats + Warcraft Logs link).
const { SlashCommandBuilder, MessageFlags, escapeMarkdown } = require('discord.js');
const { realmSlug, fetchProfile } = require('../lib/raiderio');
const { characterEmbed, wclUrl } = require('../lib/character');

const DEFAULT_REGION = (process.env.APPLICATIONS_REGION || 'us').toLowerCase();
// Optional: your guild's home realm, so members can just type /char name.
const GUILD_REALM = process.env.GUILD_REALM;

// Strict input rules: WoW names are letters only; realms are letters, spaces, ' and -.
// Anything else is rejected before it goes anywhere near a URL or a message.
const NAME_RE = /^[\p{L}'’-]{2,24}$/u;
const REALM_RE = /^[\p{L}0-9'’ -]{2,40}$/u;

// One lookup per user every 10 seconds.
const COOLDOWN_MS = 10_000;
const lastUsed = new Map();
function onCooldown(userId) {
  const now = Date.now();
  if (now - (lastUsed.get(userId) || 0) < COOLDOWN_MS) return true;
  lastUsed.set(userId, now);
  return false;
}

module.exports = {
  name: 'char',

  commands: [
    new SlashCommandBuilder()
      .setName('char')
      .setDescription('Look up a character: item level, M+ score, raid progress, logs link')
      .addStringOption((o) =>
        o.setName('name').setDescription('Character name').setRequired(true).setMaxLength(24),
      )
      .addStringOption((o) =>
        o
          .setName('realm')
          .setMaxLength(40)
          .setDescription(GUILD_REALM ? `Realm (default: ${GUILD_REALM})` : 'Realm, e.g. Thrall or Area 52')
          .setRequired(!GUILD_REALM),
      )
      .addStringOption((o) =>
        o
          .setName('region')
          .setDescription(`Region (default: ${DEFAULT_REGION.toUpperCase()})`)
          .addChoices(
            { name: 'US', value: 'us' },
            { name: 'EU', value: 'eu' },
            { name: 'KR', value: 'kr' },
            { name: 'TW', value: 'tw' },
          ),
      ),
  ],

  async onInteraction(interaction) {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'char') return;

    const name = interaction.options.getString('name').trim();
    const realm = (interaction.options.getString('realm') || GUILD_REALM || '').trim();
    const region = interaction.options.getString('region') || DEFAULT_REGION;
    const reject = (content) =>
      interaction.reply({ content, flags: MessageFlags.Ephemeral });
    if (!realm) return reject('Please include a realm.');
    if (!NAME_RE.test(name)) return reject('Character names can only contain letters.');
    if (!REALM_RE.test(realm)) return reject('That realm name has characters I do not accept.');
    if (onCooldown(interaction.user.id)) return reject('Easy there, try again in a few seconds.');

    await interaction.deferReply();
    const slug = realmSlug(realm);
    try {
      const profile = await fetchProfile(region, slug, name);
      if (!profile) {
        await interaction.editReply(
          `No Raider.IO profile found for **${escapeMarkdown(name)}-${escapeMarkdown(realm)}** (${region.toUpperCase()}). Check the spelling, realm and region.`,
        );
        return;
      }
      await interaction.editReply({
        embeds: [characterEmbed(profile, { logsUrl: wclUrl(region, slug, name) })],
      });
    } catch (err) {
      console.error('[char] lookup failed:', err.message);
      await interaction.editReply('Could not reach Raider.IO right now. Try again in a minute.');
    }
  },
};
