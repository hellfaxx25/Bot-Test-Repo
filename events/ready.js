const { Events, ActivityType, EmbedBuilder } = require('discord.js');
const { getRestartFlag, clearRestartFlag, getGuildSettings } = require('../utils/db');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    console.log(`✅ Logged in as ${client.user.tag}`);
    client.user.setPresence({
      activities: [{ name: '/event create | /panel', type: ActivityType.Watching }],
      status: 'online',
    });

    // ---------- Announce a successful restart, but only if this boot was
    // triggered by /panel > Restart Bot. A normal `npm start` or a
    // crash-recovery respawn (uncaught error, host reboot, etc.) stays
    // silent — only the intentional dashboard restart gets announced.
    const flag = getRestartFlag();
    if (!flag) return;
    clearRestartFlag();

    try {
      const embed = new EmbedBuilder()
        .setColor(0x57f287)
        .setTitle('✅ Bot Restarted Successfully')
        .setDescription('All systems are back online and every command is active.')
        .addFields(
          { name: 'Commands Loaded', value: `${client.commands.size}`, inline: true },
          { name: 'Servers', value: `${client.guilds.cache.size}`, inline: true },
          ...(flag.triggeredByTag ? [{ name: 'Restarted By', value: flag.triggeredByTag, inline: true }] : []),
        )
        .setTimestamp();

      for (const guild of client.guilds.cache.values()) {
        const settings = getGuildSettings(guild.id);
        if (!settings.logChannelId) continue;

        const channel = await guild.channels.fetch(settings.logChannelId).catch(() => null);
        if (!channel) continue;

        await channel.send({ embeds: [embed] }).catch((err) => {
          console.error(`[ready] Failed to post restart announcement in guild ${guild.id}:`, err);
        });
      }
    } catch (err) {
      console.error('[ready] Restart announcement failed:', err);
    }
  },
};
