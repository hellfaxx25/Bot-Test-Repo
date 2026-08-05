const { Events, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { listRules } = require('../utils/autoReactStore');
const { ruleMatches, applyReactions, templateToRegex } = require('../utils/autoReactMatcher');
const { getGuildSettings, saveReactionApproval, findPendingReactionApproval } = require('../utils/db');

// Reaction Approval: checks a submitted message against the admin-configured
// trigger type (any message / has image / keyword(s) / image+keyword(s) / a
// custom format template). Valid submissions get the "pending" reaction and
// a review request in the approval channel; invalid ones just get the
// "rejected" reaction. See the `reactionapproval:approve/reject` handlers in
// interactionCreate.js for what happens once an HC/Admin reviews it.
function messageMatchesReactionApprovalRule(settings, message) {
  const { reactionApprovalTriggerType: triggerType } = settings;

  if (triggerType === 'format') {
    if (!settings.reactionApprovalFormatTemplate) return false;
    return templateToRegex(settings.reactionApprovalFormatTemplate).test(message.content || '');
  }

  // 'any' / 'image' / 'keyword' / 'image_keyword' - reuse Auto-React's own
  // matching logic by building a one-off "rule" shaped the way it expects.
  // channelId is left null since the source-channel check already happened
  // by the time this runs.
  return ruleMatches(
    {
      trigger: triggerType,
      keywords: settings.reactionApprovalKeywords || [],
      matchAll: settings.reactionApprovalMatchAll === true,
      channelId: null,
    },
    message,
  );
}

// Is enough configured for this trigger type to safely evaluate a message?
function reactionApprovalConfigComplete(settings) {
  const { reactionApprovalTriggerType: triggerType } = settings;
  if (!triggerType) return false;
  if (triggerType === 'format' && !settings.reactionApprovalFormatTemplate) return false;
  if ((triggerType === 'keyword' || triggerType === 'image_keyword') && !settings.reactionApprovalKeywords?.length) return false;
  return true;
}

async function handleReactionApproval(message) {
  const settings = getGuildSettings(message.guild.id);
  if (!settings.reactionApprovalEnabled) return;

  const {
    reactionApprovalSourceChannelId,
    reactionApprovalChannelId,
    reactionApprovalPendingEmoji,
    reactionApprovalApprovedEmoji,
    reactionApprovalRejectedEmoji,
  } = settings;

  // Needs every piece configured to safely run.
  if (
    !reactionApprovalSourceChannelId ||
    !reactionApprovalChannelId ||
    !reactionApprovalPendingEmoji ||
    !reactionApprovalApprovedEmoji ||
    !reactionApprovalRejectedEmoji ||
    !reactionApprovalConfigComplete(settings)
  ) return;

  if (message.channelId !== reactionApprovalSourceChannelId) return;

  const isValid = messageMatchesReactionApprovalRule(settings, message);

  if (!isValid) {
    await applyReactions(message, [reactionApprovalRejectedEmoji]);
    return;
  }

  // Guards against double-processing on a restart/race - shouldn't normally trigger.
  if (findPendingReactionApproval(message.guild.id, message.id)) return;

  await applyReactions(message, [reactionApprovalPendingEmoji]);

  const approvalChannel = await message.guild.channels.fetch(reactionApprovalChannelId).catch(() => null);
  if (!approvalChannel) {
    console.error(`[reactionApproval] Approval channel ${reactionApprovalChannelId} not found/accessible in guild ${message.guild.id}`);
    return;
  }

  const token = `ra-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const contentPreview = message.content
    ? (message.content.length > 300 ? `${message.content.slice(0, 300)}…` : message.content)
    : '*[no text content]*';

  const embed = new EmbedBuilder()
    .setColor(0xfee75c)
    .setTitle('Reaction Approval Requested')
    .setDescription(contentPreview)
    .addFields(
      { name: 'Message', value: `[Jump to message](${message.url})`, inline: true },
      { name: 'Channel', value: `${message.channel}`, inline: true },
      { name: 'Submitted by', value: `${message.author}`, inline: true },
    )
    .setFooter({ text: `Token: ${token}` })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`reactionapproval:approve:${token}`).setLabel('Approve').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`reactionapproval:reject:${token}`).setLabel('Reject').setStyle(ButtonStyle.Danger),
  );

  await approvalChannel.send({ embeds: [embed], components: [row] });

  saveReactionApproval(token, {
    guildId: message.guild.id,
    sourceChannelId: message.channelId,
    messageId: message.id,
    authorId: message.author.id,
    pendingEmojiValue: reactionApprovalPendingEmoji.value,
    pendingEmojiRaw: reactionApprovalPendingEmoji.raw,
    approvedEmojiValue: reactionApprovalApprovedEmoji.value,
    approvedEmojiRaw: reactionApprovalApprovedEmoji.raw,
    rejectedEmojiValue: reactionApprovalRejectedEmoji.value,
    rejectedEmojiRaw: reactionApprovalRejectedEmoji.raw,
    status: 'pending',
    createdAt: Date.now(),
  });
}

module.exports = {
  name: Events.MessageCreate,
  async execute(message) {
    if (!message.guild || message.author.bot) return;

    try {
      const rules = listRules(message.guild.id);
      if (rules.length) {
        // Fallback rules only fire when exactly ONE of the active rules failed
        // to match this message (not "zero matched" - see autoreact-progress-
        // summary discussion). They're kept separate and checked last.
        const fallbackRules = rules.filter((r) => r.trigger === 'fallback');
        const activeRules = rules.filter((r) => r.trigger !== 'fallback');

        let matchedCount = 0;
        for (const rule of activeRules) {
          if (ruleMatches(rule, message)) {
            matchedCount++;
            await applyReactions(message, rule.emojis);
          }
        }

        const unmatchedCount = activeRules.length - matchedCount;

        if (unmatchedCount === 1) {
          for (const rule of fallbackRules) {
            // Fallback still respects per-channel scoping, just skips content matching.
            if (rule.channelId && rule.channelId !== message.channelId) continue;
            await applyReactions(message, rule.emojis);
          }
        }
      }
    } catch (err) {
      // Never let a bad rule or a Discord API hiccup take the whole bot down.
      console.error('[autoReact] Error processing message:', err);
    }

    try {
      await handleReactionApproval(message);
    } catch (err) {
      console.error('[reactionApproval] Error processing message:', err);
    }
  },
};
