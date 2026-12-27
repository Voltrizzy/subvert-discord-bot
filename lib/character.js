// Shared character-card helpers, used by /char and the applications feature.
const { EmbedBuilder } = require('discord.js');

const titleCase = (slug) => slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// Warcraft Logs character page, e.g. warcraftlogs.com/character/us/thrall/pinkgoat
function wclUrl(region, realmSlugValue, name) {
  return `https://www.warcraftlogs.com/character/${region}/${encodeURIComponent(realmSlugValue)}/${encodeURIComponent(name.toLowerCase())}`;
}

// Embed from a Raider.IO profile. `role` (optional) adds an "Applied role" field.
function characterEmbed(profile, { role, logsUrl } = {}) {
  const spec = [profile.active_spec_name, profile.class].filter(Boolean).join(' ');
  const score = profile.mythic_plus_scores_by_season?.[0]?.scores?.all;
  // Skip raids with no summary or zero kills so the field never shows blank lines.
  const raids = Object.entries(profile.raid_progression || {})
    .filter(([, r]) => r.summary && !/^0\//.test(r.summary))
    .slice(-2);

  const fields = [
    { name: 'Item level', value: String(profile.gear?.item_level_equipped ?? 'n/a'), inline: true },
    { name: 'M+ score', value: score != null ? String(score) : 'n/a', inline: true },
  ];
  if (role) fields.push({ name: 'Applied role', value: role, inline: true });
  fields.push({
    name: 'Raid progress (Raider.IO)',
    value: raids.length
      ? raids.map(([slug, r]) => `${titleCase(slug)}: ${r.summary}`).join('\n')
      : 'No data',
  });
  if (logsUrl) fields.push({ name: 'Logs', value: `[Warcraft Logs character page](${logsUrl})` });

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`${profile.name}-${profile.realm}: ${spec}`)
    .setURL(profile.profile_url)
    .addFields(fields)
    .setFooter({ text: 'Data from Raider.IO' });
  if (profile.thumbnail_url) embed.setThumbnail(profile.thumbnail_url);
  return embed;
}

module.exports = { characterEmbed, wclUrl };
