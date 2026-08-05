const {
  Events,
  PermissionFlagsBits,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ChannelType,
  AttachmentBuilder,
  MessageFlags,
} = require('discord.js');
const {
  getEvent, saveEvent, saveScheduledEvent,
  saveAutopostRoster, listAutopostRosters, deleteAutopostRoster, getAutopostRoster, updateAutopostRoster,
  getGuildSettings, setGuildSettings, resetGuildSettings, resetEverythingForGuild, setRestartFlag,
  getUserStats, clearUserStats,
  getReactionApproval, updateReactionApproval,
  getGiveaway, listGiveaways, deleteGiveaway, updateGiveaway,
} = require('../utils/db');
const { buildRosterEmbed, buildRosterButtons } = require('../utils/rosterBuilder');
const { joinRoster, leaveRoster, toggleLock, recordLockAttendance } = require('../utils/rosterActions');
const { buildStatsEmbed } = require('../utils/statsBuilder');
const {
  buildPanelPayload, buildResetConfirmEmbed, buildResetConfirmComponents,
  buildRestartConfirmEmbed, buildRestartConfirmComponents,
  buildPowerOptionsEmbed, buildPowerOptionsComponents,
  buildAutopostSettingsEmbed, buildAutopostSettingsComponents,
  buildAutopostDetailEmbed, buildAutopostDetailComponents,
  buildAutopostResetConfirmEmbed, buildAutopostResetConfirmComponents,
  buildAutopostChannelStepEmbed, buildAutopostChannelStepComponents,
  buildAutopostScheduleTypeStepEmbed, buildAutopostScheduleTypeStepComponents,
  buildAutopostHourStepEmbed, buildAutopostHourStepComponents,
  buildRoleRequestSettingsEmbed, buildRoleRequestSettingsComponents, buildTicketSettingsEmbed,
  buildTicketSettingsComponents, buildUpcomingBoardSettingsEmbed, buildUpcomingBoardSettingsComponents,
  buildAutoReactSettingsEmbed, buildAutoReactSettingsComponents,
  buildAutoReactRuleDetailEmbed, buildAutoReactRuleDetailComponents,
  buildAutoReactTriggerStepEmbed, buildAutoReactTriggerStepComponents,
  buildAutoReactMatchModeStepEmbed, buildAutoReactMatchModeStepComponents,
  buildAutoReactChannelStepEmbed, buildAutoReactChannelStepComponents,
  buildAutoReactRemoveConfirmEmbed, buildAutoReactRemoveConfirmComponents,
  buildTempVcSettingsEmbed, buildTempVcSettingsComponents,
  buildPanelPage2Payload,
  buildReactionApprovalSettingsEmbed, buildReactionApprovalSettingsComponents,
  buildStatsPanelPickerEmbed, buildStatsPanelPickerComponents,
  buildStatsPanelDetailComponents,
  buildStatsPanelClearConfirmEmbed, buildStatsPanelClearConfirmComponents,
  buildGiveawaySettingsEmbed, buildGiveawaySettingsComponents,
  buildGiveawayDetailEmbed, buildGiveawayDetailComponents,
  buildGiveawayDeleteConfirmEmbed, buildGiveawayDeleteConfirmComponents,
  buildGiveawayChannelStepEmbed, buildGiveawayChannelStepComponents,
  buildGiveawayTemplateEmbed, buildGiveawayTemplateComponents,
} = require('../utils/panelBuilder');
const { buildGiveawayEmbed, buildGiveawayButtons } = require('../utils/giveawayBuilder');
const { createAndPostGiveaway, finalizeGiveaway, rerollGiveaway, syncGiveawayMessage } = require('../utils/giveawayManager');
const { castVote, finalizePoll } = require('../utils/pollManager');
const { buildPollEmbed, buildPollComponents } = require('../utils/pollBuilder');
const { parseDuration, formatDuration } = require('../utils/duration');
const giveawayWizardStore = require('../utils/giveawayWizardStore');
const autoReactStore = require('../utils/autoReactStore');
const autoReactWizardStore = require('../utils/autoReactWizardStore');
const autopostWizardStore = require('../utils/autopostWizardStore');
const { parseEmojiList, describeRule } = require('../utils/autoReactMatcher');
const tempVcStore = require('../utils/tempVcStore');

// Trigger types that need the keywords field in the wizard's final popup.
const AUTOREACT_KEYWORD_TRIGGERS = new Set(['keyword', 'image_keyword']);

// True when the button/select being handled lives on the V2 dashboard
// message (Page 1 / Page 2, built by buildPanelPayload/buildPanelPage2Payload
// in panelBuilder.js). Discord's IS_COMPONENTS_V2 flag is permanent once set
// on a message — it can never be added or removed via edit — so any
// sub-panel reached from the V2 dashboard has to open as a brand-new
// ephemeral reply instead of an in-place update. Some customIds (e.g.
// 'panel:autopostSettings', 'panel:page2', 'panel:powerOptions') are shared
// between "open from the dashboard" and "navigate back within a sub-panel's
// own classic-embed flow" — this check is how those two cases are told apart
// without touching panelBuilder.js's customIds at all.
function isOnV2DashboardMessage(interaction) {
  return interaction.message?.flags?.has(MessageFlags.IsComponentsV2) === true;
}

// The wizard's last step is a short popup (modal) for emoji(s) and, if the
// trigger needs it, keywords - trigger type and match mode can't live in a
// modal since Discord modals only support text fields, not dropdowns.
function buildAutoReactWizardModal(session) {
  const modal = new ModalBuilder()
    .setCustomId('panel:autoReactWizardModal')
    .setTitle(session.editingId ? 'Edit Auto-React Rule' : 'Add Auto-React Rule');

  const emojiInput = new TextInputBuilder()
    .setCustomId('emojis')
    .setLabel('Emoji(s) to react with')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('👍 ❤️ (space or comma separated)')
    .setValue(session.emojisRaw || '')
    .setRequired(true);
  const rows = [new ActionRowBuilder().addComponents(emojiInput)];

  if (AUTOREACT_KEYWORD_TRIGGERS.has(session.trigger)) {
    const keywordsInput = new TextInputBuilder()
      .setCustomId('keywords')
      .setLabel('Keywords/patterns (comma separated)')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('* = anything, % = date/time, ^ = time HH:MM')
      .setValue(session.keywordsRaw || '')
      .setRequired(true);
    rows.push(new ActionRowBuilder().addComponents(keywordsInput));
  }

  modal.addComponents(...rows);
  return modal;
}

// The autopost wizard's last step is a short popup (modal) for the text
// fields - channel/hour/minute were already picked via select menus in the
// prior steps, since Discord modals only support text fields.
function buildAutopostWizardModal(session) {
  const modal = new ModalBuilder()
    .setCustomId('panel:autopostWizardModal')
    .setTitle(session.editingToken ? 'Edit Autopost' : 'Add Autopost');

  const titleInput = new TextInputBuilder()
    .setCustomId('title')
    .setLabel('Roster title')
    .setStyle(TextInputStyle.Short)
    .setValue(session.titleRaw || '')
    .setRequired(true);

  const descriptionInput = new TextInputBuilder()
    .setCustomId('description')
    .setLabel('Description (optional)')
    .setStyle(TextInputStyle.Paragraph)
    .setValue(session.descriptionRaw || '')
    .setRequired(false);

  const categorySlotsInput = new TextInputBuilder()
    .setCustomId('categorySlots')
    .setLabel('Category, Main slots, Sub slots')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Informal, 10, 2')
    .setValue(session.categorySlotsRaw || '')
    .setRequired(true);

  const minuteLockInput = new TextInputBuilder()
    .setCustomId('minuteLock')
    .setLabel('Minute (0-59), Lock-after mins (optional)')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(session.scheduleType === 'hourly' ? '20  (posts at xx:20 every hour)' : '20, 15')
    .setValue(session.minuteLockRaw || '')
    .setRequired(true);

  const thumbnailInput = new TextInputBuilder()
    .setCustomId('thumbnail')
    .setLabel('Thumbnail/Image URL (optional)')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('https://...')
    .setValue(session.thumbnailRaw || '')
    .setRequired(false);

  modal.addComponents(
    new ActionRowBuilder().addComponents(titleInput),
    new ActionRowBuilder().addComponents(descriptionInput),
    new ActionRowBuilder().addComponents(categorySlotsInput),
    new ActionRowBuilder().addComponents(minuteLockInput),
    new ActionRowBuilder().addComponents(thumbnailInput),
  );
  return modal;
}
const { refreshUpcomingBoard } = require('../utils/upcomingBoard');
const { buildWarningsListEmbed, buildRefreshRow } = require('../commands/moderation/warnings');
const { handleEmbedInteraction } = require('../utils/embedInteractionHandler');
const embedSessionStore = require('../utils/embedSessionStore');
const { buildEmbedFromDraft: buildEmbedPreview, buildPanelComponents: buildEmbedPanelComponents } = require('../utils/embedBuilder');
const { handleManualReactInteraction } = require('../utils/manualReactHandler');
const { getBotConfig, setBotConfig } = require('../utils/botConfigStore');
const { buildBotConfigPayload } = require('../utils/botConfigBuilder');

// discord.js ActivityType enum values (avoids importing ActivityType just for
// this lookup) - used when applying the saved activityType to setPresence().
const BOTCONFIG_ACTIVITY_TYPE_MAP = {
  Playing: 0,
  Listening: 2,
  Watching: 3,
  Custom: 4,
  Competing: 5,
};

// Pushes the current botConfig.json values to Discord via setPresence().
// Called after every status/activity change so the bot's live presence
// always matches what's saved - also reused by ready.js on startup/reconnect
// if that file is wired up to call it (see README note).
function applyBotPresence(client, config) {
  const presence = { status: config.status || 'online', activities: [] };
  if (config.activityType && config.activityText) {
    const type = BOTCONFIG_ACTIVITY_TYPE_MAP[config.activityType] ?? 0;
    presence.activities = [{ name: config.activityText, type }];
  }
  client.user.setPresence(presence);
}

// If the requested time is less than this far in the future, just post immediately
// instead of scheduling — avoids a pointless near-instant "wait" for a few seconds.
const IMMEDIATE_THRESHOLD_MS = 15 * 1000;

// ---------- Role request config ----------
// Channel where Approve/Reject requests are reviewed by admins/HC.
const ROLE_REQUEST_LOG_CHANNEL_ID = '1529951343387607170';
// Role handed out automatically when a request is approved.
const ROLE_REQUEST_APPROVE_ROLE_ID = '1529953052331737319';

// Returns the review/log channel for role requests: whatever admins set via
// /panel > Role Request Settings, falling back to the hardcoded default above
// if they've never touched it.
function getRoleRequestLogChannelId(guildId) {
  const settings = getGuildSettings(guildId);
  return settings.roleRequestLogChannelId || ROLE_REQUEST_LOG_CHANNEL_ID;
}

// Same idea, for the role granted on approval.
function getRoleRequestApproveRoleId(guildId) {
  const settings = getGuildSettings(guildId);
  return settings.roleRequestApproveRoleId || ROLE_REQUEST_APPROVE_ROLE_ID;
}

// ---------- Ticket system config ----------
// Category new ticket channels get created under.
const TICKET_CATEGORY_ID = '1517193164967116802';
// Role that can see/reply to every ticket, in addition to the person who opened it.
const TICKET_STAFF_ROLE_ID = '1529962859914858577';

// Returns the ticket category: whatever's set via /panel > Ticket Settings,
// falling back to the hardcoded default if admins haven't touched it.
function getTicketCategoryId(guildId) {
  const settings = getGuildSettings(guildId);
  return settings.ticketCategoryId || TICKET_CATEGORY_ID;
}

// Same idea, for the staff role that can see tickets.
function getTicketStaffRoleId(guildId) {
  const settings = getGuildSettings(guildId);
  return settings.ticketStaffRoleId || TICKET_STAFF_ROLE_ID;
}

// Pages through every message in a ticket channel (oldest first) and returns
// a plain-text transcript as a Buffer, ready to attach to a message.
async function buildTicketTranscript(channel) {
  const allMessages = [];
  let lastId;

  // Discord only returns 100 messages per call, so keep paging backwards
  // (using `before`) until there's nothing left to fetch.
  while (true) {
    const options = { limit: 100 };
    if (lastId) options.before = lastId;
    const batch = await channel.messages.fetch(options);
    if (batch.size === 0) break;
    allMessages.push(...batch.values());
    lastId = batch.last().id;
    if (batch.size < 100) break;
  }

  allMessages.reverse(); // oldest -> newest, readable order

  const lines = allMessages.map((m) => {
    const time = new Date(m.createdTimestamp).toISOString();
    const attachmentUrls = m.attachments.size ? ` [attachments: ${[...m.attachments.values()].map((a) => a.url).join(', ')}]` : '';
    const content = m.content || (m.embeds.length ? '[embed]' : '');
    return `[${time}] ${m.author.tag}: ${content}${attachmentUrls}`;
  });

  return Buffer.from(lines.length ? lines.join('\n') : 'No messages were sent in this ticket.', 'utf8');
}

// Returns true if the member is allowed to Approve/Reject role requests.
// Uses the mod roles configured in /panel if any are set; otherwise falls
// back to requiring Manage Roles so this never accidentally opens up to everyone.
function canReviewRoleRequests(interaction) {
  const settings = getGuildSettings(interaction.guild.id);
  const modRoleIds = settings.modRoleIds || [];
  if (modRoleIds.length > 0) {
    return interaction.member.roles.cache.some((role) => modRoleIds.includes(role.id));
  }
  return interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles);
}

// Same permission model as role requests (configured Mod Roles, falling back
// to Manage Roles) - reused for approving/rejecting Reaction Approval requests.
function canReviewReactionApprovals(interaction) {
  return canReviewRoleRequests(interaction);
}

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction) {
    // ---------- Maintenance mode gate ----------
    // While a guild has botEnabled: false (toggled via /panel > Power), block
    // every interaction except /panel itself and anything already inside the
    // panel (customIds starting with "panel:"), so an admin can always get
    // back in to turn it on again. Runs before everything else on purpose.
    if (interaction.guild) {
      const maintenanceSettings = getGuildSettings(interaction.guild.id);
      if (maintenanceSettings.botEnabled === false) {
        const commandName = interaction.commandName; // present on chat-input, context-menu, and autocomplete interactions
        const isPanelCommand = commandName === 'panel';
        const isPanelComponent = typeof interaction.customId === 'string' && interaction.customId.startsWith('panel:');

        if (!isPanelCommand && !isPanelComponent) {
          if (interaction.isAutocomplete()) {
            return interaction.respond([]).catch(() => null);
          }
          if (interaction.isRepliable()) {
            await interaction.reply({
              content: '🔧 This bot is currently turned off for maintenance in this server. An admin can turn it back on via `/panel` → Power.',
              ephemeral: true,
            }).catch(() => null);
          }
          return;
        }
      }
    }

    // ---------- Slash commands & context menu commands ----------
    if (interaction.isChatInputCommand() || interaction.isContextMenuCommand()) {
      const command = interaction.client.commands.get(interaction.commandName);
      if (!command) return;
      try {
        await command.execute(interaction);
      } catch (err) {
        console.error(`Error running /${interaction.commandName}:`, err);
        const payload = { content: 'Something went wrong running that command.', ephemeral: true };
        if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => null);
        else await interaction.reply(payload).catch(() => null);
      }
      return;
    }

    // ---------- Slash command autocomplete ----------
    if (interaction.isAutocomplete()) {
      const command = interaction.client.commands.get(interaction.commandName);
      if (!command?.autocomplete) return;
      try {
        await command.autocomplete(interaction);
      } catch (err) {
        console.error(`Error running autocomplete for /${interaction.commandName}:`, err);
      }
      return;
    }

    // ---------- Upcoming board: public "Refresh" button on the posted board message ----------
    if (interaction.isButton() && interaction.customId === 'upcomingBoard:refresh') {
      await interaction.deferUpdate().catch(() => null);
      await refreshUpcomingBoard(interaction.client, interaction.guild.id).catch((err) => console.error('[upcomingBoard] manual refresh failed:', err));
      return;
    }

    // ---------- Giveaways: public "Enter" button on a posted giveaway ----------
    if (interaction.isButton() && interaction.customId.startsWith('giveaway:enter:')) {
      const token = interaction.customId.split(':')[2];
      const giveaway = getGiveaway(token);

      if (!giveaway || giveaway.status !== 'active') {
        return interaction.reply({ content: '⏰ This giveaway has already ended.', flags: MessageFlags.Ephemeral }).catch(() => null);
      }

      if (giveaway.entries.includes(interaction.user.id)) {
        return interaction.reply({ content: "✅ You're already entered in this giveaway. Good luck!", flags: MessageFlags.Ephemeral }).catch(() => null);
      }

      const updated = updateGiveaway(token, { entries: [...giveaway.entries, interaction.user.id] });
      const settings = getGuildSettings(interaction.guild.id);
      await interaction.message.edit({
        embeds: [buildGiveawayEmbed(updated, settings, interaction.guild)],
        components: buildGiveawayButtons(updated, settings),
      }).catch(() => null);

      return interaction.reply({ content: `🎉 You're entered for **${updated.prize}**! Good luck.`, flags: MessageFlags.Ephemeral }).catch(() => null);
    }

    // ---------- Polls: public vote select menu on a posted poll ----------
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('poll:vote:')) {
      const token = interaction.customId.split(':')[2];
      const { poll, error } = castVote(token, interaction.user.id, interaction.values);

      if (error === 'not_found') {
        return interaction.reply({ content: '❌ This poll no longer exists.', flags: MessageFlags.Ephemeral }).catch(() => null);
      }
      if (error === 'ended') {
        return interaction.reply({ content: '⏰ This poll has already ended.', flags: MessageFlags.Ephemeral }).catch(() => null);
      }
      if (error === 'invalid_option') {
        return interaction.reply({ content: '❌ That option is no longer valid.', flags: MessageFlags.Ephemeral }).catch(() => null);
      }

      return interaction.update({
        embeds: [buildPollEmbed(poll)],
        components: buildPollComponents(poll),
      }).catch(() => null);
    }

    // ---------- Polls: "End Poll" button on a posted poll ----------
    // Not gated by the /poll command's default member permissions, since
    // this is a separate interaction on an already-posted public message —
    // anyone can see and click it, so the permission check has to happen
    // here explicitly, not just at the slash-command level.
    if (interaction.isButton() && interaction.customId.startsWith('poll:endNow:')) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
        return interaction.reply({ content: "❌ You need the **Manage Messages** permission to end this poll.", flags: MessageFlags.Ephemeral }).catch(() => null);
      }

      const token = interaction.customId.split(':')[2];
      const updated = await finalizePoll(interaction.client, token);
      if (!updated) {
        return interaction.reply({ content: '❌ This poll no longer exists.', flags: MessageFlags.Ephemeral }).catch(() => null);
      }

      return interaction.update({
        embeds: [buildPollEmbed(updated)],
        components: buildPollComponents(updated),
      }).catch(() => null);
    }

    // ---------- Embed builder: panel select menus / modals / buttons,
    // and role-toggle buttons on already-sent embeds ----------
    if (await handleEmbedInteraction(interaction)) return;

    // ---------- "React to Message" context menu: emoji modal submit ----------
    if (await handleManualReactInteraction(interaction)) return;

    // ---------- Modal submit: creating an event panel ----------
    if (interaction.isModalSubmit() && interaction.customId.startsWith('eventCreate:')) {
      const token = interaction.customId.split(':')[1];
      const pending = interaction.client.pendingEventCreations?.get(token);
      interaction.client.pendingEventCreations?.delete(token);

      if (!pending) {
        return interaction.reply({ content: 'That creation session expired — please run /event create again.', ephemeral: true });
      }

      const channel = await interaction.guild.channels.fetch(pending.channelId).catch(() => null);
      if (!channel) return interaction.reply({ content: 'That channel no longer exists.', ephemeral: true });

      const title = interaction.fields.getTextInputValue('title');
      const description = interaction.fields.getTextInputValue('description') || '';
      const category = interaction.fields.getTextInputValue('category').trim();

      const [mainRaw, subRaw] = interaction.fields.getTextInputValue('slots').split(',').map((s) => s.trim());
      const mainSlots = Math.max(1, parseInt(mainRaw, 10) || 10);
      const subSlots = Math.max(0, parseInt(subRaw, 10) || 0);

      const lockAfterRaw = interaction.fields.getTextInputValue('lockAfter').trim();
      const lockAfterOverride = lockAfterRaw === '' ? null : Math.max(0, parseInt(lockAfterRaw, 10) || 0);

      const thumbnail = pending.thumbnail || null;
      const scheduledFor = pending.scheduledFor || null;

      // Per-event override typed into the "Auto-lock after" box, falling back to
      // the server default set via /roster-lock-time. 0 means auto-lock is off.
      const guildSettings = getGuildSettings(interaction.guild.id);
      const lockAfterMinutes = lockAfterOverride ?? guildSettings.rosterAutoLockMinutes ?? 15;

      const event = {
        guildId: interaction.guild.id,
        channelId: channel.id,
        hostId: interaction.user.id,
        hostTag: interaction.user.tag,
        title,
        description,
        category,
        thumbnail,
        scheduledFor,
        lockAfterMinutes,
        autoLockTriggered: false,
        mainSlots,
        subSlots,
        main: new Array(mainSlots).fill(null),
        subs: new Array(subSlots).fill(null),
        attendedRecorded: [], // userIds already credited with attendance for this panel
        locked: false,
        createdAt: Date.now(),
        editedAt: Date.now(),
      };

      // If a future time was given, hold the panel and let utils/scheduler.js post it
      // automatically once that time arrives — instead of posting it right now.
      if (scheduledFor && scheduledFor > Date.now() + IMMEDIATE_THRESHOLD_MS) {
        const scheduleToken = `sched-${Date.now()}-${interaction.user.id}`;
        saveScheduledEvent(scheduleToken, event);
        const unix = Math.floor(scheduledFor / 1000);
        return interaction.reply({
          content: `Panel scheduled — it will be posted automatically in ${channel} at <t:${unix}:F> (<t:${unix}:R>).`,
          ephemeral: true,
        });
      }

      // Send with NO buttons yet — the real message ID isn't known until after this
      // send resolves, so there's no window where a clickable-but-wrong-ID button exists.
      try {
        const message = await channel.send({
          embeds: [buildRosterEmbed(event, interaction.guild)],
        });

        saveEvent(message.id, event);
        await message.edit({ components: buildRosterButtons(message.id, false) });

        return interaction.reply({ content: `Event panel created in ${channel}.`, ephemeral: true });
      } catch (err) {
        console.error('[event create] Failed to post panel or attach buttons:', err);
        const payload = { content: `Something went wrong creating the panel: \`${err.message}\`. Check the bot console for details.`, ephemeral: true };
        if (interaction.replied || interaction.deferred) return interaction.followUp(payload).catch(() => null);
        return interaction.reply(payload).catch(() => null);
      }
    }

    // ---------- Modal submit: setting up a recurring daily roster ----------
    if (interaction.isModalSubmit() && interaction.customId.startsWith('eventAutopostCreate:')) {
      const token = interaction.customId.split(':')[1];
      const pending = interaction.client.pendingAutopostCreations?.get(token);
      interaction.client.pendingAutopostCreations?.delete(token);

      if (!pending) {
        return interaction.reply({ content: 'That setup session expired — please run /event autopost create again.', ephemeral: true });
      }

      const channel = await interaction.guild.channels.fetch(pending.channelId).catch(() => null);
      if (!channel) return interaction.reply({ content: 'That channel no longer exists.', ephemeral: true });

      const title = interaction.fields.getTextInputValue('title');
      const description = interaction.fields.getTextInputValue('description') || '';
      const category = interaction.fields.getTextInputValue('category').trim();

      const [mainRaw, subRaw] = interaction.fields.getTextInputValue('slots').split(',').map((s) => s.trim());
      const mainSlots = Math.max(1, parseInt(mainRaw, 10) || 10);
      const subSlots = Math.max(0, parseInt(subRaw, 10) || 0);

      const lockAfterRaw = interaction.fields.getTextInputValue('lockAfter').trim();
      const lockAfterOverride = lockAfterRaw === '' ? null : Math.max(0, parseInt(lockAfterRaw, 10) || 0);

      // Per-roster override typed into the "Auto-lock after" box, falling back to
      // the server default set via /roster-lock-time. Stored here so every future
      // daily post the scheduler creates from this config inherits the same value.
      const guildSettings = getGuildSettings(interaction.guild.id);
      const lockAfterMinutes = lockAfterOverride ?? guildSettings.rosterAutoLockMinutes ?? 15;

      const autopostToken = `autopost-${Date.now()}-${interaction.user.id}`;
      saveAutopostRoster(autopostToken, {
        guildId: interaction.guild.id,
        channelId: channel.id,
        hostId: interaction.user.id,
        hostTag: interaction.user.tag,
        title,
        description,
        category,
        thumbnail: pending.thumbnail || null,
        mainSlots,
        subSlots,
        hour: pending.hour,
        minute: pending.minute,
        lockAfterMinutes,
        lastPostedDate: null, // set once the scheduler posts it the first time
      });

      // New roster was just added — update the board now instead of waiting
      // for the next periodic refresh, so it reflects reality immediately.
      await refreshUpcomingBoard(interaction.client, interaction.guild.id).catch(() => null);

      const time = `${String(pending.hour).padStart(2, '0')}:${String(pending.minute).padStart(2, '0')}`;
      return interaction.reply({
        content: `Set up! A fresh "${title}" roster will be posted in ${channel} every day at ${time} London time.`,
        ephemeral: true,
      });
    }

    // ---------- Buttons: join / leave / lock ----------
    if (interaction.isButton() && interaction.customId.startsWith('roster:')) {
      const [, action, eventId] = interaction.customId.split(':');
      const event = getEvent(eventId);

      if (!event) {
        return interaction.reply({ content: 'This event panel no longer exists.', ephemeral: true });
      }
      event.attendedRecorded ??= []; // backward-compat for panels created before stats tracking existed

      if (action === 'join') {
        if (event.locked) return interaction.reply({ content: 'This roster is currently locked.', ephemeral: true });
        const { result } = joinRoster(event, interaction.user.id);
        const messages = {
          'joined-main': 'You joined the main roster! ✅',
          'joined-sub': 'Main roster is full — you were added as a sub. 🪑',
          'already-in': 'You are already on this roster.',
          full: 'This roster is completely full.',
        };
        if (result === 'joined-main' || result === 'joined-sub') {
          // Attendance is no longer credited here — only at lock time (see the
          // 'lock' branch and scheduler.js's auto-lock sweep), once via
          // recordLockAttendance. That way someone who joins and leaves before
          // the roster locks never gets credit for the event.
          event.editedAt = Date.now();
          saveEvent(eventId, event);
          await interaction.update({ embeds: [buildRosterEmbed(event, interaction.guild)], components: buildRosterButtons(eventId, event.locked) });
          return interaction.followUp({ content: messages[result], ephemeral: true });
        }
        return interaction.reply({ content: messages[result], ephemeral: true });
      }

      if (action === 'leave') {
        if (event.locked) return interaction.reply({ content: 'This roster is locked — leaving is disabled.', ephemeral: true });
        const { result, promotedUserId } = leaveRoster(event, interaction.user.id);
        if (result === 'not-in') {
          return interaction.reply({ content: 'You are not on this roster.', ephemeral: true });
        }
        // promotedUserId (a sub bumped into the opened main slot) is not
        // credited here — only if they're still in a main slot when the
        // roster locks.
        event.editedAt = Date.now();
        saveEvent(eventId, event);
        await interaction.update({ embeds: [buildRosterEmbed(event, interaction.guild)], components: buildRosterButtons(eventId, event.locked) });
        return interaction.followUp({ content: 'You left the roster.', ephemeral: true });
      }

      if (action === 'lock') {
        const isHost = interaction.user.id === event.hostId;
        const isMod = interaction.memberPermissions?.has(PermissionFlagsBits.ManageEvents);
        if (!isHost && !isMod) {
          return interaction.reply({ content: 'Only the host or an event manager can lock/unlock this roster.', ephemeral: true });
        }
        toggleLock(event);
        if (event.locked) recordLockAttendance(event); // credit anyone still in a main slot right now
        event.editedAt = Date.now();
        saveEvent(eventId, event);
        await interaction.update({ embeds: [buildRosterEmbed(event, interaction.guild)], components: buildRosterButtons(eventId, event.locked) });
        return;
      }
    }

    // ---------- Role request: button opens the request modal ----------
    if (interaction.isButton() && interaction.customId === 'rolerequest:open') {
      const modal = new ModalBuilder().setCustomId('rolerequest:submit').setTitle('Request Role');

      const idInput = new TextInputBuilder()
        .setCustomId('charId')
        .setLabel('ID')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const nameInput = new TextInputBuilder()
        .setCustomId('charName')
        .setLabel('Name')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const rankInput = new TextInputBuilder()
        .setCustomId('rank')
        .setLabel('Rank')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const montagesInput = new TextInputBuilder()
        .setCustomId('montages')
        .setLabel('Montages (write null if none)')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const screenshotInput = new TextInputBuilder()
        .setCustomId('screenshot')
        .setLabel('Screenshot link (of you being in family)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Paste an image link (imgur, Discord CDN, etc.)')
        .setRequired(true);

      modal.addComponents(
        new ActionRowBuilder().addComponents(idInput),
        new ActionRowBuilder().addComponents(nameInput),
        new ActionRowBuilder().addComponents(rankInput),
        new ActionRowBuilder().addComponents(montagesInput),
        new ActionRowBuilder().addComponents(screenshotInput),
      );

      return interaction.showModal(modal);
    }

    // ---------- Role request: modal submit -> post to log channel for review ----------
    if (interaction.isModalSubmit() && interaction.customId === 'rolerequest:submit') {
      const charId = interaction.fields.getTextInputValue('charId');
      const charName = interaction.fields.getTextInputValue('charName');
      const rank = interaction.fields.getTextInputValue('rank');
      const montages = interaction.fields.getTextInputValue('montages');
      const screenshot = interaction.fields.getTextInputValue('screenshot');

      const logChannel = await interaction.guild.channels.fetch(getRoleRequestLogChannelId(interaction.guild.id)).catch(() => null);
      if (!logChannel) {
        return interaction.reply({ content: 'Could not reach the review channel — please tell an admin.', ephemeral: true });
      }

      const embed = new EmbedBuilder()
        .setTitle('New Role Request')
        .setColor(0x5865f2)
        .addFields(
          { name: 'Requested by', value: `${interaction.user} (${interaction.user.tag})`, inline: false },
          { name: 'ID', value: charId, inline: true },
          { name: 'Name', value: charName, inline: true },
          { name: 'Rank', value: rank, inline: true },
          { name: 'Montages', value: montages, inline: false },
          { name: 'Screenshot', value: screenshot, inline: false },
        )
        .setFooter({ text: `User ID: ${interaction.user.id}` })
        .setTimestamp();

      // Best-effort: if the link looks like a direct image, show it inline.
      if (/^https?:\/\/.+\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(screenshot.trim())) {
        embed.setImage(screenshot.trim());
      }

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`rolerequest:approve:${interaction.user.id}`)
          .setLabel('Approve')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`rolerequest:reject:${interaction.user.id}`)
          .setLabel('Reject')
          .setStyle(ButtonStyle.Danger),
      );

      await logChannel.send({ embeds: [embed], components: [row] });

      return interaction.reply({ content: 'Your role request has been sent for review. You will be given the role once approved.', ephemeral: true });
    }

    // ---------- Role request: admin/HC clicks Approve or Reject ----------
    if (interaction.isButton() && (interaction.customId.startsWith('rolerequest:approve:') || interaction.customId.startsWith('rolerequest:reject:'))) {
      const [, action, requesterId] = interaction.customId.split(':');

      if (!canReviewRoleRequests(interaction)) {
        return interaction.reply({ content: 'You do not have permission to review role requests.', ephemeral: true });
      }

      const originalEmbed = interaction.message.embeds[0];
      const updatedEmbed = EmbedBuilder.from(originalEmbed);

      if (action === 'approve') {
        const member = await interaction.guild.members.fetch(requesterId).catch(() => null);
        if (!member) {
          return interaction.reply({ content: 'That user is no longer in the server.', ephemeral: true });
        }

        const roleId = getRoleRequestApproveRoleId(interaction.guild.id);
        let roleAddError = null;
        try {
          await member.roles.add(roleId);
        } catch (err) {
          roleAddError = err;
          console.error(`[rolerequest] Failed to add role ${roleId} to ${member.id} in guild ${interaction.guild.id}:`, err);
        }

        if (roleAddError) {
          updatedEmbed.setColor(0xed4245).setTitle('Role Request — Approved (⚠️ role NOT given)');
          updatedEmbed.addFields(
            { name: 'Approved by', value: `${interaction.user}`, inline: false },
            {
              name: '⚠️ Role Assignment Failed',
              value: `Could not give <@&${roleId}> to ${member}. Most likely cause: the bot's role isn't positioned **above** <@&${roleId}> in Server Settings → Roles, or the bot is missing **Manage Roles** permission.\n\`${roleAddError.message || roleAddError}\``,
              inline: false,
            },
          );
        } else {
          updatedEmbed.setColor(0x57f287).setTitle('Role Request — Approved');
          updatedEmbed.addFields({ name: 'Approved by', value: `${interaction.user}`, inline: false });
        }

        await member.send('Your role request was approved! 🎉').catch(() => null);
      } else {
        updatedEmbed.setColor(0xed4245).setTitle('Role Request — Rejected');
        updatedEmbed.addFields({ name: 'Rejected by', value: `${interaction.user}`, inline: false });
        const member = await interaction.guild.members.fetch(requesterId).catch(() => null);
        await member?.send('Your role request was rejected.').catch(() => null);
      }

      const disabledRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('rolerequest:approve:done').setLabel('Approve').setStyle(ButtonStyle.Success).setDisabled(true),
        new ButtonBuilder().setCustomId('rolerequest:reject:done').setLabel('Reject').setStyle(ButtonStyle.Danger).setDisabled(true),
      );

      await interaction.update({ embeds: [updatedEmbed], components: [disabledRow] });
      return;
    }

    // ---------- Reaction Approval: admin clicks Approve or Reject ----------
    if (interaction.isButton() && (interaction.customId.startsWith('reactionapproval:approve:') || interaction.customId.startsWith('reactionapproval:reject:'))) {
      const [, action, token] = interaction.customId.split(':');

      if (!canReviewReactionApprovals(interaction)) {
        return interaction.reply({ content: 'You do not have permission to review reaction approval requests.', ephemeral: true });
      }

      const record = getReactionApproval(token);
      if (!record) {
        return interaction.reply({ content: "This request no longer exists — it may have already been handled or the data was reset.", ephemeral: true });
      }
      if (record.status !== 'pending') {
        return interaction.reply({ content: `This request was already ${record.status} by someone else.`, ephemeral: true });
      }

      const originalEmbed = interaction.message.embeds[0];
      const updatedEmbed = EmbedBuilder.from(originalEmbed);

      const originalChannel = await interaction.guild.channels.fetch(record.sourceChannelId).catch(() => null);
      const originalMessage = originalChannel ? await originalChannel.messages.fetch(record.messageId).catch(() => null) : null;

      const newEmojiValue = action === 'approve' ? record.approvedEmojiValue : record.rejectedEmojiValue;
      const newEmojiRaw = action === 'approve' ? record.approvedEmojiRaw : record.rejectedEmojiRaw;

      if (!originalMessage) {
        updatedEmbed.setColor(0xed4245).setTitle(`Reaction Approval — ⚠️ ${action === 'approve' ? 'Approved' : 'Rejected'} (original message not found)`);
      } else {
        // Remove the bot's own pending reaction, then add the approved/rejected emoji.
        const pendingReaction = originalMessage.reactions.cache.find((r) =>
          r.emoji.id ? r.emoji.id === record.pendingEmojiValue : r.emoji.name === record.pendingEmojiValue,
        );
        if (pendingReaction) {
          await pendingReaction.users.remove(interaction.client.user.id).catch((err) => {
            console.error('[reactionApproval] Failed to remove pending reaction:', err.message);
          });
        }
        await originalMessage.react(newEmojiValue).catch((err) => {
          console.error('[reactionApproval] Failed to add resolution reaction:', err.message);
        });

        updatedEmbed.setColor(action === 'approve' ? 0x57f287 : 0xed4245).setTitle(`Reaction Approval — ${action === 'approve' ? 'Approved' : 'Rejected'}`);
      }

      updatedEmbed.addFields({ name: `${action === 'approve' ? 'Approved' : 'Rejected'} by`, value: `${interaction.user} (now reacted with ${newEmojiRaw})`, inline: false });
      updateReactionApproval(token, { status: action === 'approve' ? 'approved' : 'rejected', resolvedBy: interaction.user.id, resolvedAt: Date.now() });

      const disabledRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('reactionapproval:approve:done').setLabel('Approve').setStyle(ButtonStyle.Success).setDisabled(true),
        new ButtonBuilder().setCustomId('reactionapproval:reject:done').setLabel('Reject').setStyle(ButtonStyle.Danger).setDisabled(true),
      );

      await interaction.update({ embeds: [updatedEmbed], components: [disabledRow] });
      return;
    }


    if (interaction.isButton() && interaction.customId === 'ticket:open') {
      const categoryId = getTicketCategoryId(interaction.guild.id);
      const staffRoleId = getTicketStaffRoleId(interaction.guild.id);

      const category = await interaction.guild.channels.fetch(categoryId).catch(() => null);
      if (!category) {
        return interaction.reply({ content: 'Ticket category not found — please tell an admin.', ephemeral: true });
      }

      // One open ticket per user: look for an existing channel in the category
      // whose topic we stamped with this user's ID when it was created.
      const existing = interaction.guild.channels.cache.find(
        (c) => c.parentId === categoryId && c.topic === interaction.user.id,
      );
      if (existing) {
        return interaction.reply({ content: `You already have an open ticket: ${existing}`, ephemeral: true });
      }

      const channel = await interaction.guild.channels.create({
        name: `ticket-${interaction.user.username}`.toLowerCase().slice(0, 90),
        type: ChannelType.GuildText,
        parent: categoryId,
        topic: interaction.user.id, // used above to detect an existing open ticket
        permissionOverwrites: [
          { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          {
            id: interaction.user.id,
            allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
          },
          {
            id: staffRoleId,
            allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
          },
        ],
      });

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('Ticket Opened')
        .setDescription(`${interaction.user}, thanks for reaching out — staff will be with you shortly.\n\nClick **Close Ticket** below once this is resolved.`);

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('ticket:close').setLabel('Close Ticket').setStyle(ButtonStyle.Danger),
      );

      await channel.send({ content: `<@&${staffRoleId}>`, embeds: [embed], components: [row] });

      return interaction.reply({ content: `Ticket opened: ${channel}`, ephemeral: true });
    }

    // ---------- Tickets: close the ticket channel and generate a transcript ----------
    if (interaction.isButton() && interaction.customId === 'ticket:close') {
      const staffRoleId = getTicketStaffRoleId(interaction.guild.id);
      const isStaff =
        interaction.member.roles.cache.has(staffRoleId) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels);
      const isOpener = interaction.channel.topic === interaction.user.id;

      if (!isStaff && !isOpener) {
        return interaction.reply({ content: 'Only the ticket opener or staff can close this ticket.', ephemeral: true });
      }

      await interaction.reply({ content: 'Closing this ticket in 5 seconds — generating transcript...' });

      const channel = interaction.channel;
      const openerId = channel.topic;
      const settings = getGuildSettings(interaction.guild.id);
      const closerTag = interaction.user.tag;

      setTimeout(async () => {
        try {
          const transcriptBuffer = await buildTicketTranscript(channel);
          const attachment = new AttachmentBuilder(transcriptBuffer, { name: `transcript-${channel.name}.txt` });
          let sentSomewhere = false;

          if (settings.ticketLogChannelId) {
            const logChannel = await interaction.guild.channels.fetch(settings.ticketLogChannelId).catch(() => null);
            if (logChannel) {
              await logChannel
                .send({ content: `Transcript for **${channel.name}** — closed by ${closerTag}`, files: [attachment] })
                .catch(() => null);
              sentSomewhere = true;
            }
          }

          if (settings.ticketDmTranscriptToOpener && openerId) {
            const opener = await interaction.guild.members.fetch(openerId).catch(() => null);
            if (opener) {
              await opener
                .send({ content: `Here's the transcript for your ticket **${channel.name}**.`, files: [attachment] })
                .catch(() => null);
              sentSomewhere = true;
            }
          }

          // Nothing configured/reachable? DM whoever closed it so the transcript
          // isn't silently lost.
          if (!sentSomewhere) {
            await interaction.user
              .send({ content: `Transcript for **${channel.name}** (no log channel configured):`, files: [attachment] })
              .catch(() => null);
          }
        } catch (err) {
          console.error('[ticket] Failed to build/send transcript:', err);
        }

        await channel.delete().catch(() => null);
      }, 5000);

      return;
    }

    // ---------- Warnings: refresh the /warnings list embed in place ----------
    if (interaction.isButton() && interaction.customId === 'warnings:refresh') {
      const { embed, empty } = await buildWarningsListEmbed(interaction.guild);

      if (empty) {
        return interaction.update({ content: 'No members have any warnings.', embeds: [], components: [] });
      }

      return interaction.update({ embeds: [embed], components: [buildRefreshRow()] });
    }

    // ---------- Dashboard: channel/role select menus ----------
    if (interaction.isChannelSelectMenu() && interaction.customId.startsWith('panel:') && interaction.customId !== 'panel:giveawayCreateChannel') {
      if (interaction.customId === 'panel:autoReactWizard:channel') {
        const session = autoReactWizardStore.updateSession(interaction.guild.id, interaction.user.id, {
          channelId: interaction.values[0],
        });
        return interaction.showModal(buildAutoReactWizardModal(session));
      }

      if (interaction.customId === 'panel:autopostWizard:channel') {
        const session = autopostWizardStore.updateSession(interaction.guild.id, interaction.user.id, {
          channelId: interaction.values[0],
        });
        return interaction.update({
          embeds: [buildAutopostScheduleTypeStepEmbed(session)],
          components: buildAutopostScheduleTypeStepComponents(session),
        });
      }

      if (interaction.customId === 'panel:setRoleRequestLogChannel') {
        setGuildSettings(interaction.guild.id, { roleRequestLogChannelId: interaction.values[0] });
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildRoleRequestSettingsEmbed(interaction.guild, settings)],
          components: buildRoleRequestSettingsComponents(),
        });
      }

      if (interaction.customId === 'panel:setTicketCategory') {
        setGuildSettings(interaction.guild.id, { ticketCategoryId: interaction.values[0] });
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildTicketSettingsEmbed(interaction.guild, settings)],
          components: buildTicketSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:setTicketLogChannel') {
        setGuildSettings(interaction.guild.id, { ticketLogChannelId: interaction.values[0] });
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildTicketSettingsEmbed(interaction.guild, settings)],
          components: buildTicketSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:setUpcomingBoardChannel') {
        const old = getGuildSettings(interaction.guild.id);

        // If the channel is changing and a board message already exists in the
        // old channel, clean it up so we don't leave a stale/orphaned board behind.
        if (old.upcomingBoardMessageId && old.upcomingBoardChannelId && old.upcomingBoardChannelId !== interaction.values[0]) {
          const oldChannel = await interaction.guild.channels.fetch(old.upcomingBoardChannelId).catch(() => null);
          const oldMsg = oldChannel ? await oldChannel.messages.fetch(old.upcomingBoardMessageId).catch(() => null) : null;
          if (oldMsg) await oldMsg.delete().catch(() => null);
          setGuildSettings(interaction.guild.id, { upcomingBoardMessageId: null });
        }

        setGuildSettings(interaction.guild.id, { upcomingBoardChannelId: interaction.values[0] });

        if (getGuildSettings(interaction.guild.id).upcomingBoardEnabled) {
          await refreshUpcomingBoard(interaction.client, interaction.guild.id).catch(() => null);
        }

        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildUpcomingBoardSettingsEmbed(interaction.guild, settings)],
          components: buildUpcomingBoardSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:setTempVcTrigger') {
        const settings = tempVcStore.setSettings(interaction.guild.id, { triggerChannelId: interaction.values[0] });
        return interaction.update({
          embeds: [buildTempVcSettingsEmbed(interaction.guild, settings)],
          components: buildTempVcSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:setTempVcCategory') {
        const settings = tempVcStore.setSettings(interaction.guild.id, { categoryId: interaction.values[0] });
        return interaction.update({
          embeds: [buildTempVcSettingsEmbed(interaction.guild, settings)],
          components: buildTempVcSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:setReactionApprovalChannel') {
        setGuildSettings(interaction.guild.id, { reactionApprovalChannelId: interaction.values[0] });
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildReactionApprovalSettingsEmbed(interaction.guild, settings)],
          components: buildReactionApprovalSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:setReactionApprovalSourceChannel') {
        setGuildSettings(interaction.guild.id, { reactionApprovalSourceChannelId: interaction.values[0] });
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildReactionApprovalSettingsEmbed(interaction.guild, settings)],
          components: buildReactionApprovalSettingsComponents(settings),
        });
      }

      const field = interaction.customId === 'panel:setWelcomeChannel' ? 'welcomeChannelId' : 'logChannelId';
      setGuildSettings(interaction.guild.id, { [field]: interaction.values[0] });
      const settings = getGuildSettings(interaction.guild.id);
      return interaction.update(buildPanelPayload(interaction.guild, settings));
    }

    if (interaction.isRoleSelectMenu() && interaction.customId === 'panel:setTempVcRole') {
      const settings = tempVcStore.setSettings(interaction.guild.id, { roleId: interaction.values[0] });
      return interaction.update({
        embeds: [buildTempVcSettingsEmbed(interaction.guild, settings)],
        components: buildTempVcSettingsComponents(settings),
      });
    }

    if (interaction.isRoleSelectMenu() && interaction.customId === 'panel:setRoleRequestApproveRole') {
      setGuildSettings(interaction.guild.id, { roleRequestApproveRoleId: interaction.values[0] });
      const settings = getGuildSettings(interaction.guild.id);
      return interaction.update({
        embeds: [buildRoleRequestSettingsEmbed(interaction.guild, settings)],
        components: buildRoleRequestSettingsComponents(),
      });
    }

    if (interaction.isRoleSelectMenu() && interaction.customId === 'panel:setTicketStaffRole') {
      setGuildSettings(interaction.guild.id, { ticketStaffRoleId: interaction.values[0] });
      const settings = getGuildSettings(interaction.guild.id);
      return interaction.update({
        embeds: [buildTicketSettingsEmbed(interaction.guild, settings)],
        components: buildTicketSettingsComponents(settings),
      });
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'panel:setReactionApprovalTriggerType') {
      const triggerType = interaction.values[0];
      // Switching trigger type invalidates whatever config was set for the
      // previous one (keywords don't make sense for 'any', a template doesn't
      // make sense for 'keyword', etc.) - clear it out so the embed doesn't
      // show stale, no-longer-relevant criteria.
      const settings = setGuildSettings(interaction.guild.id, {
        reactionApprovalTriggerType: triggerType,
        reactionApprovalKeywords: [],
        reactionApprovalMatchAll: false,
        reactionApprovalFormatTemplate: null,
      });
      return interaction.update({
        embeds: [buildReactionApprovalSettingsEmbed(interaction.guild, settings)],
        components: buildReactionApprovalSettingsComponents(settings),
      });
    }

    // ---------- Giveaways: select a giveaway to manage from the list ----------
    if (interaction.isStringSelectMenu() && interaction.customId === 'panel:giveawaySelectManage') {
      const token = interaction.values[0];
      const giveaway = getGiveaway(token);
      if (!giveaway) {
        return interaction.reply({ content: "That giveaway couldn't be found — it may have been deleted.", ephemeral: true });
      }
      return interaction.update({
        embeds: [buildGiveawayDetailEmbed(giveaway)],
        components: buildGiveawayDetailComponents(giveaway),
      });
    }

    // ---------- Giveaways: creation wizard step 1 -> 2 (channel picked, open the modal) ----------
    if (interaction.isChannelSelectMenu() && interaction.customId === 'panel:giveawayCreateChannel') {
      const channelId = interaction.values[0];
      giveawayWizardStore.updateSession(interaction.guild.id, interaction.user.id, { channelId });

      const modal = new ModalBuilder().setCustomId('panel:giveawayCreateModal').setTitle('Create Giveaway');
      const prizeInput = new TextInputBuilder().setCustomId('prize').setLabel('Prize').setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(true);
      const durationInput = new TextInputBuilder().setCustomId('duration').setLabel('Duration (e.g. 30m, 2h, 1d12h)').setStyle(TextInputStyle.Short).setRequired(true);
      const winnersInput = new TextInputBuilder().setCustomId('winners').setLabel('Number of winners').setStyle(TextInputStyle.Short).setValue('1').setRequired(true);

      modal.addComponents(
        new ActionRowBuilder().addComponents(prizeInput),
        new ActionRowBuilder().addComponents(durationInput),
        new ActionRowBuilder().addComponents(winnersInput),
      );
      return interaction.showModal(modal);
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'panel:selectAutopost') {
      const token = interaction.values[0];
      const roster = rosters.find((r) => r.token === token);

      if (!roster) {
        return interaction.update({
          content: 'That autopost config no longer exists — it may have already been deleted.',
          embeds: [buildAutopostSettingsEmbed(interaction.guild, rosters)],
          components: buildAutopostSettingsComponents(rosters),
        });
      }

      return interaction.update({
        embeds: [buildAutopostDetailEmbed(interaction.guild, roster)],
        components: buildAutopostDetailComponents(token),
      });
    }

    // ---------- Autopost wizard: schedule type / hour select steps ----------
    if (interaction.isStringSelectMenu() && interaction.customId === 'panel:autopostWizard:scheduleType') {
      const scheduleType = interaction.values[0];
      const session = autopostWizardStore.updateSession(interaction.guild.id, interaction.user.id, {
        scheduleType,
        ...(scheduleType === 'hourly' ? { hour: null } : {}),
      });

      if (scheduleType === 'hourly') {
        return interaction.showModal(buildAutopostWizardModal(session));
      }

      return interaction.update({
        embeds: [buildAutopostHourStepEmbed(session)],
        components: buildAutopostHourStepComponents(session),
      });
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'panel:autopostWizard:hour') {
      const session = autopostWizardStore.updateSession(interaction.guild.id, interaction.user.id, {
        hour: parseInt(interaction.values[0], 10),
      });
      return interaction.showModal(buildAutopostWizardModal(session));
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'panel:selectAutoReactRule') {
      const ruleId = interaction.values[0];
      const rules = autoReactStore.listRules(interaction.guild.id);
      const rule = rules.find((r) => r.id === ruleId);

      if (!rule) {
        return interaction.update({
          content: 'That auto-react rule no longer exists — it may have already been removed.',
          embeds: [buildAutoReactSettingsEmbed(interaction.guild, rules)],
          components: buildAutoReactSettingsComponents(rules),
        });
      }

      return interaction.update({
        embeds: [buildAutoReactRuleDetailEmbed(interaction.guild, rule)],
        components: buildAutoReactRuleDetailComponents(ruleId),
      });
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'panel:autoReactWizard:trigger') {
      const trigger = interaction.values[0];
      const session = autoReactWizardStore.updateSession(interaction.guild.id, interaction.user.id, { trigger });

      if (AUTOREACT_KEYWORD_TRIGGERS.has(trigger)) {
        return interaction.update({
          embeds: [buildAutoReactMatchModeStepEmbed(session)],
          components: buildAutoReactMatchModeStepComponents(),
        });
      }

      return interaction.update({
        embeds: [buildAutoReactChannelStepEmbed(session)],
        components: buildAutoReactChannelStepComponents(),
      });
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'panel:autoReactWizard:matchMode') {
      const session = autoReactWizardStore.updateSession(interaction.guild.id, interaction.user.id, {
        matchAll: interaction.values[0] === 'all',
      });
      return interaction.update({
        embeds: [buildAutoReactChannelStepEmbed(session)],
        components: buildAutoReactChannelStepComponents(),
      });
    }

    if (interaction.isUserSelectMenu() && interaction.customId === 'panel:statsPanel:selectUser') {
      const targetId = interaction.values[0];
      const targetUser = await interaction.client.users.fetch(targetId).catch(() => null);
      if (!targetUser) return interaction.reply({ content: 'Could not find that user.', ephemeral: true });
      const stats = getUserStats(interaction.guild.id, targetId);
      return interaction.update({
        embeds: [buildStatsEmbed(targetUser, stats)],
        components: buildStatsPanelDetailComponents(targetId),
      });
    }

    if (interaction.isRoleSelectMenu() && interaction.customId === 'panel:setModRoles') {
      setGuildSettings(interaction.guild.id, { modRoleIds: interaction.values });
      const settings = getGuildSettings(interaction.guild.id);
      return interaction.update(buildPanelPayload(interaction.guild, settings));
    }

    // ---------- Dashboard: buttons ----------
    if (interaction.isButton() && interaction.customId.startsWith('panel:')) {
      if (interaction.customId === 'panel:refresh') {
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update(buildPanelPayload(interaction.guild, settings));
      }

      if (interaction.customId === 'panel:roleRequestSettings') {
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.reply({
          embeds: [buildRoleRequestSettingsEmbed(interaction.guild, settings)],
          components: buildRoleRequestSettingsComponents(),
          ephemeral: true,
        });
      }

      if (interaction.customId === 'panel:refreshRoleRequestSettings') {
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildRoleRequestSettingsEmbed(interaction.guild, settings)],
          components: buildRoleRequestSettingsComponents(),
        });
      }

      if (interaction.customId === 'panel:ticketSettings') {
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.reply({
          embeds: [buildTicketSettingsEmbed(interaction.guild, settings)],
          components: buildTicketSettingsComponents(settings),
          ephemeral: true,
        });
      }

      if (interaction.customId === 'panel:refreshTicketSettings') {
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildTicketSettingsEmbed(interaction.guild, settings)],
          components: buildTicketSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:toggleTicketDm') {
        const current = getGuildSettings(interaction.guild.id);
        setGuildSettings(interaction.guild.id, { ticketDmTranscriptToOpener: !current.ticketDmTranscriptToOpener });
        const updated = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildTicketSettingsEmbed(interaction.guild, updated)],
          components: buildTicketSettingsComponents(updated),
        });
      }

      if (interaction.customId === 'panel:upcomingBoardSettings') {
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.reply({
          embeds: [buildUpcomingBoardSettingsEmbed(interaction.guild, settings)],
          components: buildUpcomingBoardSettingsComponents(settings),
          ephemeral: true,
        });
      }

      if (interaction.customId === 'panel:refreshUpcomingBoardSettings') {
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildUpcomingBoardSettingsEmbed(interaction.guild, settings)],
          components: buildUpcomingBoardSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:toggleUpcomingBoard') {
        const current = getGuildSettings(interaction.guild.id);
        const turningOn = !current.upcomingBoardEnabled;

        if (turningOn && !current.upcomingBoardChannelId) {
          return interaction.reply({ content: 'Pick a board channel first, then turn it on.', ephemeral: true });
        }

        if (!turningOn && current.upcomingBoardMessageId && current.upcomingBoardChannelId) {
          // Turning off — remove the live message so it doesn't sit there stale.
          const channel = await interaction.guild.channels.fetch(current.upcomingBoardChannelId).catch(() => null);
          const msg = channel ? await channel.messages.fetch(current.upcomingBoardMessageId).catch(() => null) : null;
          if (msg) await msg.delete().catch(() => null);
          setGuildSettings(interaction.guild.id, { upcomingBoardMessageId: null });
        }

        setGuildSettings(interaction.guild.id, { upcomingBoardEnabled: turningOn });

        if (turningOn) {
          await refreshUpcomingBoard(interaction.client, interaction.guild.id).catch(() => null);
        }

        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildUpcomingBoardSettingsEmbed(interaction.guild, settings)],
          components: buildUpcomingBoardSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:editUpcomingBoardTitleColor') {
        const settings = getGuildSettings(interaction.guild.id);
        const modal = new ModalBuilder().setCustomId('panel:upcomingBoardTitleColorModal').setTitle('Board Title & Color');
        const titleInput = new TextInputBuilder()
          .setCustomId('title')
          .setLabel('Board title')
          .setStyle(TextInputStyle.Short)
          .setValue(settings.upcomingBoardTitle || '📅 Upcoming Rosters')
          .setRequired(true);
        const colorInput = new TextInputBuilder()
          .setCustomId('color')
          .setLabel('Embed color (hex, e.g. 5865f2)')
          .setStyle(TextInputStyle.Short)
          .setValue(settings.upcomingBoardColor != null ? settings.upcomingBoardColor.toString(16).padStart(6, '0') : '5865f2')
          .setRequired(false);
        modal.addComponents(
          new ActionRowBuilder().addComponents(titleInput),
          new ActionRowBuilder().addComponents(colorInput),
        );
        return interaction.showModal(modal);
      }

      if (interaction.customId === 'panel:editUpcomingBoardText') {
        const settings = getGuildSettings(interaction.guild.id);
        const modal = new ModalBuilder().setCustomId('panel:upcomingBoardTextModal').setTitle('Board Header/Footer Text');
        const headerInput = new TextInputBuilder()
          .setCustomId('header')
          .setLabel('Header text (shown above the roster list)')
          .setStyle(TextInputStyle.Paragraph)
          .setValue(settings.upcomingBoardHeaderText || '')
          .setRequired(false);
        const footerInput = new TextInputBuilder()
          .setCustomId('footer')
          .setLabel('Footer text (shown before the time note)')
          .setStyle(TextInputStyle.Short)
          .setValue(settings.upcomingBoardFooterText || '')
          .setRequired(false);
        modal.addComponents(
          new ActionRowBuilder().addComponents(headerInput),
          new ActionRowBuilder().addComponents(footerInput),
        );
        return interaction.showModal(modal);
      }

      if (interaction.customId === 'panel:toggleUpcomingBoardSlots') {
        const current = getGuildSettings(interaction.guild.id);
        setGuildSettings(interaction.guild.id, { upcomingBoardShowSlots: !current.upcomingBoardShowSlots });
        const updated = getGuildSettings(interaction.guild.id);
        await refreshUpcomingBoard(interaction.client, interaction.guild.id).catch(() => null);
        return interaction.update({
          embeds: [buildUpcomingBoardSettingsEmbed(interaction.guild, updated)],
          components: buildUpcomingBoardSettingsComponents(updated),
        });
      }

      if (interaction.customId === 'panel:toggleUpcomingBoardSort') {
        const current = getGuildSettings(interaction.guild.id);
        const next = current.upcomingBoardSortBy === 'channel' ? 'time' : 'channel';
        setGuildSettings(interaction.guild.id, { upcomingBoardSortBy: next });
        const updated = getGuildSettings(interaction.guild.id);
        await refreshUpcomingBoard(interaction.client, interaction.guild.id).catch(() => null);
        return interaction.update({
          embeds: [buildUpcomingBoardSettingsEmbed(interaction.guild, updated)],
          components: buildUpcomingBoardSettingsComponents(updated),
        });
      }

      if (interaction.customId === 'panel:openEmbedBuilder') {
        const session = embedSessionStore.createSession(interaction.user.id, {
          guildId: interaction.guild.id,
          channelId: interaction.channel.id,
        });
        const embed = buildEmbedPreview(session.draft);
        const components = buildEmbedPanelComponents(session);
        return interaction.reply({
          content: `Building for <#${session.channelId}>. Use the menus below — this preview updates live. ` +
            'Paste an image or .gif URL under "Thumbnail & Image" for pictures/GIFs.',
          embeds: [embed],
          components,
          ephemeral: true,
        });
      }

      if (interaction.customId === 'panel:tempVcSettings') {
        const settings = tempVcStore.getSettings(interaction.guild.id);
        return interaction.reply({
          embeds: [buildTempVcSettingsEmbed(interaction.guild, settings)],
          components: buildTempVcSettingsComponents(settings),
          flags: MessageFlags.Ephemeral,
        });
      }

      if (interaction.customId === 'panel:toggleTempVcEnabled') {
        const current = tempVcStore.getSettings(interaction.guild.id);
        const settings = tempVcStore.setSettings(interaction.guild.id, { enabled: !current.enabled });
        return interaction.update({
          embeds: [buildTempVcSettingsEmbed(interaction.guild, settings)],
          components: buildTempVcSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:toggleTempVcRole') {
        const current = tempVcStore.getSettings(interaction.guild.id);
        const settings = tempVcStore.setSettings(interaction.guild.id, { autoRoleEnabled: !current.autoRoleEnabled });
        return interaction.update({
          embeds: [buildTempVcSettingsEmbed(interaction.guild, settings)],
          components: buildTempVcSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:toggleTempVcStatus') {
        const current = tempVcStore.getSettings(interaction.guild.id);
        const settings = tempVcStore.setSettings(interaction.guild.id, { autoStatusEnabled: !current.autoStatusEnabled });
        return interaction.update({
          embeds: [buildTempVcSettingsEmbed(interaction.guild, settings)],
          components: buildTempVcSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:reactionApprovalSettings') {
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.reply({
          embeds: [buildReactionApprovalSettingsEmbed(interaction.guild, settings)],
          components: buildReactionApprovalSettingsComponents(settings),
          flags: MessageFlags.Ephemeral,
        });
      }

      // ---------- Giveaways ----------
      if (interaction.customId === 'panel:giveawaySettings') {
        const settings = getGuildSettings(interaction.guild.id);
        const giveaways = listGiveaways(interaction.guild.id);
        const payload = {
          embeds: [buildGiveawaySettingsEmbed(interaction.guild, giveaways, settings)],
          components: buildGiveawaySettingsComponents(giveaways),
        };
        if (isOnV2DashboardMessage(interaction)) {
          return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
        }
        // "Refresh", or the wizard's "Cancel" button (shares this customId) —
        // internal navigation within the same classic sub-panel message.
        return interaction.update(payload);
      }

      if (interaction.customId === 'panel:giveawayBackToList') {
        const settings = getGuildSettings(interaction.guild.id);
        const giveaways = listGiveaways(interaction.guild.id);
        return interaction.update({
          embeds: [buildGiveawaySettingsEmbed(interaction.guild, giveaways, settings)],
          components: buildGiveawaySettingsComponents(giveaways),
        });
      }

      if (interaction.customId === 'panel:giveawayCreateStart') {
        giveawayWizardStore.startSession(interaction.guild.id, interaction.user.id);
        return interaction.update({
          embeds: [buildGiveawayChannelStepEmbed()],
          components: buildGiveawayChannelStepComponents(),
        });
      }

      if (interaction.customId === 'panel:giveawayCustomizeButton') {
        const settings = getGuildSettings(interaction.guild.id);
        const modal = new ModalBuilder().setCustomId('panel:giveawayCustomizeButtonModal').setTitle('Customize Join Button');
        const labelInput = new TextInputBuilder()
          .setCustomId('label').setLabel('Button label').setStyle(TextInputStyle.Short)
          .setMaxLength(80).setRequired(true).setValue(settings.giveawayJoinButtonLabel || 'Join');
        const emojiInput = new TextInputBuilder()
          .setCustomId('emoji').setLabel('Button emoji (leave blank for none)').setStyle(TextInputStyle.Short)
          .setRequired(false).setValue(settings.giveawayJoinButtonEmoji || '');
        modal.addComponents(
          new ActionRowBuilder().addComponents(labelInput),
          new ActionRowBuilder().addComponents(emojiInput),
        );
        return interaction.showModal(modal);
      }

      // ---------- Giveaways: server-wide message template ----------
      if (interaction.customId === 'panel:giveawayTemplateSettings') {
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildGiveawayTemplateEmbed(interaction.guild, settings)],
          components: buildGiveawayTemplateComponents(),
        });
      }

      if (interaction.customId === 'panel:giveawayEditTemplateText') {
        const settings = getGuildSettings(interaction.guild.id);
        const modal = new ModalBuilder().setCustomId('panel:giveawayEditTemplateTextModal').setTitle('Edit Giveaway Message');
        const titleInput = new TextInputBuilder()
          .setCustomId('title').setLabel('Embed title').setStyle(TextInputStyle.Short)
          .setMaxLength(256).setRequired(false).setValue(settings.giveawayEmbedTitle || '');
        const descInput = new TextInputBuilder()
          .setCustomId('description').setLabel('Description (%placeholders% supported)').setStyle(TextInputStyle.Paragraph)
          .setMaxLength(2000).setRequired(false).setValue(settings.giveawayEmbedDescription || '');
        const footerInput = new TextInputBuilder()
          .setCustomId('footer').setLabel('Footer text').setStyle(TextInputStyle.Short)
          .setMaxLength(2048).setRequired(false).setValue(settings.giveawayEmbedFooter || '');
        const colorInput = new TextInputBuilder()
          .setCustomId('color').setLabel('Embed color hex (e.g. fee75c)').setStyle(TextInputStyle.Short)
          .setMaxLength(7).setRequired(false)
          .setValue(settings.giveawayEmbedColor != null ? settings.giveawayEmbedColor.toString(16).padStart(6, '0') : '');
        modal.addComponents(
          new ActionRowBuilder().addComponents(titleInput),
          new ActionRowBuilder().addComponents(descInput),
          new ActionRowBuilder().addComponents(footerInput),
          new ActionRowBuilder().addComponents(colorInput),
        );
        return interaction.showModal(modal);
      }

      if (interaction.customId === 'panel:giveawayEditTemplateImages') {
        const settings = getGuildSettings(interaction.guild.id);
        const modal = new ModalBuilder().setCustomId('panel:giveawayEditTemplateImagesModal').setTitle('Edit Giveaway Images');
        const thumbInput = new TextInputBuilder()
          .setCustomId('thumbnail').setLabel('Thumbnail image URL').setStyle(TextInputStyle.Short)
          .setRequired(false).setValue(settings.giveawayEmbedThumbnail || '');
        const imageInput = new TextInputBuilder()
          .setCustomId('image').setLabel('Main image URL').setStyle(TextInputStyle.Short)
          .setRequired(false).setValue(settings.giveawayEmbedImage || '');
        modal.addComponents(
          new ActionRowBuilder().addComponents(thumbInput),
          new ActionRowBuilder().addComponents(imageInput),
        );
        return interaction.showModal(modal);
      }

      if (interaction.customId === 'panel:giveawayTemplatePreview') {
        const settings = getGuildSettings(interaction.guild.id);
        // Sample data only — not a real stored giveaway, just enough shape
        // for buildGiveawayEmbed to render every placeholder meaningfully.
        const sampleGiveaway = {
          guildId: interaction.guild.id,
          token: 'gw-preview',
          prize: 'Nitro Classic (Sample)',
          winnerCount: 1,
          entries: ['1', '2', '3'],
          organiserId: interaction.user.id,
          status: 'active',
          endAt: Date.now() + 60 * 60 * 1000,
          winners: [],
        };
        return interaction.reply({
          content: '👁️ Preview — this is how a new giveaway will look with sample data:',
          embeds: [buildGiveawayEmbed(sampleGiveaway, settings, interaction.guild)],
          components: buildGiveawayButtons(sampleGiveaway, settings),
          flags: MessageFlags.Ephemeral,
        });
      }

      if (interaction.customId === 'panel:giveawayTemplateReset') {
        const settings = setGuildSettings(interaction.guild.id, {
          giveawayEmbedTitle: null,
          giveawayEmbedDescription: null,
          giveawayEmbedFooter: null,
          giveawayEmbedColor: null,
          giveawayEmbedThumbnail: null,
          giveawayEmbedImage: null,
        });
        return interaction.update({
          content: '🔄 Giveaway message template reset to default.',
          embeds: [buildGiveawayTemplateEmbed(interaction.guild, settings)],
          components: buildGiveawayTemplateComponents(),
        });
      }

      // Full bot-wide reset lives on the main panel (Page 1's "Reset to
      // Default" -> panel:resetSettings) — not duplicated here.

      if (interaction.customId.startsWith('panel:giveawayEndNow:')) {
        const token = interaction.customId.split(':')[2];
        const settings = getGuildSettings(interaction.guild.id);
        const giveaway = await finalizeGiveaway(interaction.client, token, settings);
        if (!giveaway) return interaction.update({ content: 'That giveaway no longer exists.', embeds: [], components: [] });
        return interaction.update({
          embeds: [buildGiveawayDetailEmbed(giveaway)],
          components: buildGiveawayDetailComponents(giveaway),
        });
      }

      if (interaction.customId.startsWith('panel:giveawayReroll:')) {
        const token = interaction.customId.split(':')[2];
        const settings = getGuildSettings(interaction.guild.id);
        const giveaway = await rerollGiveaway(interaction.client, token, settings);
        if (!giveaway) return interaction.update({ content: 'That giveaway no longer exists.', embeds: [], components: [] });
        return interaction.update({
          embeds: [buildGiveawayDetailEmbed(giveaway)],
          components: buildGiveawayDetailComponents(giveaway),
        });
      }

      if (interaction.customId.startsWith('panel:giveawayDeleteConfirm:')) {
        const token = interaction.customId.split(':')[2];
        const giveaway = getGiveaway(token);
        if (!giveaway) return interaction.update({ content: 'That giveaway no longer exists.', embeds: [], components: [] });
        return interaction.update({
          embeds: [buildGiveawayDeleteConfirmEmbed(giveaway)],
          components: buildGiveawayDeleteConfirmComponents(giveaway),
        });
      }

      if (interaction.customId.startsWith('panel:giveawayDeleteNo:')) {
        const token = interaction.customId.split(':')[2];
        const giveaway = getGiveaway(token);
        if (!giveaway) return interaction.update({ content: 'That giveaway no longer exists.', embeds: [], components: [] });
        return interaction.update({
          embeds: [buildGiveawayDetailEmbed(giveaway)],
          components: buildGiveawayDetailComponents(giveaway),
        });
      }

      if (interaction.customId.startsWith('panel:giveawayDeleteYes:')) {
        const token = interaction.customId.split(':')[2];
        const settings = getGuildSettings(interaction.guild.id);
        const giveaway = getGiveaway(token);
        if (giveaway) {
          deleteGiveaway(token);
          await syncGiveawayMessage(interaction.client, { ...giveaway, status: 'ended', winners: giveaway.winners || [] }, settings).catch(() => null);
        }
        const giveaways = listGiveaways(interaction.guild.id);
        return interaction.update({
          content: '🗑️ Giveaway deleted.',
          embeds: [buildGiveawaySettingsEmbed(interaction.guild, giveaways, settings)],
          components: buildGiveawaySettingsComponents(giveaways),
        });
      }

      if (interaction.customId === 'panel:toggleReactionApprovalEnabled') {
        const current = getGuildSettings(interaction.guild.id);
        const settings = setGuildSettings(interaction.guild.id, { reactionApprovalEnabled: !current.reactionApprovalEnabled });
        return interaction.update({
          embeds: [buildReactionApprovalSettingsEmbed(interaction.guild, settings)],
          components: buildReactionApprovalSettingsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:editReactionApprovalConfig') {
        const settings = getGuildSettings(interaction.guild.id);
        const triggerType = settings.reactionApprovalTriggerType;

        if (!triggerType) {
          return interaction.reply({ content: 'Pick a trigger type from the dropdown first.', ephemeral: true });
        }

        const modal = new ModalBuilder()
          .setCustomId('panel:reactionApprovalConfigModal')
          .setTitle('Reaction Approval Config');

        const rows = [];

        if (triggerType === 'format') {
          const templateInput = new TextInputBuilder()
            .setCustomId('formatTemplate')
            .setLabel('Format template (Auto-React wildcards)')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setPlaceholder('Name: *\nDate: %\nTime: ^');
          if (settings.reactionApprovalFormatTemplate) templateInput.setValue(settings.reactionApprovalFormatTemplate);
          rows.push(new ActionRowBuilder().addComponents(templateInput));
        } else if (triggerType === 'keyword' || triggerType === 'image_keyword') {
          const keywordsInput = new TextInputBuilder()
            .setCustomId('keywords')
            .setLabel('Keywords (comma-separated, * % ^ ok)')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setPlaceholder('sale, discount, giveaway');
          if (settings.reactionApprovalKeywords?.length) keywordsInput.setValue(settings.reactionApprovalKeywords.join(', '));
          rows.push(new ActionRowBuilder().addComponents(keywordsInput));

          const matchModeInput = new TextInputBuilder()
            .setCustomId('matchMode')
            .setLabel('Match mode: type "any" or "all"')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setPlaceholder('any')
            .setValue(settings.reactionApprovalMatchAll ? 'all' : 'any');
          rows.push(new ActionRowBuilder().addComponents(matchModeInput));
        }
        // 'any' and 'image' need no extra field beyond the 3 emojis below.

        const pendingInput = new TextInputBuilder()
          .setCustomId('pendingEmoji')
          .setLabel('Pending emoji (added while awaiting review)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setPlaceholder('e.g. ⏳');
        if (settings.reactionApprovalPendingEmoji?.raw) pendingInput.setValue(settings.reactionApprovalPendingEmoji.raw);
        rows.push(new ActionRowBuilder().addComponents(pendingInput));

        const approvedInput = new TextInputBuilder()
          .setCustomId('approvedEmoji')
          .setLabel('Approved emoji (added once approved)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setPlaceholder('e.g. ✅');
        if (settings.reactionApprovalApprovedEmoji?.raw) approvedInput.setValue(settings.reactionApprovalApprovedEmoji.raw);
        rows.push(new ActionRowBuilder().addComponents(approvedInput));

        const rejectedInput = new TextInputBuilder()
          .setCustomId('rejectedEmoji')
          .setLabel('Rejected emoji (invalid, or reviewer rejects)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setPlaceholder('e.g. ❌');
        if (settings.reactionApprovalRejectedEmoji?.raw) rejectedInput.setValue(settings.reactionApprovalRejectedEmoji.raw);
        rows.push(new ActionRowBuilder().addComponents(rejectedInput));

        // Discord modals cap out at 5 action rows - keyword mode uses all 5
        // (keywords + match mode + 3 emojis), format/any/image use fewer.
        modal.addComponents(...rows.slice(0, 5));
        return interaction.showModal(modal);
      }

      if (interaction.customId === 'panel:checkUptime') {
        const readyUnix = Math.floor(interaction.client.readyTimestamp / 1000);
        return interaction.reply({
          content: `🟢 Online since <t:${readyUnix}:F> (<t:${readyUnix}:R>)`,
          ephemeral: true,
        });
      }

      if (interaction.customId === 'panel:powerOptions') {
        const settings = getGuildSettings(interaction.guild.id);
        if (isOnV2DashboardMessage(interaction)) {
          return interaction.reply({
            embeds: [buildPowerOptionsEmbed(interaction.guild, settings)],
            components: buildPowerOptionsComponents(settings),
            flags: MessageFlags.Ephemeral,
          });
        }
        // "Cancel" from Restart Confirm — internal navigation within the same
        // classic sub-panel message.
        return interaction.update({
          embeds: [buildPowerOptionsEmbed(interaction.guild, settings)],
          components: buildPowerOptionsComponents(settings),
        });
      }

      if (interaction.customId === 'panel:restartBot') {
        return interaction.update({
          embeds: [buildRestartConfirmEmbed()],
          components: buildRestartConfirmComponents(),
        });
      }

      if (interaction.customId === 'panel:confirmRestartBot') {
        await interaction.update({
          content: '🔁 Restarting now — should be back online in a few seconds.',
          embeds: [],
          components: [],
        });
        console.log(`[panel] Restart triggered by ${interaction.user.tag} (${interaction.user.id}) in guild ${interaction.guild.id}`);
        setRestartFlag({ triggeredBy: interaction.user.id, triggeredByTag: interaction.user.tag });
        // Small delay so the interaction response above actually reaches Discord
        // before the process exits. Exit code 1 signals run.js to respawn —
        // this only works if the bot was started via `node run.js` (see run.js).
        setTimeout(() => process.exit(1), 1000);
        return;
      }

      if (interaction.customId === 'panel:toggleBotEnabled') {
        const current = getGuildSettings(interaction.guild.id);
        const turningOn = current.botEnabled === false;
        setGuildSettings(interaction.guild.id, { botEnabled: turningOn });
        console.log(
          `[panel] Bot ${turningOn ? 'turned back ON' : 'turned OFF (maintenance mode)'} by ` +
          `${interaction.user.tag} (${interaction.user.id}) in guild ${interaction.guild.id}`,
        );
        const updated = getGuildSettings(interaction.guild.id);
        return interaction.update({
          embeds: [buildPowerOptionsEmbed(interaction.guild, updated)],
          components: buildPowerOptionsComponents(updated),
        });
      }

      if (interaction.customId === 'panel:resetSettings') {
        const settings = getGuildSettings(interaction.guild.id);
        return interaction.reply({
          embeds: [buildResetConfirmEmbed(interaction.guild, settings)],
          components: buildResetConfirmComponents(),
          flags: MessageFlags.Ephemeral,
        });
      }

      if (interaction.customId === 'panel:confirmReset') {
        resetEverythingForGuild(interaction.guild.id);
        return interaction.update({
          content: '✅ **Everything reset to default.** Every module\'s data for this server — settings, posted rosters/events, scheduled posts, autopost configs, warnings, stats, reaction-approval history, and giveaways — has been wiped. Run `/panel` again to see the refreshed dashboard.',
          embeds: [],
          components: [],
        });
      }

      if (interaction.customId === 'panel:backToMain') {
        if (isOnV2DashboardMessage(interaction)) {
          // Real "Back to Page 1" click from the V2 Page 2 dashboard.
          const settings = getGuildSettings(interaction.guild.id);
          return interaction.update(buildPanelPayload(interaction.guild, settings));
        }
        // Otherwise this is a "Back to Main Panel" button inside a classic
        // sub-panel that was opened as its own ephemeral reply — the
        // dashboard message itself is untouched and still open above, so
        // just close this one.
        await interaction.deferUpdate();
        return interaction.deleteReply();
      }

      if (interaction.customId === 'panel:page2') {
        if (isOnV2DashboardMessage(interaction)) {
          // Real "Next Page" click from the V2 Page 1 dashboard.
          const settings = getGuildSettings(interaction.guild.id);
          return interaction.update(buildPanelPage2Payload(interaction.guild, settings));
        }
        // Otherwise this is the "Back" button inside a classic sub-panel
        // (Reaction Approval / Stats Panel picker) that was opened as its own
        // ephemeral reply from Page 2 — Page 2 itself is untouched and still
        // open above, so just close this one.
        await interaction.deferUpdate();
        return interaction.deleteReply();
      }

      if (interaction.customId === 'panel:statsPanel') {
        if (isOnV2DashboardMessage(interaction)) {
          return interaction.reply({
            embeds: [buildStatsPanelPickerEmbed(interaction.guild)],
            components: buildStatsPanelPickerComponents(),
            flags: MessageFlags.Ephemeral,
          });
        }
        // "Back" from the Stats detail view — internal navigation within the
        // same classic sub-panel message, unaffected by the V2 dashboard.
        return interaction.update({
          embeds: [buildStatsPanelPickerEmbed(interaction.guild)],
          components: buildStatsPanelPickerComponents(),
        });
      }

      if (interaction.customId.startsWith('panel:statsPanel:clearConfirm:')) {
        const targetId = interaction.customId.split(':')[3];
        const targetUser = await interaction.client.users.fetch(targetId).catch(() => null);
        if (!targetUser) return interaction.reply({ content: 'Could not find that user.', ephemeral: true });
        return interaction.update({
          embeds: [buildStatsPanelClearConfirmEmbed(targetUser)],
          components: buildStatsPanelClearConfirmComponents(targetId),
        });
      }

      if (interaction.customId.startsWith('panel:statsPanel:clearExecute:')) {
        const targetId = interaction.customId.split(':')[3];
        const targetUser = await interaction.client.users.fetch(targetId).catch(() => null);
        clearUserStats(interaction.guild.id, targetId);
        const stats = getUserStats(interaction.guild.id, targetId);
        return interaction.update({
          content: targetUser ? `🗑️ Cleared **${targetUser.tag}**'s event history.` : '🗑️ Cleared that user\'s event history.',
          embeds: targetUser ? [buildStatsEmbed(targetUser, stats)] : [],
          components: targetUser ? buildStatsPanelDetailComponents(targetId) : buildStatsPanelPickerComponents(),
        });
      }

      if (interaction.customId.startsWith('panel:statsPanel:selectUser:')) {
        // "Back" from the clear-confirm screen without deleting anything.
        const targetId = interaction.customId.split(':')[3];
        const targetUser = await interaction.client.users.fetch(targetId).catch(() => null);
        if (!targetUser) return interaction.reply({ content: 'Could not find that user.', ephemeral: true });
        const stats = getUserStats(interaction.guild.id, targetId);
        return interaction.update({
          embeds: [buildStatsEmbed(targetUser, stats)],
          components: buildStatsPanelDetailComponents(targetId),
        });
      }

      if (interaction.customId === 'panel:autopostSettings' || interaction.customId === 'panel:refreshAutopostSettings') {
        const rosters = listAutopostRosters(interaction.guild.id);
        if (interaction.customId === 'panel:autopostSettings' && isOnV2DashboardMessage(interaction)) {
          return interaction.reply({
            embeds: [buildAutopostSettingsEmbed(interaction.guild, rosters)],
            components: buildAutopostSettingsComponents(rosters),
            flags: MessageFlags.Ephemeral,
          });
        }
        // Refresh button, or "Back" from within the classic Autopost
        // sub-panel's own detail/wizard screens — internal navigation.
        return interaction.update({
          embeds: [buildAutopostSettingsEmbed(interaction.guild, rosters)],
          components: buildAutopostSettingsComponents(rosters),
        });
      }

      if (interaction.customId === 'panel:addAutopost') {
        const session = autopostWizardStore.startSession(interaction.guild.id, interaction.user.id);
        return interaction.update({
          embeds: [buildAutopostChannelStepEmbed(session)],
          components: buildAutopostChannelStepComponents(session),
        });
      }

      if (interaction.customId.startsWith('panel:autopostEdit:')) {
        const token = interaction.customId.split(':')[2];
        const roster = getAutopostRoster(token);

        if (!roster) {
          const rosters = listAutopostRosters(interaction.guild.id);
          return interaction.update({
            content: 'That autopost no longer exists — it may have already been removed.',
            embeds: [buildAutopostSettingsEmbed(interaction.guild, rosters)],
            components: buildAutopostSettingsComponents(rosters),
          });
        }

        const session = autopostWizardStore.startSession(interaction.guild.id, interaction.user.id, {
          editingToken: token,
          channelId: roster.channelId,
          scheduleType: roster.scheduleType || 'daily',
          hour: roster.hour,
          titleRaw: roster.title || '',
          descriptionRaw: roster.description || '',
          categorySlotsRaw: `${roster.category || ''}, ${roster.mainSlots}, ${roster.subSlots}`,
          minuteLockRaw: roster.lockAfterMinutes != null ? `${roster.minute}, ${roster.lockAfterMinutes}` : `${roster.minute}`,
          thumbnailRaw: roster.thumbnail || '',
        });
        return interaction.update({
          embeds: [buildAutopostChannelStepEmbed(session)],
          components: buildAutopostChannelStepComponents(session),
        });
      }

      if (interaction.customId.startsWith('panel:autopostRemove:')) {
        const token = interaction.customId.split(':')[2];
        const roster = getAutopostRoster(token);

        if (!roster) {
          const rosters = listAutopostRosters(interaction.guild.id);
          return interaction.update({
            content: 'That autopost no longer exists — it may have already been removed.',
            embeds: [buildAutopostSettingsEmbed(interaction.guild, rosters)],
            components: buildAutopostSettingsComponents(rosters),
          });
        }

        return interaction.update({
          embeds: [buildAutopostResetConfirmEmbed(interaction.guild, roster)],
          components: buildAutopostResetConfirmComponents(token),
        });
      }

      if (interaction.customId.startsWith('panel:confirmResetAutopost:')) {
        const token = interaction.customId.split(':')[2];
        deleteAutopostRoster(token);
        const rosters = listAutopostRosters(interaction.guild.id);
        return interaction.update({
          content: '✅ Autopost config deleted — it will no longer post daily.',
          embeds: [buildAutopostSettingsEmbed(interaction.guild, rosters)],
          components: buildAutopostSettingsComponents(rosters),
        });
      }

      if (interaction.customId === 'panel:autopostWizard:skipChannel') {
        const session = autopostWizardStore.getSession(interaction.guild.id, interaction.user.id);
        if (!session || !session.channelId) {
          return interaction.reply({ content: 'No channel set yet — please select one.', ephemeral: true });
        }
        return interaction.update({
          embeds: [buildAutopostScheduleTypeStepEmbed(session)],
          components: buildAutopostScheduleTypeStepComponents(session),
        });
      }

      if (interaction.customId === 'panel:autopostWizard:skipScheduleType') {
        const session = autopostWizardStore.getSession(interaction.guild.id, interaction.user.id);
        if (!session || !session.scheduleType) {
          return interaction.reply({ content: 'No schedule type set yet — please select one.', ephemeral: true });
        }
        if (session.scheduleType === 'hourly') {
          return interaction.showModal(buildAutopostWizardModal(session));
        }
        return interaction.update({
          embeds: [buildAutopostHourStepEmbed(session)],
          components: buildAutopostHourStepComponents(session),
        });
      }

      if (interaction.customId === 'panel:autopostWizard:skipHour') {
        const session = autopostWizardStore.getSession(interaction.guild.id, interaction.user.id);
        if (!session || session.hour == null) {
          return interaction.reply({ content: 'No hour set yet — please select one.', ephemeral: true });
        }
        return interaction.showModal(buildAutopostWizardModal(session));
      }

      if (interaction.customId === 'panel:autopostWizard:cancel') {
        autopostWizardStore.endSession(interaction.guild.id, interaction.user.id);
        const rosters = listAutopostRosters(interaction.guild.id);
        return interaction.update({
          content: 'Cancelled — no changes made.',
          embeds: [buildAutopostSettingsEmbed(interaction.guild, rosters)],
          components: buildAutopostSettingsComponents(rosters),
        });
      }

      if (interaction.customId === 'panel:autoReactSettings' || interaction.customId === 'panel:refreshAutoReactSettings') {
        const rules = autoReactStore.listRules(interaction.guild.id);
        if (interaction.customId === 'panel:autoReactSettings' && isOnV2DashboardMessage(interaction)) {
          return interaction.reply({
            embeds: [buildAutoReactSettingsEmbed(interaction.guild, rules)],
            components: buildAutoReactSettingsComponents(rules),
            flags: MessageFlags.Ephemeral,
          });
        }
        // Refresh button, or "Back" from within the classic Auto-React
        // sub-panel's own detail/wizard screens — internal navigation.
        return interaction.update({
          embeds: [buildAutoReactSettingsEmbed(interaction.guild, rules)],
          components: buildAutoReactSettingsComponents(rules),
        });
      }

      if (interaction.customId === 'panel:addAutoReact') {
        const session = autoReactWizardStore.startSession(interaction.guild.id, interaction.user.id);
        return interaction.update({
          embeds: [buildAutoReactTriggerStepEmbed(session)],
          components: buildAutoReactTriggerStepComponents(),
        });
      }

      if (interaction.customId === 'panel:autoReactWizard:allChannels') {
        const session = autoReactWizardStore.updateSession(interaction.guild.id, interaction.user.id, { channelId: null });
        return interaction.showModal(buildAutoReactWizardModal(session));
      }

      if (interaction.customId === 'panel:autoReactWizard:cancel') {
        autoReactWizardStore.endSession(interaction.guild.id, interaction.user.id);
        const rules = autoReactStore.listRules(interaction.guild.id);
        return interaction.update({
          content: 'Cancelled — no changes made.',
          embeds: [buildAutoReactSettingsEmbed(interaction.guild, rules)],
          components: buildAutoReactSettingsComponents(rules),
        });
      }

      if (interaction.customId.startsWith('panel:autoReactRuleEdit:')) {
        const ruleId = interaction.customId.split(':')[2];
        const rules = autoReactStore.listRules(interaction.guild.id);
        const rule = rules.find((r) => r.id === ruleId);

        if (!rule) {
          return interaction.update({
            content: 'That rule no longer exists — it may have already been removed.',
            embeds: [buildAutoReactSettingsEmbed(interaction.guild, rules)],
            components: buildAutoReactSettingsComponents(rules),
          });
        }

        const session = autoReactWizardStore.startSession(interaction.guild.id, interaction.user.id, {
          editingId: rule.id,
          trigger: rule.trigger,
          matchAll: rule.matchAll,
          channelId: rule.channelId,
          emojisRaw: (rule.emojis || []).map((e) => e.raw).join(' '),
          keywordsRaw: (rule.keywords || []).join(', '),
        });
        return interaction.update({
          embeds: [buildAutoReactTriggerStepEmbed(session)],
          components: buildAutoReactTriggerStepComponents(),
        });
      }

      if (interaction.customId.startsWith('panel:autoReactRuleRemove:')) {
        const ruleId = interaction.customId.split(':')[2];
        const rules = autoReactStore.listRules(interaction.guild.id);
        const rule = rules.find((r) => r.id === ruleId);

        if (!rule) {
          return interaction.update({
            content: 'That rule no longer exists — it may have already been removed.',
            embeds: [buildAutoReactSettingsEmbed(interaction.guild, rules)],
            components: buildAutoReactSettingsComponents(rules),
          });
        }

        return interaction.update({
          embeds: [buildAutoReactRemoveConfirmEmbed(interaction.guild, rule)],
          components: buildAutoReactRemoveConfirmComponents(ruleId),
        });
      }

      if (interaction.customId.startsWith('panel:confirmRemoveAutoReact:')) {
        const ruleId = interaction.customId.split(':')[2];
        autoReactStore.removeRule(interaction.guild.id, ruleId);
        const rules = autoReactStore.listRules(interaction.guild.id);
        return interaction.update({
          content: '✅ Auto-react rule removed.',
          embeds: [buildAutoReactSettingsEmbed(interaction.guild, rules)],
          components: buildAutoReactSettingsComponents(rules),
        });
      }

      if (interaction.customId === 'panel:editWelcomeMsg') {
        const settings = getGuildSettings(interaction.guild.id);
        const modal = new ModalBuilder().setCustomId('panel:welcomeMsgModal').setTitle('Edit Welcome Message');
        const input = new TextInputBuilder()
          .setCustomId('message')
          .setLabel('Message ({user}, {server}, {memberCount})')
          .setStyle(TextInputStyle.Paragraph)
          .setValue(settings.welcomeMessage)
          .setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        return interaction.showModal(modal);
      }
    }

    // ---------- Dashboard: upcoming board title/color modal submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'panel:upcomingBoardTitleColorModal') {
      const title = interaction.fields.getTextInputValue('title').trim() || '📅 Upcoming Rosters';
      const colorRaw = interaction.fields.getTextInputValue('color').trim().replace(/^#/, '');
      const colorParsed = /^[0-9a-fA-F]{6}$/.test(colorRaw) ? parseInt(colorRaw, 16) : null;

      setGuildSettings(interaction.guild.id, {
        upcomingBoardTitle: title,
        ...(colorParsed !== null ? { upcomingBoardColor: colorParsed } : {}),
      });
      await refreshUpcomingBoard(interaction.client, interaction.guild.id).catch(() => null);

      if (colorRaw && colorParsed === null) {
        return interaction.reply({ content: 'Title updated, but that color wasn\'t a valid 6-digit hex code, so color was left as-is.', ephemeral: true });
      }
      return interaction.reply({ content: 'Board title/color updated.', ephemeral: true });
    }

    // ---------- Dashboard: upcoming board header/footer modal submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'panel:upcomingBoardTextModal') {
      const header = interaction.fields.getTextInputValue('header').trim();
      const footer = interaction.fields.getTextInputValue('footer').trim();

      setGuildSettings(interaction.guild.id, {
        upcomingBoardHeaderText: header || null,
        upcomingBoardFooterText: footer || null,
      });
      await refreshUpcomingBoard(interaction.client, interaction.guild.id).catch(() => null);
      return interaction.reply({ content: 'Board header/footer updated.', ephemeral: true });
    }

    // ---------- Dashboard: welcome message modal submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'panel:welcomeMsgModal') {
      const message = interaction.fields.getTextInputValue('message');
      setGuildSettings(interaction.guild.id, { welcomeMessage: message });
      return interaction.reply({ content: 'Welcome message updated.', ephemeral: true });
    }

    // ---------- Dashboard: Reaction Approval format+emojis modal submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'panel:reactionApprovalConfigModal') {
      const currentSettings = getGuildSettings(interaction.guild.id);
      const triggerType = currentSettings.reactionApprovalTriggerType;

      const pendingRaw = interaction.fields.getTextInputValue('pendingEmoji');
      const approvedRaw = interaction.fields.getTextInputValue('approvedEmoji');
      const rejectedRaw = interaction.fields.getTextInputValue('rejectedEmoji');

      const [pendingEmoji] = parseEmojiList(pendingRaw);
      const [approvedEmoji] = parseEmojiList(approvedRaw);
      const [rejectedEmoji] = parseEmojiList(rejectedRaw);

      if (!pendingEmoji || !approvedEmoji || !rejectedEmoji) {
        return interaction.reply({ content: "I couldn't find an emoji in one of those fields — try again with a single emoji in each.", ephemeral: true });
      }

      const patch = {
        reactionApprovalPendingEmoji: pendingEmoji,
        reactionApprovalApprovedEmoji: approvedEmoji,
        reactionApprovalRejectedEmoji: rejectedEmoji,
      };
      let confirmationExtra = '';

      if (triggerType === 'format') {
        const formatTemplate = interaction.fields.getTextInputValue('formatTemplate').trim();
        if (!formatTemplate) {
          return interaction.reply({ content: "The format template can't be empty.", ephemeral: true });
        }
        patch.reactionApprovalFormatTemplate = formatTemplate;
        confirmationExtra = 'Format template updated. ';
      } else if (triggerType === 'keyword' || triggerType === 'image_keyword') {
        const keywordsRaw = interaction.fields.getTextInputValue('keywords');
        const keywords = keywordsRaw.split(',').map((k) => k.trim()).filter(Boolean);
        if (!keywords.length) {
          return interaction.reply({ content: "I couldn't find any keywords in that.", ephemeral: true });
        }
        const matchModeRaw = interaction.fields.getTextInputValue('matchMode').trim().toLowerCase();
        patch.reactionApprovalKeywords = keywords;
        patch.reactionApprovalMatchAll = matchModeRaw === 'all';
        confirmationExtra = `Keywords updated (${patch.reactionApprovalMatchAll ? 'ALL' : 'ANY'} mode). `;
      }
      // 'any' / 'image' need nothing beyond the 3 emojis, already in patch.

      const settings = setGuildSettings(interaction.guild.id, patch);

      return interaction.reply({
        content: `${confirmationExtra}Emojis: ${pendingEmoji.raw} pending, ${approvedEmoji.raw} approved, ${rejectedEmoji.raw} rejected.`,
        embeds: [buildReactionApprovalSettingsEmbed(interaction.guild, settings)],
        components: buildReactionApprovalSettingsComponents(settings),
        ephemeral: true,
      });
    }

    // ---------- Giveaways: creation wizard final popup submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'panel:giveawayCreateModal') {
      const session = giveawayWizardStore.getSession(interaction.guild.id, interaction.user.id);
      if (!session || !session.channelId) {
        return interaction.reply({
          content: 'That giveaway creation session expired — open Giveaways and press Create Giveaway again.',
          ephemeral: true,
        });
      }

      const prize = interaction.fields.getTextInputValue('prize').trim();
      const durationRaw = interaction.fields.getTextInputValue('duration').trim();
      const winnersRaw = interaction.fields.getTextInputValue('winners').trim();

      const durationMs = parseDuration(durationRaw);
      if (!durationMs) {
        return interaction.reply({
          content: `❌ Couldn't parse "${durationRaw}" as a duration. Try something like \`30m\`, \`2h\`, or \`1d12h\`.`,
          ephemeral: true,
        });
      }

      const winnerCount = parseInt(winnersRaw, 10);
      if (!Number.isInteger(winnerCount) || winnerCount < 1) {
        return interaction.reply({ content: '❌ Number of winners must be a whole number of 1 or more.', ephemeral: true });
      }

      const channel = await interaction.guild.channels.fetch(session.channelId).catch(() => null);
      if (!channel) {
        return interaction.reply({ content: "❌ That channel couldn't be found — it may have been deleted. Try again.", ephemeral: true });
      }

      const settings = getGuildSettings(interaction.guild.id);
      await createAndPostGiveaway({
        channel, guild: interaction.guild, settings, prize, winnerCount, durationMs, organiserId: interaction.user.id,
      });
      giveawayWizardStore.endSession(interaction.guild.id, interaction.user.id);

      const giveaways = listGiveaways(interaction.guild.id);
      return interaction.reply({
        content: `🎉 Giveaway for **${prize}** posted in ${channel} — ends in ${formatDuration(durationMs)} with ${winnerCount} winner(s).`,
        embeds: [buildGiveawaySettingsEmbed(interaction.guild, giveaways, settings)],
        components: buildGiveawaySettingsComponents(giveaways),
        ephemeral: true,
      });
    }

    // ---------- Giveaways: join-button customization submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'panel:giveawayCustomizeButtonModal') {
      const label = interaction.fields.getTextInputValue('label').trim();
      const emoji = interaction.fields.getTextInputValue('emoji').trim();

      if (!label) {
        return interaction.reply({ content: "❌ The button label can't be empty.", ephemeral: true });
      }

      const settings = setGuildSettings(interaction.guild.id, {
        giveawayJoinButtonLabel: label,
        giveawayJoinButtonEmoji: emoji || null,
      });

      const giveaways = listGiveaways(interaction.guild.id);
      return interaction.reply({
        content: `✅ Join button updated: ${emoji ? `${emoji} ` : ''}${label}. Active giveaway messages will pick this up next time they're updated (End/Reroll), or immediately for any new giveaway.`,
        embeds: [buildGiveawaySettingsEmbed(interaction.guild, giveaways, settings)],
        components: buildGiveawaySettingsComponents(giveaways),
        ephemeral: true,
      });
    }

    // ---------- Giveaways: message template text submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'panel:giveawayEditTemplateTextModal') {
      const title = interaction.fields.getTextInputValue('title').trim();
      const description = interaction.fields.getTextInputValue('description').trim();
      const footer = interaction.fields.getTextInputValue('footer').trim();
      const colorRaw = interaction.fields.getTextInputValue('color').trim().replace(/^#/, '');

      let color = null;
      if (colorRaw) {
        if (!/^[0-9a-fA-F]{6}$/.test(colorRaw)) {
          return interaction.reply({
            content: '❌ Color must be a 6-digit hex code, e.g. `fee75c` or `#fee75c`.',
            ephemeral: true,
          });
        }
        color = parseInt(colorRaw, 16);
      }

      const settings = setGuildSettings(interaction.guild.id, {
        giveawayEmbedTitle: title || null,
        giveawayEmbedDescription: description || null,
        giveawayEmbedFooter: footer || null,
        giveawayEmbedColor: color,
      });

      return interaction.reply({
        content: '✅ Giveaway message template updated. Active giveaways will pick this up next time they\'re updated (End/Reroll), or immediately for any new giveaway. Use Preview to check it.',
        embeds: [buildGiveawayTemplateEmbed(interaction.guild, settings)],
        components: buildGiveawayTemplateComponents(),
        ephemeral: true,
      });
    }

    // ---------- Giveaways: message template images submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'panel:giveawayEditTemplateImagesModal') {
      const thumbnail = interaction.fields.getTextInputValue('thumbnail').trim();
      const image = interaction.fields.getTextInputValue('image').trim();

      const isValidUrl = (url) => !url || /^https?:\/\/\S+$/i.test(url);
      if (!isValidUrl(thumbnail) || !isValidUrl(image)) {
        return interaction.reply({
          content: '❌ Image URLs must start with `http://` or `https://` (or leave the field blank to clear it).',
          ephemeral: true,
        });
      }

      const settings = setGuildSettings(interaction.guild.id, {
        giveawayEmbedThumbnail: thumbnail || null,
        giveawayEmbedImage: image || null,
      });

      return interaction.reply({
        content: '✅ Giveaway images updated. Use Preview to check them.',
        embeds: [buildGiveawayTemplateEmbed(interaction.guild, settings)],
        components: buildGiveawayTemplateComponents(),
        ephemeral: true,
      });
    }

    // ---------- Dashboard: auto-react wizard final popup submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'panel:autoReactWizardModal') {
      const session = autoReactWizardStore.getSession(interaction.guild.id, interaction.user.id);
      if (!session || !session.trigger) {
        return interaction.reply({
          content: 'That rule-building session expired — open Auto-React Settings and press Add Rule (or Edit) again.',
          ephemeral: true,
        });
      }

      const emojis = parseEmojiList(interaction.fields.getTextInputValue('emojis'));
      if (!emojis.length) {
        return interaction.reply({ content: "I couldn't find any emojis in that.", ephemeral: true });
      }

      let keywords = [];
      if (AUTOREACT_KEYWORD_TRIGGERS.has(session.trigger)) {
        // Field is TextInputStyle.Paragraph (multi-line), so users naturally
        // put one pattern per line - split on commas AND newlines, not just
        // commas, or a multi-line entry collapses into one unmatchable
        // keyword containing literal \n characters.
        keywords = interaction.fields.getTextInputValue('keywords').split(/[,\n]+/).map((k) => k.trim()).filter(Boolean);
        if (!keywords.length) {
          return interaction.reply({ content: "I couldn't find any keywords in that.", ephemeral: true });
        }
      }

      // "Editing" a rule is implemented as delete-old + create-new, since the
      // store only exposes addRule/removeRule (no in-place update) - the rule
      // gets a fresh id, which is fine, nothing else references rule ids
      // long-term.
      if (session.editingId) {
        autoReactStore.removeRule(interaction.guild.id, session.editingId);
      }

      const rule = autoReactStore.addRule(interaction.guild.id, {
        channelId: session.channelId || null,
        trigger: session.trigger,
        keywords,
        matchAll: session.matchAll,
        emojis,
        createdBy: interaction.user.id,
      });

      autoReactWizardStore.endSession(interaction.guild.id, interaction.user.id);

      return interaction.reply({
        content: `✅ ${session.editingId ? 'Updated' : 'Added'} rule: ${describeRule(rule, interaction.guild)}\n\n` +
          'Open `/panel` → Auto-React Settings again to see the updated list.',
        ephemeral: true,
      });
    }

    // ---------- Dashboard: autopost wizard final popup submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'panel:autopostWizardModal') {
      const session = autopostWizardStore.getSession(interaction.guild.id, interaction.user.id);
      const scheduleType = session?.scheduleType === 'hourly' ? 'hourly' : 'daily';
      const missingHour = scheduleType === 'daily' && session?.hour == null;

      if (!session || !session.channelId || missingHour) {
        return interaction.reply({
          content: 'That autopost setup session expired — open Autopost Settings and press Add Autopost (or Edit) again.',
          ephemeral: true,
        });
      }

      const channel = await interaction.guild.channels.fetch(session.channelId).catch(() => null);
      if (!channel) {
        autopostWizardStore.endSession(interaction.guild.id, interaction.user.id);
        return interaction.reply({ content: "That channel no longer exists — please start over from Autopost Settings.", ephemeral: true });
      }

      const title = interaction.fields.getTextInputValue('title').trim();
      if (!title) {
        return interaction.reply({ content: 'Title is required.', ephemeral: true });
      }
      const description = interaction.fields.getTextInputValue('description').trim();

      // "Category, Main slots, Sub slots" — merged into one field so the
      // modal (capped at 5 inputs) has room for the Thumbnail field below.
      const [categoryRaw, mainRaw, subRaw] = interaction.fields.getTextInputValue('categorySlots').split(',').map((s) => s.trim());
      const category = categoryRaw || '';
      const mainSlots = Math.max(1, parseInt(mainRaw, 10) || 10);
      const subSlots = Math.max(0, parseInt(subRaw, 10) || 0);

      // "Minute (0-59), Lock-after mins" — one field so minute can be any
      // value 0-59 (a dropdown tops out at 25 options, not enough for 60
      // minutes) while keeping the modal at 5 fields total.
      const [minuteRaw, lockAfterRaw] = interaction.fields.getTextInputValue('minuteLock').split(',').map((s) => s.trim());
      const minute = Math.min(59, Math.max(0, parseInt(minuteRaw, 10) || 0));
      const lockAfterOverride = !lockAfterRaw ? null : Math.max(0, parseInt(lockAfterRaw, 10) || 0);

      // Per-roster override, falling back to the server default set via
      // /roster-lock-time, same as the original /event autopost create command.
      const guildSettings = getGuildSettings(interaction.guild.id);
      const lockAfterMinutes = lockAfterOverride ?? guildSettings.rosterAutoLockMinutes ?? 15;

      const thumbnailRaw = interaction.fields.getTextInputValue('thumbnail').trim();
      const thumbnail = thumbnailRaw || null;

      const scheduleDescription = scheduleType === 'hourly'
        ? `every hour at :${String(minute).padStart(2, '0')}`
        : `daily at ${String(session.hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

      const rosterPatch = {
        channelId: channel.id,
        title,
        description,
        category,
        mainSlots,
        subSlots,
        scheduleType,
        hour: scheduleType === 'daily' ? session.hour : null,
        minute,
        lockAfterMinutes,
        thumbnail,
      };

      // Editing patches the existing roster in place (preserves hostId/hostTag/
      // lastPostedDate/lastPostedHourKey); creating writes a brand-new token.
      // Switching schedule type clears the other type's "already posted"
      // tracker so the new schedule fires on its own next tick instead of
      // being blocked by a stale guard from the old type.
      if (session.editingToken) {
        const updated = updateAutopostRoster(session.editingToken, {
          ...rosterPatch,
          ...(scheduleType === 'hourly' ? { lastPostedHourKey: null } : { lastPostedDate: null }),
        });

        if (!updated) {
          autopostWizardStore.endSession(interaction.guild.id, interaction.user.id);
          return interaction.reply({ content: 'That autopost no longer exists — it may have already been removed.', ephemeral: true });
        }
      } else {
        const autopostToken = `autopost-${Date.now()}-${interaction.user.id}`;
        saveAutopostRoster(autopostToken, {
          guildId: interaction.guild.id,
          hostId: interaction.user.id,
          hostTag: interaction.user.tag,
          ...rosterPatch,
          lastPostedDate: null, // set once the scheduler posts it the first time
          lastPostedHourKey: null,
        });
      }

      const wasEditing = Boolean(session.editingToken);
      autopostWizardStore.endSession(interaction.guild.id, interaction.user.id);

      // Roster schedule/details just changed — update the board now instead
      // of waiting for the next periodic refresh.
      await refreshUpcomingBoard(interaction.client, interaction.guild.id).catch(() => null);

      return interaction.reply({
        content: `✅ ${wasEditing ? 'Updated' : 'Created'} "${title}" — posts in ${channel} ${scheduleDescription} London time.\n\n` +
          'Open `/panel` → Autopost Settings to see it.',
        ephemeral: true,
      });
    }

    // ---------- /bot-config: presence status select ----------
    if (interaction.isStringSelectMenu() && interaction.customId === 'botconfig:statusSelect') {
      const config = setBotConfig({ status: interaction.values[0] });
      applyBotPresence(interaction.client, config);
      return interaction.update(buildBotConfigPayload(config, interaction.client));
    }

    // ---------- /bot-config: activity type select ----------
    // "Clear Activity" applies immediately; every other option needs the
    // activity text, which only fits in a modal (select menus are text-free).
    if (interaction.isStringSelectMenu() && interaction.customId === 'botconfig:activityTypeSelect') {
      const chosen = interaction.values[0];

      if (chosen === 'clear') {
        const config = setBotConfig({ activityType: null, activityText: '' });
        applyBotPresence(interaction.client, config);
        return interaction.update(buildBotConfigPayload(config, interaction.client));
      }

      const modal = new ModalBuilder()
        .setCustomId(`botconfig:activityTextModal:${chosen}`)
        .setTitle(`Set "${chosen}" Activity`);

      const textInput = new TextInputBuilder()
        .setCustomId('activityText')
        .setLabel('Activity text')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder(chosen === 'Custom' ? 'e.g. Ask me anything!' : 'e.g. with your server')
        .setValue(getBotConfig().activityText || '')
        .setRequired(true)
        .setMaxLength(128);

      modal.addComponents(new ActionRowBuilder().addComponents(textInput));
      return interaction.showModal(modal);
    }

    // ---------- /bot-config: activity text modal submit ----------
    if (interaction.isModalSubmit() && interaction.customId.startsWith('botconfig:activityTextModal:')) {
      const activityType = interaction.customId.split(':')[2];
      const activityText = interaction.fields.getTextInputValue('activityText').trim();

      if (!activityText) {
        return interaction.reply({ content: 'Activity text cannot be empty.', ephemeral: true });
      }

      const config = setBotConfig({ activityType, activityText });
      applyBotPresence(interaction.client, config);

      return interaction.reply({
        content: `✅ Activity set to "${ACTIVITY_TYPE_LABELS_FOR_REPLY(activityType)} ${activityText}". Run \`/bot-config\` again to see the updated panel.`,
        ephemeral: true,
      });
    }

    // ---------- /bot-config: edit username button ----------
    if (interaction.isButton() && interaction.customId === 'botconfig:editUsername') {
      const modal = new ModalBuilder()
        .setCustomId('botconfig:usernameModal')
        .setTitle('Change Bot Username');

      const usernameInput = new TextInputBuilder()
        .setCustomId('username')
        .setLabel('New username')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder(interaction.client.user.username)
        .setValue(interaction.client.user.username)
        .setRequired(true)
        .setMinLength(2)
        .setMaxLength(32);

      modal.addComponents(new ActionRowBuilder().addComponents(usernameInput));
      return interaction.showModal(modal);
    }

    // ---------- /bot-config: username modal submit ----------
    // Discord heavily rate-limits username changes (2 per hour) - surface
    // that specific failure clearly instead of a generic error.
    if (interaction.isModalSubmit() && interaction.customId === 'botconfig:usernameModal') {
      const newUsername = interaction.fields.getTextInputValue('username').trim();

      if (newUsername === interaction.client.user.username) {
        return interaction.reply({ content: 'That\u2019s already the bot\u2019s current username.', ephemeral: true });
      }

      await interaction.deferReply({ ephemeral: true });

      try {
        const updatedUser = await interaction.client.user.setUsername(newUsername);
        setBotConfig({ lastUsername: updatedUser.username });
        return interaction.editReply({ content: `✅ Username changed to **${updatedUser.username}**.` });
      } catch (err) {
        const rateLimited = err?.code === 50035 || /rate.?limit/i.test(err?.message || '');
        console.error('[bot-config] setUsername failed:', err);
        return interaction.editReply({
          content: rateLimited
            ? '⏳ Discord rate-limits username changes to 2 per hour — try again later.'
            : `❌ Couldn't change the username: ${err.message || 'unknown error'}`,
        });
      }
    }

    // ---------- /bot-config: edit avatar button ----------
    if (interaction.isButton() && interaction.customId === 'botconfig:editAvatar') {
      const modal = new ModalBuilder()
        .setCustomId('botconfig:avatarModal')
        .setTitle('Change Bot Avatar');

      const urlInput = new TextInputBuilder()
        .setCustomId('avatarUrl')
        .setLabel('Direct image URL (png/jpg/gif)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('https://example.com/image.png')
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(urlInput));
      return interaction.showModal(modal);
    }

    // ---------- /bot-config: avatar modal submit ----------
    if (interaction.isModalSubmit() && interaction.customId === 'botconfig:avatarModal') {
      const avatarUrl = interaction.fields.getTextInputValue('avatarUrl').trim();

      if (!/^https?:\/\/.+\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(avatarUrl)) {
        return interaction.reply({
          content: '❌ That doesn\u2019t look like a direct image URL (must end in .png, .jpg, .jpeg, .gif, or .webp).',
          ephemeral: true,
        });
      }

      await interaction.deferReply({ ephemeral: true });

      try {
        await interaction.client.user.setAvatar(avatarUrl);
        setBotConfig({ lastAvatarUrl: avatarUrl });
        return interaction.editReply({ content: '✅ Avatar updated.' });
      } catch (err) {
        console.error('[bot-config] setAvatar failed:', err);
        return interaction.editReply({
          content: `❌ Couldn't change the avatar: ${err.message || 'unknown error'}. Make sure the URL is a direct, publicly accessible image link.`,
        });
      }
    }

    // ---------- /bot-config: refresh button ----------
    if (interaction.isButton() && interaction.customId === 'botconfig:refresh') {
      const config = getBotConfig();
      return interaction.update(buildBotConfigPayload(config, interaction.client));
    }
  },
};

// Small label lookup used only in the activity-text modal submit reply above
// - separate from botConfigBuilder's internal map since this one's just for
// human-readable confirmation text, not for rendering the panel.
function ACTIVITY_TYPE_LABELS_FOR_REPLY(activityType) {
  const labels = { Playing: 'Playing', Watching: 'Watching', Listening: 'Listening to', Competing: 'Competing in', Custom: '' };
  return labels[activityType] ?? activityType;
}
