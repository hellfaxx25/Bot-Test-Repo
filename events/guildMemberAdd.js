const { Events } = require('discord.js');
const { getGuildSettings } = require('../utils/db');
const { buildWelcomeEmbed } = require('../utils/welcomeBuilder');

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(member) {
    const settings = getGuildSettings(member.guild.id);
    if (!settings.welcomeChannelId) return;

    const channel = await member.guild.channels.fetch(settings.welcomeChannelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return;

    const embed = buildWelcomeEmbed(member, settings);
    await channel.send({ content: `${member}`, embeds: [embed] }).catch(() => null);
  },
};
