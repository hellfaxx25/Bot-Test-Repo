// Tiny JSON-file "database". No external DB needed — good for small/medium servers.
// Everything lives in /data as plain JSON so you can inspect or back it up easily.

const fs = require('fs');
const path = require('path');
const { clearGuildRules: clearAutoReactRules } = require('./autoReactStore');
const { clearSettings: clearTempVcSettings } = require('./tempVcStore');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const FILES = {
  guilds: path.join(DATA_DIR, 'guildSettings.json'),   // per-guild config (welcome, mod roles, log channel...)
  events: path.join(DATA_DIR, 'events.json'),          // every posted roster/event panel, keyed by messageId
  scheduled: path.join(DATA_DIR, 'scheduledEvents.json'), // panels waiting for their scheduled time, keyed by token
  scheduledMessages: path.join(DATA_DIR, 'scheduledMessages.json'), // plain messages waiting to be sent, keyed by token
  autopostRosters: path.join(DATA_DIR, 'autopostRosters.json'), // recurring daily roster configs, keyed by token
  warnings: path.join(DATA_DIR, 'warnings.json'),      // per-guild per-user warning history
  stats: path.join(DATA_DIR, 'stats.json'),            // per-guild per-user event attendance stats
  restartFlag: path.join(DATA_DIR, 'restartFlag.json'), // set right before an intentional /panel restart, read once on next boot
  reactionApprovals: path.join(DATA_DIR, 'reactionApprovals.json'), // pending/resolved Reaction Approval requests, keyed by token
  giveaways: path.join(DATA_DIR, 'giveaways.json'), // active/ended giveaways, keyed by token
  polls: path.join(DATA_DIR, 'polls.json'), // active/ended polls, keyed by token
};

function _read(file) {
  try {
    if (!fs.existsSync(file)) return {};
    const raw = fs.readFileSync(file, 'utf8').trim();
    return raw ? JSON.parse(raw) : {};
  } catch (err) {
    console.error(`[db] Failed to read ${file}:`, err);
    return {};
  }
}

function _write(file, data) {
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error(`[db] Failed to write ${file}:`, err);
  }
}

// The settings every guild starts with, and what "Reset to Default" restores.
const DEFAULT_GUILD_SETTINGS = {
  welcomeChannelId: null,
  welcomeMessage: 'Welcome {user} to **{server}**! You are member #{memberCount}.',
  welcomeImage: null,
  logChannelId: null,
  muteRoleId: null,
  modRoleIds: [],
  roleRequestLogChannelId: null,
  roleRequestApproveRoleId: null,
  ticketCategoryId: null,
  ticketStaffRoleId: null,
  ticketLogChannelId: null,
  ticketDmTranscriptToOpener: true,
  upcomingBoardChannelId: null,
  upcomingBoardEnabled: false,
  upcomingBoardMessageId: null,
  // Upcoming board customization — all optional, board falls back to sane
  // defaults if these are untouched.
  upcomingBoardTitle: '📅 Upcoming Rosters',
  upcomingBoardColor: 0x5865f2,
  upcomingBoardHeaderText: null,
  upcomingBoardFooterText: null,
  upcomingBoardShowSlots: false,
  upcomingBoardSortBy: 'time', // 'time' | 'channel'
  // Default minutes AFTER a roster is posted that it auto-locks (blocks both
  // join and leave). Used as the fallback when a host doesn't set the
  // lock_after option on /event create or /event autopost create. 0 disables
  // auto-lock by default — rosters would then only lock manually.
  rosterAutoLockMinutes: 15,
  // Reaction Approval: messages posted in reactionApprovalSourceChannelId are
  // checked against a rule determined by reactionApprovalTriggerType:
  //   'any'           - every message qualifies
  //   'image'         - must have an image/attachment
  //   'keyword'       - must match reactionApprovalKeywords (Auto-React's
  //                     matching logic, ANY/ALL controlled by
  //                     reactionApprovalMatchAll)
  //   'image_keyword' - image AND keywords, both of the above combined
  //   'format'        - must match reactionApprovalFormatTemplate as a whole
  //                     (Auto-React's * % ^ wildcard syntax, anchored - see
  //                     autoReactMatcher.templateToRegex)
  // Valid submissions get reactionApprovalPendingEmoji and a review request
  // in reactionApprovalChannelId; invalid ones just get
  // reactionApprovalRejectedEmoji. Once an HC/Admin approves the request, the
  // pending reaction is swapped for reactionApprovalApprovedEmoji (or
  // reactionApprovalRejectedEmoji if they reject it). All three emojis are
  // stored as { raw, value } (see autoReactMatcher.parseEmojiList).
  reactionApprovalEnabled: false,
  reactionApprovalSourceChannelId: null,
  reactionApprovalChannelId: null,
  reactionApprovalTriggerType: null, // 'any' | 'image' | 'keyword' | 'image_keyword' | 'format'
  reactionApprovalKeywords: [],
  reactionApprovalMatchAll: false,
  reactionApprovalFormatTemplate: null,
  reactionApprovalPendingEmoji: null,
  reactionApprovalApprovedEmoji: null,
  reactionApprovalRejectedEmoji: null,
  // Giveaways: cosmetic customization for the "Enter" button on every
  // giveaway message posted in this guild (per-giveaway text/behavior lives
  // in data/giveaways.json instead - see db.js's giveaway CRUD section).
  giveawayJoinButtonLabel: 'Join',
  giveawayJoinButtonEmoji: '🎉',
  // Giveaways: server-wide message template applied to every giveaway embed
  // posted in this guild. Each field is optional — null/unset falls back to
  // the built-in default in utils/giveawayBuilder.js. Supports %placeholder%
  // substitution (see utils/placeholders.js for the full list), resolved
  // fresh every time the embed is built (post, sync, or /panel preview).
  giveawayEmbedTitle: null,
  giveawayEmbedDescription: null,
  giveawayEmbedFooter: null,
  giveawayEmbedColor: null, // hex int, e.g. 0xfee75c
  giveawayEmbedThumbnail: null, // image URL, may itself contain %placeholders%
  giveawayEmbedImage: null, // image URL, may itself contain %placeholders%
  // Maintenance mode: when false, every command/interaction is blocked
  // except /panel itself, so an admin can always get back in to turn it
  // back on. Toggled via /panel > Power. Per-guild, unlike a real process
  // restart/shutdown which affects every server the bot is in.
  botEnabled: true,
};

// ---------- Guild settings ----------
function getGuildSettings(guildId) {
  const all = _read(FILES.guilds);
  return all[guildId] || { ...DEFAULT_GUILD_SETTINGS };
}

function setGuildSettings(guildId, patch) {
  const all = _read(FILES.guilds);
  all[guildId] = { ...getGuildSettings(guildId), ...patch };
  _write(FILES.guilds, all);
  return all[guildId];
}

// Wipes a guild's settings back to DEFAULT_GUILD_SETTINGS. Only touches
// guildSettings.json — events, warnings, and stats are untouched. Used
// internally by resetEverythingForGuild(); call that instead if you want an
// actual full reset (see below).
function resetGuildSettings(guildId) {
  const all = _read(FILES.guilds);
  delete all[guildId];
  _write(FILES.guilds, all);
  return { ...DEFAULT_GUILD_SETTINGS };
}

// A REAL full reset — wipes guildSettings.json *and* every other per-guild
// record this bot maintains: posted event/roster panels, scheduled
// events/messages waiting to post, recurring autopost roster configs,
// warnings, attendance stats, reaction-approval history, giveaways (active
// and ended), polls (active and ended), auto-react rules, and temp voice channel config.
// restartFlag.json is intentionally left alone — it's a global one-shot
// marker, not per-guild data.
//
// NOTE: this does not delete the actual Discord messages/channels already
// posted/created (old roster/giveaway/reaction-approval messages, or live
// temp voice channels, if any still exist, are left as-is) — only the
// underlying records. Their handlers already deal with "record no longer
// exists" gracefully (see e.g. the giveaway:enter handler); temp VCs that
// were live at reset time just stop being auto-cleaned-up since the bot no
// longer recognizes them as ones it created.
function resetEverythingForGuild(guildId) {
  const settings = resetGuildSettings(guildId);

  const purgeByGuildId = (file, guildField = 'guildId') => {
    const all = _read(file);
    let changed = false;
    for (const [key, record] of Object.entries(all)) {
      if (record?.[guildField] === guildId) {
        delete all[key];
        changed = true;
      }
    }
    if (changed) _write(file, all);
  };

  purgeByGuildId(FILES.events);
  purgeByGuildId(FILES.scheduled);
  purgeByGuildId(FILES.scheduledMessages);
  purgeByGuildId(FILES.autopostRosters);
  purgeByGuildId(FILES.reactionApprovals);
  purgeByGuildId(FILES.giveaways);
  purgeByGuildId(FILES.polls);

  // warnings.json / stats.json are nested as { [guildId]: { [userId]: ... } }
  // rather than a flat map of records, so they need a plain top-level delete
  // instead of purgeByGuildId's per-record filter.
  {
    const all = _read(FILES.warnings);
    if (all[guildId]) {
      delete all[guildId];
      _write(FILES.warnings, all);
    }
  }
  {
    const all = _read(FILES.stats);
    if (all[guildId]) {
      delete all[guildId];
      _write(FILES.stats, all);
    }
  }

  // These two live in their own JSON files outside FILES/db.js entirely,
  // each with their own top-level-keyed-by-guildId shape, hence their own
  // dedicated clear functions rather than purgeByGuildId.
  clearAutoReactRules(guildId);
  clearTempVcSettings(guildId);

  return settings;
}

// ---------- Events / rosters (already posted panels) ----------
function getEvent(messageId) {
  const all = _read(FILES.events);
  return all[messageId] || null;
}

function saveEvent(messageId, eventData) {
  const all = _read(FILES.events);
  all[messageId] = eventData;
  _write(FILES.events, all);
  return eventData;
}

function deleteEvent(messageId) {
  const all = _read(FILES.events);
  delete all[messageId];
  _write(FILES.events, all);
}

function listEvents(guildId) {
  const all = _read(FILES.events);
  return Object.entries(all)
    .filter(([, ev]) => ev.guildId === guildId)
    .map(([messageId, ev]) => ({ messageId, ...ev }));
}

// Every posted panel across every guild — used by the scheduler's auto-lock
// sweep, which needs to check all rosters regardless of guild.
function listAllEvents() {
  const all = _read(FILES.events);
  return Object.entries(all).map(([messageId, ev]) => ({ messageId, ...ev }));
}

// ---------- Scheduled events (waiting to be posted at a future time) ----------
function getScheduledEvents() {
  return _read(FILES.scheduled);
}

function getScheduledEvent(token) {
  const all = _read(FILES.scheduled);
  return all[token] || null;
}

function saveScheduledEvent(token, eventData) {
  const all = _read(FILES.scheduled);
  all[token] = eventData;
  _write(FILES.scheduled, all);
  return eventData;
}

function deleteScheduledEvent(token) {
  const all = _read(FILES.scheduled);
  delete all[token];
  _write(FILES.scheduled, all);
}

function listScheduledEvents(guildId) {
  const all = _read(FILES.scheduled);
  return Object.entries(all)
    .filter(([, ev]) => ev.guildId === guildId)
    .map(([token, ev]) => ({ token, ...ev }));
}

// ---------- Scheduled plain messages (waiting to be sent at a future time) ----------
function getScheduledMessages() {
  return _read(FILES.scheduledMessages);
}

function saveScheduledMessage(token, data) {
  const all = _read(FILES.scheduledMessages);
  all[token] = data;
  _write(FILES.scheduledMessages, all);
  return data;
}

function deleteScheduledMessage(token) {
  const all = _read(FILES.scheduledMessages);
  delete all[token];
  _write(FILES.scheduledMessages, all);
}

function listScheduledMessages(guildId) {
  const all = _read(FILES.scheduledMessages);
  return Object.entries(all)
    .filter(([, m]) => m.guildId === guildId)
    .map(([token, m]) => ({ token, ...m }));
}

// ---------- Recurring daily autopost roster configs ----------
function getAutopostRosters() {
  return _read(FILES.autopostRosters);
}

function saveAutopostRoster(token, data) {
  const all = _read(FILES.autopostRosters);
  all[token] = data;
  _write(FILES.autopostRosters, all);
  return data;
}

function deleteAutopostRoster(token) {
  const all = _read(FILES.autopostRosters);
  delete all[token];
  _write(FILES.autopostRosters, all);
}

// Single-roster lookup, used by the panel's Edit flow to prefill the wizard.
function getAutopostRoster(token) {
  const all = _read(FILES.autopostRosters);
  return all[token] || null;
}

// Patches an existing roster in place (preserves fields not passed in, e.g.
// hostId/hostTag/lastPostedDate) rather than delete+recreate, so editing a
// roster doesn't reset its "already posted today" tracking.
function updateAutopostRoster(token, patch) {
  const all = _read(FILES.autopostRosters);
  if (!all[token]) return null;
  all[token] = { ...all[token], ...patch };
  _write(FILES.autopostRosters, all);
  return all[token];
}

function listAutopostRosters(guildId) {
  const all = _read(FILES.autopostRosters);
  return Object.entries(all)
    .filter(([, r]) => r.guildId === guildId)
    .map(([token, r]) => ({ token, ...r }));
}

// ---------- Warnings ----------
function getWarnings(guildId, userId) {
  const all = _read(FILES.warnings);
  return (all[guildId] && all[guildId][userId]) || [];
}

function addWarning(guildId, userId, warning) {
  const all = _read(FILES.warnings);
  if (!all[guildId]) all[guildId] = {};
  if (!all[guildId][userId]) all[guildId][userId] = [];
  all[guildId][userId].push(warning);
  _write(FILES.warnings, all);
  return all[guildId][userId];
}

function clearWarnings(guildId, userId) {
  const all = _read(FILES.warnings);
  if (all[guildId]) delete all[guildId][userId];
  _write(FILES.warnings, all);
}

/** Returns every warned user in a guild as [{ userId, count, warnings }], sorted by count descending. */
function listWarnings(guildId) {
  const all = _read(FILES.warnings);
  const guildWarnings = all[guildId] || {};
  return Object.entries(guildWarnings)
    .map(([userId, warnings]) => ({ userId, count: warnings.length, warnings }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count);
}

// ---------- Attendance stats ----------
function getUserStats(guildId, userId) {
  const all = _read(FILES.stats);
  return (all[guildId] && all[guildId][userId]) || {
    total: 0,
    lastAttendance: null,
    categories: {}, // { "Informal": 36, "Bizwar": 8, ... }
  };
}

/** Adds one attendance record for userId under the given category (e.g. "Informal"). */
function recordAttendance(guildId, userId, category) {
  const all = _read(FILES.stats);
  if (!all[guildId]) all[guildId] = {};
  const stats = all[guildId][userId] || { total: 0, lastAttendance: null, categories: {} };

  stats.total += 1;
  stats.lastAttendance = Date.now();
  const key = category || 'Uncategorized';
  stats.categories[key] = (stats.categories[key] || 0) + 1;

  all[guildId][userId] = stats;
  _write(FILES.stats, all);
  return stats;
}

/** Wipes one user's entire attendance history in a guild (used by /panel's Stats admin tool). */
function clearUserStats(guildId, userId) {
  const all = _read(FILES.stats);
  if (all[guildId]) delete all[guildId][userId];
  _write(FILES.stats, all);
}

// ---------- Restart flag ----------
// A one-shot marker written right before the /panel "Restart Bot" button
// calls process.exit(1). On the next boot, ready.js checks for this, and if
// present, posts a "restarted successfully" message to each guild's log
// channel then clears the flag — so a normal `npm start` or a crash-recovery
// respawn (e.g. an uncaught error) stays silent, and only an intentional
// restart from the dashboard gets announced.
function getRestartFlag() {
  const data = _read(FILES.restartFlag);
  return data.active ? data : null;
}

function setRestartFlag(data) {
  const payload = { active: true, timestamp: Date.now(), ...data };
  _write(FILES.restartFlag, payload);
  return payload;
}

function clearRestartFlag() {
  _write(FILES.restartFlag, {});
}

// ---------- Reaction Approval (pending/resolved requests) ----------
// One record per trigger-emoji reaction that got sent for approval, keyed by
// a token (also embedded in the approval message's button customIds so the
// click handler can look it up). Kept around after resolution (status:
// 'approved'/'rejected') for a simple audit trail rather than deleted.
function getReactionApproval(token) {
  const all = _read(FILES.reactionApprovals);
  return all[token] || null;
}

function saveReactionApproval(token, data) {
  const all = _read(FILES.reactionApprovals);
  all[token] = data;
  _write(FILES.reactionApprovals, all);
  return all[token];
}

function updateReactionApproval(token, patch) {
  const all = _read(FILES.reactionApprovals);
  if (!all[token]) return null;
  all[token] = { ...all[token], ...patch };
  _write(FILES.reactionApprovals, all);
  return all[token];
}

// Used by messageCreate to avoid posting a second review request if one is
// already pending for this exact submitted message (shouldn't normally
// happen since messageCreate only fires once per message, but guards
// against double-processing on a restart/race).
function findPendingReactionApproval(guildId, messageId) {
  const all = _read(FILES.reactionApprovals);
  return Object.entries(all).find(([, r]) =>
    r.guildId === guildId &&
    r.messageId === messageId &&
    r.status === 'pending'
  )?.[1] || null;
}

// ---------- Giveaways ----------
// One record per giveaway, keyed by a token like `gw-<timestamp>-<rand>`
// (also embedded in the "Enter" button's customId and the /panel manage
// screens). Record shape:
//   { guildId, channelId, messageId, token, prize, winnerCount, endAt,
//     organiserId, entries: [userId...], status: 'active'|'ended',
//     winners: [userId...], createdAt, endedAt }
// Kept around after ending (status: 'ended') so /panel can show history and
// the reroll button keeps working — never deleted except via explicit
// "Delete" in /panel or /giveaway delete.
function getGiveaway(token) {
  const all = _read(FILES.giveaways);
  return all[token] || null;
}

function saveGiveaway(token, data) {
  const all = _read(FILES.giveaways);
  all[token] = data;
  _write(FILES.giveaways, all);
  return all[token];
}

function updateGiveaway(token, patch) {
  const all = _read(FILES.giveaways);
  if (!all[token]) return null;
  all[token] = { ...all[token], ...patch };
  _write(FILES.giveaways, all);
  return all[token];
}

function deleteGiveaway(token) {
  const all = _read(FILES.giveaways);
  delete all[token];
  _write(FILES.giveaways, all);
}

function listGiveaways(guildId) {
  const all = _read(FILES.giveaways);
  return Object.entries(all)
    .filter(([, g]) => g.guildId === guildId)
    .map(([token, g]) => ({ token, ...g }));
}

// Every active giveaway across every guild — used by the scheduler's
// end-of-timer sweep, which needs to check all of them regardless of guild.
function listActiveGiveaways() {
  const all = _read(FILES.giveaways);
  return Object.entries(all)
    .filter(([, g]) => g.status === 'active')
    .map(([token, g]) => ({ token, ...g }));
}

// ---------- Polls ----------
// One record per poll, keyed by a token like `poll-<timestamp>-<rand>`
// (also embedded in the vote select menu's customId). Record shape:
//   { guildId, channelId, messageId, token, question,
//     options: [{ id, text, votes: [userId...] }], multiple: boolean,
//     endAt: ms|null, organiserId, status: 'active'|'ended', createdAt,
//     endedAt }
// Kept around after ending (status: 'ended') so /poll results keeps working
// — never deleted except via explicit /poll delete.
function getPoll(token) {
  const all = _read(FILES.polls);
  return all[token] || null;
}

function savePoll(token, data) {
  const all = _read(FILES.polls);
  all[token] = data;
  _write(FILES.polls, all);
  return all[token];
}

function updatePoll(token, patch) {
  const all = _read(FILES.polls);
  if (!all[token]) return null;
  all[token] = { ...all[token], ...patch };
  _write(FILES.polls, all);
  return all[token];
}

function deletePoll(token) {
  const all = _read(FILES.polls);
  delete all[token];
  _write(FILES.polls, all);
}

function listPolls(guildId) {
  const all = _read(FILES.polls);
  return Object.entries(all)
    .filter(([, p]) => p.guildId === guildId)
    .map(([token, p]) => ({ token, ...p }));
}

// Every active poll with a timed end across every guild — for a future
// scheduler sweep (see utils/scheduler.js) to auto-end polls whose endAt has
// passed, the same way listActiveGiveaways() already does for giveaways.
function listActivePolls() {
  const all = _read(FILES.polls);
  return Object.entries(all)
    .filter(([, p]) => p.status === 'active')
    .map(([token, p]) => ({ token, ...p }));
}

module.exports = {
  DEFAULT_GUILD_SETTINGS,
  getGuildSettings,
  setGuildSettings,
  resetGuildSettings,
  resetEverythingForGuild,
  getEvent,
  saveEvent,
  deleteEvent,
  listEvents,
  listAllEvents,
  getScheduledEvents,
  getScheduledEvent,
  saveScheduledEvent,
  deleteScheduledEvent,
  listScheduledEvents,
  getScheduledMessages,
  saveScheduledMessage,
  deleteScheduledMessage,
  listScheduledMessages,
  getAutopostRosters,
  saveAutopostRoster,
  deleteAutopostRoster,
  getAutopostRoster,
  updateAutopostRoster,
  listAutopostRosters,
  getWarnings,
  addWarning,
  clearWarnings,
  listWarnings,
  getUserStats,
  recordAttendance,
  clearUserStats,
  getRestartFlag,
  setRestartFlag,
  clearRestartFlag,
  getReactionApproval,
  saveReactionApproval,
  updateReactionApproval,
  findPendingReactionApproval,
  getGiveaway,
  saveGiveaway,
  updateGiveaway,
  deleteGiveaway,
  listGiveaways,
  listActiveGiveaways,
  getPoll,
  savePoll,
  updatePoll,
  deletePoll,
  listPolls,
  listActivePolls,
};
