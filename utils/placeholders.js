// Resolves %placeholder% tokens used in the /panel > Giveaways > Message
// Template fields (title, description, footer, thumbnail/image URLs).
//
// Two families of placeholders:
//   - Giveaway-specific: data about the particular giveaway being rendered.
//   - Global: bot/server/time info, the same no matter which giveaway.
//
// Unrecognized %tokens% are left untouched rather than silently blanked, so
// a typo in a template is visible in the preview instead of just vanishing.

function giveawaySpecificValues(giveaway) {
  const winnerCount = giveaway.winnerCount ?? 0;
  const enteredCount = giveaway.entries?.length ?? 0;
  return {
    prize: giveaway.prize || '',
    // Discord renders <t:...:F> client-side in the viewer's own timezone —
    // this is what "Discord will automatically format the timestamp" means.
    endAtDiscordFormation: giveaway.endAt ? `<t:${Math.floor(giveaway.endAt / 1000)}:F>` : '',
    endAt: giveaway.endAt ? new Date(giveaway.endAt).toUTCString() : '',
    winners: `${winnerCount}`,
    // Reserved for a future sponsor-link field on the giveaway record
    // (not part of the data model yet) — always empty for now.
    sponsorLink: giveaway.sponsorLink || '',
    organiser: giveaway.organiserId ? `<@${giveaway.organiserId}>` : '',
    enteredCount: `${enteredCount}`,
    // Same as enteredCount until the requirements engine (blacklist/
    // whitelist channels, role requirements) can invalidate some entries.
    entryCount: `${enteredCount}`,
  };
}

function globalValues(guild) {
  const client = guild?.client;
  const bot = client?.user;
  const now = Math.floor(Date.now() / 1000);
  return {
    botName: bot?.username || '',
    botID: bot?.id || '',
    botAvatar: bot?.displayAvatarURL?.() || '',
    botTag: bot?.tag || '',
    botMention: bot ? `<@${bot.id}>` : '',
    guildName: guild?.name || '',
    guildID: guild?.id || '',
    guildIcon: guild?.iconURL?.() || '',
    timestamp: `<t:${now}:f>`,
    shortTime: `<t:${now}:t>`,
    longTime: `<t:${now}:T>`,
    shortDate: `<t:${now}:d>`,
    longDate: `<t:${now}:D>`,
    shortDateTime: `<t:${now}:f>`,
    longDateTime: `<t:${now}:F>`,
    relativeTime: `<t:${now}:R>`,
  };
}

/**
 * Replaces every %placeholder% in `text` with its resolved value.
 * `context.giveaway` is optional (omit for a template preview with no real
 * giveaway yet); `context.guild` is used for guild + bot info.
 */
function resolveGiveawayPlaceholders(text, { giveaway, guild } = {}) {
  if (!text) return text;
  const values = { ...(giveaway ? giveawaySpecificValues(giveaway) : {}), ...globalValues(guild) };
  return text.replace(/%([a-zA-Z]+)%/g, (match, key) => (key in values ? values[key] : match));
}

module.exports = { resolveGiveawayPlaceholders };
