const { EmbedBuilder } = require('discord.js');

function fillPlaceholders(template, member) {
  return template
    .replaceAll('{user}', `<@${member.id}>`)
    .replaceAll('{server}', member.guild.name)
    .replaceAll('{memberCount}', `${member.guild.memberCount}`);
}

function buildWelcomeEmbed(member, settings) {
  const embed = new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle(`Welcome to ${member.guild.name}! 👋`)
    .setDescription(fillPlaceholders(settings.welcomeMessage, member))
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setFooter({ text: `Member #${member.guild.memberCount}` })
    .setTimestamp();

  if (settings.welcomeImage) embed.setImage(settings.welcomeImage);
  return embed;
}

module.exports = { buildWelcomeEmbed, fillPlaceholders };
