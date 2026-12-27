// Watches the channel where your Google Form webhook posts applications. For each one it:
//   1. looks up the applicant's character on Raider.IO and replies with a stats embed
//      that includes a link to their Warcraft Logs character page
//   2. attaches Interview / Accept / Decline buttons for reviewers
//   3. on Accept, creates a "Name-Server" post in the raid recruits forum
// The Google Apps Script is untouched; this only reads what it posts.
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  escapeMarkdown,
} = require('discord.js');

// Applicant-typed text is untrusted: neutralise markdown/links and cap its length.
// Brackets/parens/angle brackets are removed so "[label](url)" can't become a clickable link.
const safe = (s) =>
  escapeMarkdown(String(s ?? '').replace(/[[\]()<>]/g, '')).slice(0, 80);
const { parseCharacter, realmSlug, fetchProfile } = require('../lib/raiderio');
const { characterEmbed, wclUrl } = require('../lib/character');

const CHANNEL_ID = process.env.APPLICATIONS_CHANNEL_ID;
const REGION = (process.env.APPLICATIONS_REGION || 'us').toLowerCase();
// Who may press the buttons (defaults: Guild Master + Officer).
const REVIEWER_ROLE_IDS = (
  process.env.APPLICATION_REVIEWER_ROLE_IDS || '1563976978690998462,1563977666804191342'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Forum that gets a "Name-Server" post when an application is accepted.
const RECRUITS_FORUM_ID = process.env.RAID_RECRUITS_FORUM_ID || '1580063900744024155';

// "Name-Server", read back from the title of the summary embed, or null if there isn't one.
function recruitName(title = '') {
  const lookup = title.match(/^Character lookup: (.+)$/); // Raider.IO had no profile
  const text = lookup ? lookup[1].replace(/\\/g, '') : title.split(': ')[0];
  const char = parseCharacter(text);
  return char ? `${char.name}-${char.realm}`.slice(0, 100) : null;
}

// Members of these roles are added to each new recruit post
// (default: the reviewer roles plus Subvert Raider).
const FOLLOWER_ROLE_IDS = (
  process.env.RECRUIT_FOLLOWER_ROLE_IDS ||
  [...REVIEWER_ROLE_IDS, process.env.RAIDER_ROLE_ID || '1570798276905672815'].join(',')
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Following a post is what puts it in someone's sidebar. The post exists either way,
// so failures here are only logged. Returns how many people couldn't be added.
async function addFollowers(guild, post, officerId) {
  // If Discord refuses the full member list, fall back to the members already cached.
  const members = await guild.members.fetch().catch((err) => {
    console.error('[applications] Member list fetch failed:', err.message);
    return guild.members.cache;
  });
  const ids = new Set([officerId]);
  for (const member of members.values()) {
    if (!member.user.bot && FOLLOWER_ROLE_IDS.some((id) => member.roles.cache.has(id))) {
      ids.add(member.id);
    }
  }
  let failed = 0;
  for (const id of ids) {
    await post.members.add(id).catch((err) => {
      failed += 1;
      console.error(`[applications] Could not add ${id} to post:`, err.message);
    });
  }
  return failed;
}

// Names being posted right now, so two quick clicks can't create two posts.
const posting = new Set();

// Creates the recruit's forum post unless one with that name already exists.
// Returns a short result message for the officer who pressed Accept.
async function createRecruitPost(guild, name, embed, applicationUrl, officerId) {
  const key = name.toLowerCase();
  if (posting.has(key)) return `A post for **${safe(name)}** is already being created.`;
  posting.add(key);
  try {
    const forum = await guild.channels.fetch(RECRUITS_FORUM_ID);
    const sameName = (t) => t.parentId === forum.id && t.name.toLowerCase() === key;
    const existing =
      (await forum.threads.fetchActive()).threads.find(sameName) ||
      (await forum.threads.fetchArchived({ limit: 100 })).threads.find(sameName);
    // A named link, because a <#id> mention shows "unknown-channel" until the
    // reader's app has loaded the post.
    const link = (t) => `[${safe(t.name)}](${t.url})`;
    if (existing) return `A post already exists: ${link(existing)}`;

    const post = await forum.threads.create({
      name,
      message: {
        content: `[Original application](${applicationUrl})`,
        embeds: [embed],
        allowedMentions: { parse: [] },
      },
    });
    const failed = await addFollowers(guild, post, officerId);
    const warning = failed ? ` (${failed} member(s) couldn't be added; see the bot log)` : '';
    return `Created recruit post: ${link(post)}${warning}`;
  } finally {
    posting.delete(key);
  }
}

const STATUSES = {
  accept: { label: 'Accepted', emoji: '✅', color: 0x57f287 },
  interview: { label: 'Interview scheduled', emoji: '🗣️', color: 0xfee75c },
  decline: { label: 'Declined', emoji: '❌', color: 0xed4245 },
};

const buttons = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('app:interview').setLabel('Interview').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('app:accept').setLabel('Accept').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('app:decline').setLabel('Decline').setStyle(ButtonStyle.Danger),
  );

// Warcraft Logs character page for the applicant. Uses the link they pasted in the form
// if it's a valid character link (rebuilt from its parts, so nothing odd gets posted);
// otherwise builds one from the character name and server.
function warcraftLogsUrl(wclAnswer, char) {
  const m = (wclAnswer || '').match(
    /warcraftlogs\.com\/character\/(us|eu|kr|tw|cn)\/([^/\s?#]+)\/([^/\s?#]+)/i,
  );
  let region;
  let slug;
  let name;
  if (m) {
    try {
      region = m[1].toLowerCase();
      slug = decodeURIComponent(m[2]).toLowerCase();
      name = decodeURIComponent(m[3]);
    } catch {
      return null;
    }
  } else if (char) {
    region = REGION;
    slug = realmSlug(char.realm);
    name = char.name;
  } else {
    return null;
  }
  return wclUrl(region, slug, name);
}

function buildSummary(applicant, profile, note, logsUrl) {
  if (profile) return characterEmbed(profile, { role: safe(applicant.role) || 'n/a', logsUrl });
  const logsLine = logsUrl ? `[Warcraft Logs character page](${logsUrl})` : null;
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Character lookup: ${safe(applicant.characterText) || 'unknown'}`)
    .setDescription([note || 'No character data available.', logsLine].filter(Boolean).join('\n\n'));
}

module.exports = {
  name: 'applications',
  automatic: 'New guild applications get a character lookup and Interview / Accept / Decline buttons for officers.',

  async onMessage(message) {
    if (!CHANNEL_ID || message.channelId !== CHANNEL_ID || !message.webhookId) return;
    const app = message.embeds[0];
    if (!app || !/application/i.test(app.title || '')) return;

    const field = (prefix) =>
      app.fields.find((f) => f.name.toLowerCase().startsWith(prefix))?.value;
    // The form has separate "Character Name" and "Server" fields; older applications
    // have one "Character Name and Server" field.
    const nameText = field('character name')?.trim();
    const server = field('server')?.trim();
    const applicant = {
      characterText: [nameText, server].filter(Boolean).join(' - '),
      role: field('primary role'),
    };
    // With a Server field, keep only the first word of the name in case the realm was typed there too.
    const char =
      nameText && server
        ? { name: nameText.split(/[\s\-–—]+/)[0], realm: server }
        : parseCharacter(nameText);
    const wclAnswer = app.fields.find((f) => /warcraft ?logs/i.test(f.name))?.value;
    const logsUrl = warcraftLogsUrl(wclAnswer, char);

    let profile = null;
    let note = null;
    if (!char) {
      note = `Couldn't read a character name and server from "${safe(applicant.characterText)}".`;
    } else {
      try {
        profile = await fetchProfile(REGION, realmSlug(char.realm), char.name);
        if (!profile) {
          note = `No Raider.IO profile found for **${safe(char.name)}-${safe(char.realm)}** (${REGION.toUpperCase()}). Check the spelling or region.`;
        }
      } catch (err) {
        console.error('[applications] Raider.IO lookup failed:', err.message);
        note = 'Raider.IO lookup failed. Check the profile manually.';
      }
    }

    await message.reply({
      embeds: [buildSummary(applicant, profile, note, logsUrl)],
      components: [buttons()],
      allowedMentions: { parse: [] },
    });
  },

  async onInteraction(interaction) {
    if (!interaction.isButton() || !interaction.customId.startsWith('app:')) return;
    const status = STATUSES[interaction.customId.split(':')[1]];
    if (!status) return;

    const allowed = interaction.member?.roles?.cache?.some((r) => REVIEWER_ROLE_IDS.includes(r.id));
    if (!allowed) {
      await interaction.reply({
        content: 'Only officers can update applications.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const embed = EmbedBuilder.from(interaction.message.embeds[0]);
    const fields = (embed.data.fields || []).filter((f) => f.name !== 'Decision');
    const now = Math.floor(Date.now() / 1000);
    embed.setFields(
      ...fields,
      { name: 'Decision', value: `${status.emoji} ${status.label} by <@${interaction.user.id}> · <t:${now}:R>` },
    );
    embed.setColor(status.color);
    await interaction.update({ embeds: [embed], allowedMentions: { parse: [] } });
    if (status !== STATUSES.accept) return;

    const name = recruitName(embed.data.title);
    let result;
    if (!name) {
      result = "Accepted, but I couldn't read a Name-Server from this application. Please create the recruit post by hand.";
    } else {
      try {
        result = await createRecruitPost(interaction.guild, name, embed, interaction.message.url, interaction.user.id);
      } catch (err) {
        console.error('[applications] Recruit post failed:', err.message);
        result = `Accepted, but I couldn't create the recruit post for **${safe(name)}** (${err.message}). Check my permissions on the forum.`;
      }
    }
    await interaction.followUp({ content: result, flags: MessageFlags.Ephemeral });
  },
};
