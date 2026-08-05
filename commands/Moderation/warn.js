const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { addWarning } = require('../../utils/db');
const { logAction } = require('../../utils/modLog');
const { buildModActionPayload } = require('../../utils/moderationBuilder');
const { PREMIUM_COLORS } = require('../../utils/theme');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Issue a warning to a member')
    .addUserOption(o => o.setName('user').setDescription('User to warn').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('Reason for the warning').setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  async execute(interaction) {
    const target = interaction.options.getUser('user');
    const reason = interaction.options.getString('reason');

    const history = addWarning(interaction.guild.id, target.id, {
      reason,
      moderator: interaction.user.tag,
      timestamp: Date.now(),
    });

    await interaction.reply(buildModActionPayload({
      color: PREMIUM_COLORS.warn,
      emoji: '✅',
      summary: `${target.tag} was warned.`,
      details: [`Reason: ${reason}`, `Moderator: ${interaction.user.tag}`, `Total warnings: ${history.length}`],
    }));

    const logEmbed = new EmbedBuilder()
      .setColor(PREMIUM_COLORS.warn)
      .setTitle('⚠️ Member Warned')
      .addFields(
        { name: 'User', value: `${target.tag} (${target.id})` },
        { name: 'Moderator', value: `${interaction.user.tag}` },
        { name: 'Reason', value: reason },
        { name: 'Total Warnings', value: `${history.length}` },
      )
      .setTimestamp();
    await logAction(interaction.guild, logEmbed);

    // Best-effort DM notice
    await target.send(`You were warned in **${interaction.guild.name}** for: ${reason}`).catch(() => null);
  },
};
