const {
  SlashCommandBuilder,
  PermissionFlagsBits,
} = require('discord.js');
const sessionStore = require('../../utils/embedSessionStore');
const templateStore = require('../../utils/embedTemplateStore');
const {
  buildEmbedFromDraft,
  buildLiveButtonRows,
  buildPanelComponents,
} = require('../../utils/embedBuilder');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('embed')
    .setDescription('Build and send custom embeds')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addSubcommand((sub) =>
      sub.setName('new')
        .setDescription('Open the embed builder panel')
        .addChannelOption((opt) =>
          opt.setName('channel').setDescription('Where to send when finished (defaults to this channel)'))
    )
    .addSubcommand((sub) =>
      sub.setName('edit')
        .setDescription('Edit a saved template in the builder')
        .addStringOption((opt) => opt.setName('name').setDescription('Template name').setRequired(true).setAutocomplete(true))
        .addChannelOption((opt) =>
          opt.setName('channel').setDescription('Where to send when finished (defaults to this channel)'))
    )
    .addSubcommand((sub) =>
      sub.setName('send')
        .setDescription('Send a saved template directly, no builder')
        .addStringOption((opt) => opt.setName('name').setDescription('Template name').setRequired(true).setAutocomplete(true))
        .addChannelOption((opt) => opt.setName('channel').setDescription('Where to send (defaults to this channel)'))
    )
    .addSubcommand((sub) =>
      sub.setName('list').setDescription('List saved templates')
    )
    .addSubcommand((sub) =>
      sub.setName('delete')
        .setDescription('Delete a saved template')
        .addStringOption((opt) => opt.setName('name').setDescription('Template name').setRequired(true).setAutocomplete(true))
    ),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused();
    const names = templateStore.listTemplateNames(interaction.guildId);
    const filtered = names.filter((n) => n.toLowerCase().includes(focused.toLowerCase())).slice(0, 25);
    await interaction.respond(filtered.map((n) => ({ name: n, value: n })));
  },

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'new' || sub === 'edit') {
      const channel = interaction.options.getChannel('channel') || interaction.channel;
      let existingDraft = null;
      let name = null;

      if (sub === 'edit') {
        name = interaction.options.getString('name');
        const template = templateStore.getTemplate(interaction.guildId, name);
        if (!template) {
          return interaction.reply({ content: `No template named **${name}** found.`, ephemeral: true });
        }
        existingDraft = template.embed;
      }

      const session = sessionStore.createSession(interaction.user.id, {
        guildId: interaction.guildId,
        channelId: channel.id,
        name,
        existingDraft,
      });

      const embed = buildEmbedFromDraft(session.draft);
      const components = buildPanelComponents(session);
      await interaction.reply({
        content: `Building for <#${channel.id}>. Use the menus below - this preview updates live.`,
        embeds: [embed],
        components,
        ephemeral: true,
      });
      return;
    }

    if (sub === 'send') {
      const name = interaction.options.getString('name');
      const channel = interaction.options.getChannel('channel') || interaction.channel;
      const template = templateStore.getTemplate(interaction.guildId, name);
      if (!template) {
        return interaction.reply({ content: `No template named **${name}** found.`, ephemeral: true });
      }

      await interaction.deferReply({ ephemeral: true });
      const embed = buildEmbedFromDraft(template.embed);
      const buttonRows = buildLiveButtonRows(template.buttons || []);
      const sentMessage = await channel.send({ embeds: [embed], components: buttonRows });

      for (const emoji of template.reactions || []) {
        try {
          await sentMessage.react(emoji);
        } catch (err) {
          console.error(`[embed command] Failed to react with ${emoji}:`, err.message);
        }
      }

      return interaction.editReply({ content: `Sent **${name}** to <#${channel.id}>.` });
    }

    if (sub === 'list') {
      const names = templateStore.listTemplateNames(interaction.guildId);
      if (!names.length) {
        return interaction.reply({ content: 'No saved templates yet.', ephemeral: true });
      }
      return interaction.reply({
        content: `**Saved templates (${names.length}):**\n${names.map((n) => `• ${n}`).join('\n')}`,
        ephemeral: true,
      });
    }

    if (sub === 'delete') {
      const name = interaction.options.getString('name');
      const deleted = templateStore.deleteTemplate(interaction.guildId, name);
      return interaction.reply({
        content: deleted ? `Deleted template **${name}**.` : `No template named **${name}** found.`,
        ephemeral: true,
      });
    }
  },
};
