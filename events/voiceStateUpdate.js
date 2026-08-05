const { Events, ChannelType } = require('discord.js');
const tempVcStore = require('../utils/tempVcStore');

// How long an empty temp VC waits before being deleted - avoids the channel
// flickering away and back if someone's connection just hiccups or they're
// quickly switching channels. Only ever applies to channels this bot
// created (tracked in tempVcStore) - never to regular server VCs.
const EMPTY_DELETE_GRACE_MS = 10 * 1000;

// Sets the live "N in call" voice channel status. Requires discord.js
// >= 14.15 (VoiceChannel#setVoiceStatus) and the bot having the "Set Voice
// Channel Status" permission - falls back to a raw REST call on older
// discord.js versions that don't have the helper method yet. Never lets a
// status failure break the rest of the flow.
async function updateStatus(channel) {
  try {
    const count = channel.members.size;
    const status = `${count} in call`;
    if (typeof channel.setVoiceStatus === 'function') {
      await channel.setVoiceStatus(status);
    } else {
      await channel.client.rest.put(`/channels/${channel.id}/voice-status`, { body: { status } });
    }
  } catch (err) {
    console.error(`[tempVc] Failed to set voice status on #${channel.name}:`, err.message);
  }
}

// Deletes a temp VC once it's sat empty for the grace period - re-checks
// membership right before deleting in case someone rejoined during the wait.
function scheduleDeleteIfStillEmpty(guild, channelId) {
  setTimeout(async () => {
    try {
      const channel = guild.channels.cache.get(channelId);
      if (!channel) {
        // Already gone (e.g. manually deleted) - just clean up the tracking entry.
        tempVcStore.removeActiveChannel(guild.id, channelId);
        return;
      }
      if (channel.members.size === 0) {
        await channel.delete('Temp voice channel empty').catch(() => {});
        tempVcStore.removeActiveChannel(guild.id, channelId);
      }
    } catch (err) {
      console.error('[tempVc] Error during delayed empty-channel cleanup:', err);
    }
  }, EMPTY_DELETE_GRACE_MS);
}

module.exports = {
  name: Events.VoiceStateUpdate,
  async execute(oldState, newState) {
    try {
      const guild = newState.guild || oldState.guild;
      const leftId = oldState.channelId;
      const joinedId = newState.channelId;
      if (leftId === joinedId) return; // mute/deafen/etc toggle, not a channel change

      const settings = tempVcStore.getSettings(guild.id);

      // ---------- Auto Role: applies to ANY voice channel, server-wide ----------
      // Stays on while moving directly between two voice channels; only
      // added when entering voice from outside it, only removed when
      // leaving voice entirely.
      if (settings.autoRoleEnabled && settings.roleId) {
        if (leftId && !joinedId) {
          const member = oldState.member;
          if (member) {
            await member.roles.remove(settings.roleId).catch((err) =>
              console.error('[tempVc] Failed to remove auto-role:', err.message));
          }
        } else if (joinedId && !leftId) {
          const member = newState.member;
          if (member) {
            await member.roles.add(settings.roleId).catch((err) =>
              console.error('[tempVc] Failed to add auto-role:', err.message));
          }
        }
      }

      // ---------- Auto Status: live member count on ANY voice channel, server-wide ----------
      if (settings.autoStatusEnabled) {
        if (leftId && oldState.channel) await updateStatus(oldState.channel);
        if (joinedId && newState.channel) await updateStatus(newState.channel);
      }

      // ---------- Left a temp VC: clean up if now empty (temp VCs only - never touches regular server VCs) ----------
      if (leftId && tempVcStore.isActiveChannel(guild.id, leftId)) {
        const channel = oldState.channel;
        if (channel && channel.members.size === 0) {
          scheduleDeleteIfStillEmpty(guild, channel.id);
        }
      }

      // ---------- Joined the trigger channel: create a personal temp VC ----------
      if (joinedId && settings.enabled && settings.triggerChannelId && joinedId === settings.triggerChannelId) {
        const member = newState.member;
        const triggerChannel = newState.channel;
        const parent = settings.categoryId
          ? guild.channels.cache.get(settings.categoryId)
          : triggerChannel?.parent;

        let tempChannel;
        try {
          tempChannel = await guild.channels.create({
            name: `${member.displayName}'s Channel`.slice(0, 100),
            type: ChannelType.GuildVoice,
            parent: parent ? parent.id : undefined,
          });
        } catch (err) {
          console.error('[tempVc] Failed to create temp channel:', err.message);
          return;
        }

        tempVcStore.addActiveChannel(guild.id, tempChannel.id, member.id);

        // Let the owner manage/rename/limit their own channel and move people
        // out of it if needed - doesn't touch anyone else's permissions.
        await tempChannel.permissionOverwrites
          .edit(member.id, { ManageChannels: true, MoveMembers: true })
          .catch((err) => console.error('[tempVc] Failed to set owner permissions:', err.message));

        try {
          await member.voice.setChannel(tempChannel);
        } catch (err) {
          console.error('[tempVc] Failed to move member into new channel, rolling back:', err.message);
          await tempChannel.delete('Rollback - failed to move creator in').catch(() => {});
          tempVcStore.removeActiveChannel(guild.id, tempChannel.id);
          return;
        }

        // Note: role/status for the temp channel itself are already handled
        // by the generic "any voice channel" blocks above, which ran earlier
        // in this same event for the trigger-channel join. The actual move
        // (trigger -> temp) fires its own separate voiceStateUpdate event
        // right after this, which the status block picks up automatically.
      }
    } catch (err) {
      // Never let a bad voice event take the whole bot down.
      console.error('[tempVc] Error processing voice state update:', err);
    }
  },
};
