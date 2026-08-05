const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { logAction } = require('../../utils/modLog');
const { buildModActionPayload } = require('../../utils/moderationBuilder');
const { PREMIUM_COLORS } = require('../../utils/theme');

const UNIT_MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('Timeout (mute) a member for a duration')
    .addUserOption(o => o.setName('user').setDescription('User to timeout').setRequired(true))
    .addIntegerOption(o => o.setName('duration').setDescription('Length of the timeout').setRequired(true))
    .addStringOption(o => o.setName('unit').setDescription('Unit for duration')
      .addChoices(
        { name: 'Minutes', value: 'minutes' },
        { name: 'Hours', value: 'hours' },
        { name: 'Days', value: 'days' },
      ).setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('Reason for the timeout'))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  async execute(interaction) {
    const target = interaction.options.getUser('user');
    const amount = interaction.options.getInteger('duration');
    const unit = interaction.options.getString('unit');
    const reason = interaction.options.getString('reason') || 'No reason provided';
    const ms = amount * UNIT_MS[unit];

    if (ms > 28 * 86_400_000) {
      return interaction.reply({ content: 'Discord timeouts cannot exceed 28 days.', ephemeral: true });
    }

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) return interaction.reply({ content: 'That user is not in this server.', ephemeral: true });
    if (!member.moderatable) {
      return interaction.reply({ content: `I can't timeout ${target.tag} — they may have a higher role than me.`, ephemeral: true });
    }

    await member.timeout(ms, `${reason} | by ${interaction.user.tag}`);

    await interaction.reply(buildModActionPayload({
      color: PREMIUM_COLORS.timeout,
      emoji: '✅',
      summary: `${target.tag} was timed out for ${amount} ${unit}.`,
      details: [`Reason: ${reason}`, `Moderator: ${interaction.user.tag}`],
    }));

    const logEmbed = new EmbedBuilder()
      .setColor(PREMIUM_COLORS.timeout)
      .setTitle('🔇 Member Timed Out')
      .addFields(
        { name: 'User', value: `${target.tag} (${target.id})` },
        { name: 'Duration', value: `${amount} ${unit}` },
        { name: 'Moderator', value: `${interaction.user.tag}` },
        { name: 'Reason', value: reason },
      )
      .setTimestamp();
    await logAction(interaction.guild, logEmbed);
  },
};
