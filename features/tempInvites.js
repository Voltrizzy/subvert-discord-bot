// Temporary-access invites for guest raiders ("Hired Guns").
//   /tempinvite  (officers) creates a normal Discord invite that the bot remembers and prints
//                a ready-to-paste message for in-game chat. Anyone who joins through it gets
//                the Hired Gun role. After `stay_hours` the bot removes the role and kicks
//                them. If they leave first, the bot just forgets them.
//   /tempguests  (officers) lists who has temporary access, when it ends, and whether they
//                have agreed to push-to-talk yet.
//
// Push-to-talk. Discord does NOT let a bot change someone's own input-mode setting, so this
// uses the two things a bot can really do:
//   1. Agreement gate: as soon as a guest joins, the bot posts a prompt in the channel they
//      land in (no DMs). They are server-muted whenever they join voice until they click
//      "I agree to use push-to-talk".
//   2. Enforcement: the bot denies "Use Voice Activity" for the guest role on the voice
//      channels listed in PTT_VOICE_CHANNEL_IDS. Discord then requires push-to-talk there.
//
// How the bot knows which invite someone used: Discord doesn't say, so the bot compares
// each tracked invite's use count before and after a join. Only invites created by
// /tempinvite are tracked; ordinary invites are never touched.
//
// Safety rules:
//   * only officer roles can run the commands (TEMP_INVITE_ADMIN_ROLE_IDS)
//   * the granted role can't be @everyone, a bot/integration role, above the bot's own role,
//     or carry powerful permissions (admin, manage server/roles/channels, kick, ban...)
//   * at expiry, a member who has been given any other role (promoted) keeps their place:
//     only the temporary role is removed, they are NOT kicked
//   * if the bot can't tell which invite was used, it grants nothing
const fs = require('fs');
const path = require('path');
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');

const GUILD_ID = process.env.GUILD_ID;
const list = (v, fallback = '') =>
  (v || fallback).split(',').map((s) => s.trim()).filter(Boolean);

const ADMIN_ROLE_IDS = list(
  process.env.TEMP_INVITE_ADMIN_ROLE_IDS,
  '1563976978690998462,1563977666804191342',
);
// Role guests get when /tempinvite is run without choosing one (Hired Gun).
const DEFAULT_ROLE_ID = process.env.TEMP_INVITE_DEFAULT_ROLE_ID || '1570914380751708332';
// Channel new guests land in (optional; defaults to the channel /tempinvite is used in).
const INVITE_CHANNEL_ID = process.env.TEMP_INVITE_CHANNEL_ID;
// Channel for a short audit trail of joins/expiries (optional).
const LOG_CHANNEL_ID = process.env.TEMP_INVITE_LOG_CHANNEL_ID;
// Channel where the push-to-talk prompt is posted (optional; defaults to the channel the
// invite lands guests in). The guest role must be able to see it.
const WELCOME_CHANNEL_ID = process.env.TEMP_INVITE_WELCOME_CHANNEL_ID;
// Voice channels where push-to-talk is enforced for the guest role (comma-separated IDs).
const PTT_CHANNEL_IDS = list(process.env.PTT_VOICE_CHANNEL_IDS);

const STATE_FILE = path.join(__dirname, '..', 'temp-invites-state.json');
const CHECK_EVERY_MS = 60_000;

const DANGEROUS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.MentionEveryone,
];

// ---- state -----------------------------------------------------------------
// invites: { [code]: { roleId, stayHours, maxUses, requirePtt, inviteExpiresAt, createdBy } }
// members: { [userId]: { roleId, expiresAt, code, pttPending } }
let state = { invites: {}, members: {} };
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    state = { invites: s.invites || {}, members: s.members || {} };
  } catch {
    state = { invites: {}, members: {} };
  }
}
const saveState = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

// Last-seen use counts for tracked invites: code -> { uses, maxUses }
const cache = new Map();

async function logLine(client, text) {
  console.log(`[tempInvites] ${text}`);
  if (!LOG_CHANNEL_ID) return;
  try {
    const ch = await client.channels.fetch(LOG_CHANNEL_ID);
    await ch.send({ content: text });
  } catch (err) {
    console.error('[tempInvites] could not write to log channel:', err.message);
  }
}

const isOfficer = (interaction) =>
  Boolean(interaction.member?.roles?.cache?.some((r) => ADMIN_ROLE_IDS.includes(r.id)));

// ---- push-to-talk ---------------------------------------------------------
// Deny "Use Voice Activity" for the role on the configured voice channels (idempotent).
async function ensurePtt(guild, roleId) {
  const problems = [];
  for (const channelId of PTT_CHANNEL_IDS) {
    try {
      const channel = await guild.channels.fetch(channelId);
      if (!channel || !channel.isVoiceBased()) {
        problems.push(`${channelId} is not a voice channel`);
        continue;
      }
      const existing = channel.permissionOverwrites.cache.get(roleId);
      if (existing?.deny?.has(PermissionFlagsBits.UseVAD)) continue;
      await channel.permissionOverwrites.edit(
        roleId,
        { UseVAD: false },
        { reason: 'Push-to-talk required for temporary guests' },
      );
    } catch (err) {
      problems.push(`${channelId}: ${err.message}`);
    }
  }
  return problems;
}

function pttPrompt(userId) {
  return {
    content:
      '**Welcome to the Subvert raid!**\n' +
      'To keep voice chat clear for the raid, guests must use **push-to-talk**.\n' +
      "You'll stay muted in voice until you agree below. To set it up: Discord **User Settings → Voice & Video → Input Mode → Push to Talk**, then pick a key.",
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`ptt:agree:${userId}`)
          .setLabel('I agree to use push-to-talk')
          .setStyle(ButtonStyle.Success),
      ),
    ],
  };
}

// Posts the agreement prompt in a channel (never a DM), pinging only the new guest.
// Returns true if it was posted.
async function sendPttPrompt(member, client, channelId) {
  if (!channelId) return false;
  try {
    const prompt = pttPrompt(member.id);
    const ch = await client.channels.fetch(channelId);
    await ch.send({
      ...prompt,
      content: `<@${member.id}>\n${prompt.content}`,
      allowedMentions: { users: [member.id] },
    });
    return true;
  } catch (err) {
    console.error('[tempInvites] could not post the push-to-talk prompt:', err.message);
    return false;
  }
}

// ---- invite tracking ------------------------------------------------------
async function primeCache(guild) {
  try {
    const fresh = await guild.invites.fetch();
    cache.clear();
    for (const [code, inv] of fresh) {
      if (state.invites[code]) cache.set(code, { uses: inv.uses ?? 0, maxUses: inv.maxUses ?? 0 });
    }
  } catch (err) {
    console.error('[tempInvites] could not read invites (needs Manage Server):', err.message);
  }
}

// Returns the tracked invite code a new member used, or null if unknown/ambiguous.
async function detectInviteUsed(guild) {
  const fresh = await guild.invites.fetch();
  const candidates = [];
  for (const [code, seen] of cache) {
    const inv = fresh.get(code);
    if (inv) {
      if ((inv.uses ?? 0) > seen.uses) candidates.push(code);
    } else if (seen.maxUses > 0 && seen.uses + 1 >= seen.maxUses) {
      candidates.push(code); // a final-use invite is deleted by Discord when it's consumed
    }
  }
  // Refresh the cache for next time.
  for (const [code, inv] of fresh) {
    if (state.invites[code]) cache.set(code, { uses: inv.uses ?? 0, maxUses: inv.maxUses ?? 0 });
  }
  for (const code of [...cache.keys()]) if (!fresh.has(code)) cache.delete(code);
  return candidates.length === 1 ? candidates[0] : null;
}

// ---- expiry ---------------------------------------------------------------
async function processExpired(client) {
  const now = Date.now();

  // Forget invites whose link has expired and that can no longer be used.
  for (const [code, rec] of Object.entries(state.invites)) {
    if (rec.inviteExpiresAt < now - 3600_000) delete state.invites[code];
  }

  const guild = client.guilds.cache.get(GUILD_ID);
  if (!guild) return;
  for (const [userId, rec] of Object.entries(state.members)) {
    if (rec.expiresAt > now) continue;
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) {
      delete state.members[userId]; // already gone
      continue;
    }
    if (!member.roles.cache.has(rec.roleId)) {
      delete state.members[userId]; // an officer already changed their roles; leave them alone
      await logLine(client, `Temporary access ended early for <@${userId}> (role already removed). Not kicked.`);
      continue;
    }
    // Promoted? Any other non-managed role means someone vouched for them: don't kick.
    const others = member.roles.cache.filter(
      (r) => r.id !== guild.id && r.id !== rec.roleId && !r.managed,
    );
    if (others.size > 0) {
      await member.roles.remove(rec.roleId, 'Temporary access expired').catch(() => {});
      delete state.members[userId];
      await logLine(client, `Temporary role removed from <@${userId}>. They have other roles, so they were NOT kicked.`);
      continue;
    }
    try {
      await member.kick('Temporary access expired');
      await logLine(client, `Temporary access expired: kicked ${member.user.tag}.`);
    } catch (err) {
      await member.roles.remove(rec.roleId, 'Temporary access expired').catch(() => {});
      await logLine(client, `Could not kick ${member.user.tag} (${err.message}); removed the temporary role instead.`);
    }
    delete state.members[userId];
  }
  saveState();
}

// ---- command handlers -----------------------------------------------------
async function handleCreate(interaction) {
  const reply = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  if (!isOfficer(interaction)) return reply('Only officers can create temporary invites.');

  const guild = interaction.guild;
  const stayHours = interaction.options.getInteger('stay_hours', true);
  const maxUses = interaction.options.getInteger('max_uses') ?? 1;
  const inviteHours = interaction.options.getInteger('invite_expires_hours') ?? 24;
  const requirePtt = interaction.options.getBoolean('ptt') ?? true;
  const role =
    interaction.options.getRole('role') || (await guild.roles.fetch(DEFAULT_ROLE_ID).catch(() => null));
  if (!role) return reply('I could not find the default guest role. Choose a role with the `role` option.');

  const me = guild.members.me;
  const needed = [
    ['Create Invite', PermissionFlagsBits.CreateInstantInvite],
    ['Manage Roles', PermissionFlagsBits.ManageRoles],
    ['Kick Members', PermissionFlagsBits.KickMembers],
    ['Manage Server', PermissionFlagsBits.ManageGuild],
  ];
  if (requirePtt) needed.push(['Mute Members', PermissionFlagsBits.MuteMembers]);
  const missing = needed.filter(([, flag]) => !me.permissions.has(flag)).map(([name]) => name);
  if (missing.length) return reply(`I'm missing permissions: ${missing.join(', ')}.`);

  if (role.id === guild.id) return reply('That role is @everyone. Pick a specific role.');
  if (role.managed) return reply('That role belongs to a bot or integration and cannot be assigned.');
  if (role.position >= me.roles.highest.position) {
    return reply('That role is above (or equal to) my highest role, so I cannot assign it.');
  }
  if (role.permissions.any(DANGEROUS)) {
    return reply('That role has powerful permissions (admin, manage server/roles/channels, kick, ban, etc.). Temporary invites only work with low-privilege roles.');
  }

  let channel = interaction.channel;
  if (INVITE_CHANNEL_ID) channel = await guild.channels.fetch(INVITE_CHANNEL_ID).catch(() => null);
  if (!channel || typeof channel.createInvite !== 'function') {
    return reply('I cannot create an invite in that channel. Run this in a normal text channel.');
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const invite = await channel.createInvite({
    maxAge: inviteHours * 3600,
    maxUses,
    unique: true,
    temporary: false,
    reason: `Temporary invite by ${interaction.user.tag}`,
  });

  state.invites[invite.code] = {
    roleId: role.id,
    stayHours,
    maxUses,
    requirePtt,
    channelId: channel.id, // where the guest lands, so the push-to-talk prompt appears there
    inviteExpiresAt: Date.now() + inviteHours * 3600_000,
    createdBy: interaction.user.id,
  };
  cache.set(invite.code, { uses: 0, maxUses });
  saveState();

  const url = `https://discord.gg/${invite.code}`;
  const share = `Welcome! This is a Subvert Guild Raid - here is a temporary discord invite link: ${url}`;
  const lines = [
    'Copy and paste this into game chat:',
    '```',
    share,
    '```',
    `• Grants **${role.name}**, kept for **${stayHours}h** after joining, then removed and kicked`,
    `• Up to **${maxUses}** use(s); the link itself expires in **${inviteHours}h**`,
  ];
  if (requirePtt) {
    lines.push('• Guests must click "I agree to use push-to-talk" when they join, or they stay muted in voice');
    // The prompt is posted in a channel, so the guest role has to be able to see it.
    const promptChannel = WELCOME_CHANNEL_ID
      ? await guild.channels.fetch(WELCOME_CHANNEL_ID).catch(() => null)
      : channel;
    if (!promptChannel) {
      lines.push('⚠️ I could not find the welcome channel (`TEMP_INVITE_WELCOME_CHANNEL_ID`), so guests will not see the agreement prompt.');
    } else if (typeof promptChannel.permissionsFor === 'function') {
      const perms = promptChannel.permissionsFor(role);
      if (!perms || !perms.has(PermissionFlagsBits.ViewChannel)) {
        lines.push(`⚠️ **${role.name}** cannot see <#${promptChannel.id}>, where the agreement prompt is posted. Allow the role to view it, or set \`TEMP_INVITE_WELCOME_CHANNEL_ID\` to a channel it can see.`);
      }
    }
    if (PTT_CHANNEL_IDS.length === 0) {
      lines.push('⚠️ Push-to-talk is **not enforced** in any voice channel (`PTT_VOICE_CHANNEL_IDS` is not set). Guests are only muted until they agree.');
    } else {
      const problems = await ensurePtt(guild, role.id);
      if (problems.length) {
        lines.push(`⚠️ Could not enforce push-to-talk on: ${problems.join('; ')}`);
      } else {
        lines.push(`• Push-to-talk enforced in ${PTT_CHANNEL_IDS.length} voice channel(s)`);
      }
    }
  }
  await interaction.editReply({ content: lines.join('\n') });
}

async function handleList(interaction) {
  if (!isOfficer(interaction)) {
    return interaction.reply({ content: 'Only officers can see this.', flags: MessageFlags.Ephemeral });
  }
  const entries = Object.entries(state.members).sort((a, b) => a[1].expiresAt - b[1].expiresAt);
  const text = entries.length
    ? entries
        .map(
          ([id, r]) =>
            `<@${id}> · <@&${r.roleId}> · ends <t:${Math.floor(r.expiresAt / 1000)}:R>` +
            (r.pttPending ? ' · ⏳ waiting for push-to-talk agreement' : ''),
        )
        .join('\n')
        .slice(0, 1900)
    : 'Nobody currently has temporary access.';
  await interaction.reply({ content: text, flags: MessageFlags.Ephemeral });
}

// Guest clicked "I agree to use push-to-talk" (in a DM or in the welcome channel).
async function handlePttAgree(interaction, client) {
  const targetId = interaction.customId.split(':')[2];
  if (interaction.user.id !== targetId) {
    return interaction.reply({ content: 'That button is for someone else.', flags: MessageFlags.Ephemeral });
  }
  const rec = state.members[targetId];
  if (!rec || !rec.pttPending) {
    return interaction.reply({ content: "You're all set, there's nothing to agree to.", flags: MessageFlags.Ephemeral });
  }
  rec.pttPending = false;
  saveState();

  const guild = client.guilds.cache.get(GUILD_ID);
  const member = guild ? await guild.members.fetch(targetId).catch(() => null) : null;
  if (member?.voice?.channelId && member.voice.serverMute) {
    await member.voice.setMute(false, 'Agreed to push-to-talk').catch((err) =>
      console.error('[tempInvites] could not unmute:', err.message),
    );
  }
  await logLine(client, `<@${targetId}> agreed to use push-to-talk.`);
  await interaction.update({
    content: `✅ <@${targetId}> agreed to use push-to-talk. Welcome to the raid!`,
    components: [],
    allowedMentions: { parse: [] },
  });
}

module.exports = {
  name: 'tempInvites',
  automatic:
    'Guests who join through an officer-made temporary invite get the Hired Gun role, must agree to push-to-talk, and are removed when their time runs out.',

  commands: [
    new SlashCommandBuilder()
      .setName('tempinvite')
      .setDescription('Officers: create a temporary invite for guest raiders')
      .addIntegerOption((o) =>
        o
          .setName('stay_hours')
          .setDescription('Hours of access before the role is removed and they are kicked')
          .setRequired(true)
          .setMinValue(1)
          .setMaxValue(720),
      )
      .addRoleOption((o) =>
        o.setName('role').setDescription('Role guests receive (default: Hired Gun)'),
      )
      .addIntegerOption((o) =>
        o
          .setName('max_uses')
          .setDescription('How many people can use this invite (default 1)')
          .setMinValue(1)
          .setMaxValue(25),
      )
      .addIntegerOption((o) =>
        o
          .setName('invite_expires_hours')
          .setDescription('Hours until the invite link itself expires (default 24)')
          .setMinValue(1)
          .setMaxValue(168),
      )
      .addBooleanOption((o) =>
        o.setName('ptt').setDescription('Require guests to agree to push-to-talk (default: yes)'),
      ),
    new SlashCommandBuilder()
      .setName('tempguests')
      .setDescription('Officers: list members with temporary access and when it ends'),
  ],

  async onReady(client) {
    loadState();
    const guild = client.guilds.cache.get(GUILD_ID);
    if (guild) {
      await primeCache(guild);
      // Re-apply push-to-talk rules for every role used by a saved invite, plus the default.
      const roleIds = new Set([DEFAULT_ROLE_ID, ...Object.values(state.invites).map((i) => i.roleId)]);
      if (PTT_CHANNEL_IDS.length) {
        for (const roleId of roleIds) {
          const problems = await ensurePtt(guild, roleId);
          if (problems.length) console.warn(`[tempInvites] push-to-talk setup: ${problems.join('; ')}`);
        }
      }
    }
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        await processExpired(client);
      } catch (err) {
        console.error('[tempInvites] expiry check failed:', err.message);
      } finally {
        running = false;
      }
    };
    tick();
    setInterval(tick, CHECK_EVERY_MS);
    console.log('[tempInvites] Watching temporary invites.');
  },

  async onInteraction(interaction, client) {
    try {
      if (interaction.isButton() && interaction.customId.startsWith('ptt:agree:')) {
        return await handlePttAgree(interaction, client);
      }
      if (!interaction.isChatInputCommand() || !interaction.guild) return;
      if (interaction.commandName === 'tempinvite') await handleCreate(interaction);
      else if (interaction.commandName === 'tempguests') await handleList(interaction);
    } catch (err) {
      console.error('[tempInvites] interaction failed:', err);
      const msg = 'Something went wrong. Check my permissions and try again.';
      try {
        if (interaction.deferred || interaction.replied) {
          await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral });
        } else {
          await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        }
      } catch {
        /* nothing more we can do */
      }
    }
  },

  async onMemberJoin(member, client) {
    if (member.user.bot || cache.size === 0) return;
    let code;
    try {
      code = await detectInviteUsed(member.guild);
    } catch (err) {
      console.error('[tempInvites] could not check invites:', err.message);
      return;
    }
    if (!code) return; // not one of ours, or ambiguous: grant nothing
    const rec = state.invites[code];
    if (!rec) return;
    try {
      await member.roles.add(rec.roleId, `Joined via temporary invite ${code}`);
    } catch (err) {
      await logLine(client, `Could not give the temporary role to ${member.user.tag}: ${err.message}`);
      return;
    }
    const expiresAt = Date.now() + rec.stayHours * 3600_000;
    state.members[member.id] = { roleId: rec.roleId, expiresAt, code, pttPending: Boolean(rec.requirePtt) };
    saveState();
    await logLine(
      client,
      `${member.user.tag} joined with temporary invite ${code}: <@&${rec.roleId}> until <t:${Math.floor(expiresAt / 1000)}:f>.`,
    );
    if (rec.requirePtt) {
      const posted = await sendPttPrompt(member, client, WELCOME_CHANNEL_ID || rec.channelId);
      if (!posted) {
        await logLine(
          client,
          `Could not post the push-to-talk prompt for ${member.user.tag}. They stay muted in voice until an officer unmutes them.`,
        );
      }
    }
  },

  async onMemberLeave(member, client) {
    if (!state.members[member.id]) return;
    delete state.members[member.id];
    saveState();
    await logLine(client, `${member.user?.tag ?? member.id} left; temporary access record cleared.`);
  },

  // A guest who hasn't agreed to push-to-talk is server-muted when they join a voice channel.
  // (Only on joining/switching, so an officer can still manually unmute someone.)
  async onVoiceStateUpdate(oldState, newState) {
    const rec = state.members[newState.id];
    if (!rec?.pttPending || !newState.channelId) return;
    if (oldState.channelId === newState.channelId) return;
    try {
      await newState.setMute(true, 'Guest has not agreed to push-to-talk yet');
    } catch (err) {
      console.error('[tempInvites] could not mute guest:', err.message);
    }
  },
};
