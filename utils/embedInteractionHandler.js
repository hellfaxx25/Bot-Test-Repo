const {
  buildEmbedFromDraft,
  buildLiveButtonRows,
  buildPanelComponents,
  buildModal,
  parseColor,
  isValidUrl,
  CID,
} = require('./embedBuilder');
const sessionStore = require('./embedSessionStore');
const templateStore = require('./embedTemplateStore');

async function refreshPanel(interaction, session) {
  const embed = buildEmbedFromDraft(session.draft);
  const components = buildPanelComponents(session);
  await interaction.editReply({ embeds: [embed], components });
}

// Public entry point - wraps the real handler so that ANY error (bad user
// input, a Discord API rejection, a bug in this file) shows up as a normal
// "something went wrong" reply instead of an uncaught exception that takes
// the whole bot process down.
async function handleEmbedInteraction(interaction) {
  try {
    return await handleEmbedInteractionInner(interaction);
  } catch (err) {
    console.error('[embedInteractionHandler] Unhandled error:', err);
    const msg = { content: 'Something went wrong with the embed builder. Your progress so far is still saved.', ephemeral: true };
    try {
      if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
      else if (interaction.isRepliable()) await interaction.reply(msg);
    } catch {
      // interaction is unrecoverable (e.g. already expired) - nothing more we can do
    }
    return true; // we own this interaction either way, don't let other handlers touch it
  }
}

// Returns true if this interaction was handled here, so the caller knows
// not to fall through to other handlers.
async function handleEmbedInteractionInner(interaction) {
  const customId = interaction.customId;
  if (!customId) return false;

  // ---- Stateless live role-toggle button on a *sent* embed ----
  if (interaction.isButton() && customId.startsWith('embedbtn:role:')) {
    const roleId = customId.split(':')[2];
    const member = interaction.member;
    try {
      if (member.roles.cache.has(roleId)) {
        await member.roles.remove(roleId);
        await interaction.reply({ content: `Removed <@&${roleId}>.`, ephemeral: true });
      } else {
        await member.roles.add(roleId);
        await interaction.reply({ content: `Gave you <@&${roleId}>.`, ephemeral: true });
      }
    } catch (err) {
      await interaction.reply({
        content: 'I couldn\'t change that role - check my role position and permissions.',
        ephemeral: true,
      });
    }
    return true;
  }

  // Everything below this line only applies to the builder panel itself,
  // namespaced under "embedbuilder:"
  if (!customId.startsWith(`${CID}:`)) return false;

  const session = sessionStore.getSession(interaction.user.id);
  if (!session) {
    const msg = { content: 'This builder session expired. Run `/embed new` again.', ephemeral: true };
    if (interaction.isRepliable()) {
      interaction.deferred || interaction.replied
        ? await interaction.followUp(msg)
        : await interaction.reply(msg);
    }
    return true;
  }

  // ---- Section select menu ----
  if (interaction.isStringSelectMenu() && customId === `${CID}:section`) {
    const value = interaction.values[0];
    if (value === 'timestamp') {
      sessionStore.updateSession(interaction.user.id, (s) => { s.draft.timestamp = !s.draft.timestamp; });
      await interaction.deferUpdate();
      await refreshPanel(interaction, sessionStore.getSession(interaction.user.id));
      return true;
    }
    await interaction.showModal(buildModal(value));
    return true;
  }

  // ---- Fields select menu ----
  if (interaction.isStringSelectMenu() && customId === `${CID}:fields`) {
    const value = interaction.values[0];
    if (value === 'add') {
      await interaction.showModal(buildModal('add_field'));
      return true;
    }
    if (value === 'remove_last') {
      sessionStore.updateSession(interaction.user.id, (s) => { s.draft.fields.pop(); });
    } else if (value === 'clear') {
      sessionStore.updateSession(interaction.user.id, (s) => { s.draft.fields = []; });
    }
    await interaction.deferUpdate();
    await refreshPanel(interaction, sessionStore.getSession(interaction.user.id));
    return true;
  }

  // ---- Extras select menu (reactions/buttons) ----
  if (interaction.isStringSelectMenu() && customId === `${CID}:extras`) {
    const value = interaction.values[0];
    if (value === 'add_reaction') {
      await interaction.showModal(buildModal('add_reaction'));
      return true;
    }
    if (value === 'add_button') {
      await interaction.showModal(buildModal('add_button'));
      return true;
    }
    if (value === 'remove_reaction') {
      sessionStore.updateSession(interaction.user.id, (s) => { s.draft.reactions.pop(); });
    } else if (value === 'remove_button') {
      sessionStore.updateSession(interaction.user.id, (s) => { s.draft.buttons.pop(); });
    }
    await interaction.deferUpdate();
    await refreshPanel(interaction, sessionStore.getSession(interaction.user.id));
    return true;
  }

  // ---- Panel action buttons ----
  if (interaction.isButton() && customId === `${CID}:cancel`) {
    sessionStore.deleteSession(interaction.user.id);
    await interaction.update({ content: 'Builder cancelled.', embeds: [], components: [] });
    return true;
  }

  if (interaction.isButton() && customId === `${CID}:save`) {
    await interaction.showModal(buildModal('save_template'));
    return true;
  }

  if (interaction.isButton() && customId === `${CID}:sendnow`) {
    await interaction.deferUpdate();
    await sendDraft(interaction, session);
    return true;
  }

  // ---- Modal submissions ----
  if (interaction.isModalSubmit() && customId.startsWith(`${CID}:modal:`)) {
    const kind = customId.split(':')[2];
    await handleModalSubmit(interaction, kind, session);
    return true;
  }

  return false;
}

async function handleModalSubmit(interaction, kind, session) {
  const f = (id) => interaction.fields.getTextInputValue(id)?.trim() || null;

  // Collects the names of any URL-type fields that got rejected, so we can
  // tell the user what happened instead of just silently dropping them.
  const rejected = [];
  const urlOrNull = (id, label) => {
    const value = f(id);
    if (isValidUrl(value)) return value;
    rejected.push(label);
    return null;
  };

  let buttonRejected = null;

  sessionStore.updateSession(interaction.user.id, (s) => {
    const d = s.draft;
    switch (kind) {
      case 'basic':
        d.title = f('title');
        d.description = f('description');
        d.color = parseColor(f('color'));
        d.url = d.title ? urlOrNull('url', 'Title URL') : null;
        break;
      case 'author':
        d.author = {
          name: f('name'),
          iconURL: urlOrNull('iconURL', 'Author Icon URL'),
          url: urlOrNull('url', 'Author URL'),
        };
        break;
      case 'footer':
        d.footer = { text: f('text'), iconURL: urlOrNull('iconURL', 'Footer Icon URL') };
        break;
      case 'images':
        d.thumbnail = urlOrNull('thumbnail', 'Thumbnail URL');
        d.image = urlOrNull('image', 'Image URL');
        break;
      case 'add_field': {
        const name = f('name');
        const value = f('value');
        const inline = (f('inline') || '').toLowerCase().startsWith('y');
        if (name && value) d.fields.push({ name, value, inline });
        break;
      }
      case 'add_reaction': {
        const emoji = f('emoji');
        if (emoji) d.reactions.push(emoji);
        break;
      }
      case 'add_button': {
        const label = f('label');
        const type = (f('type') || '').toLowerCase();
        const target = f('target');
        const style = f('style') || (type === 'role' ? 'Primary' : undefined);
        const emoji = f('emoji');

        if (!label || !target || (type !== 'link' && type !== 'role')) {
          buttonRejected = 'Type must be exactly "link" or "role", and both Label and URL/Role ID are required.';
          break;
        }
        if (type === 'link' && !isValidUrl(target)) {
          buttonRejected = `"${target}" isn't a valid URL (must start with http:// or https://).`;
          break;
        }
        const btn = { type, label, style, emoji: emoji || undefined };
        if (type === 'link') btn.url = target;
        else btn.roleId = target;
        d.buttons.push(btn);
        break;
      }
    }
  });

  if (buttonRejected) {
    await interaction.reply({ content: `Button not added: ${buttonRejected}`, ephemeral: true });
    return;
  }

  if (kind === 'save_template') {
    const name = interaction.fields.getTextInputValue('name')?.trim();
    if (name) {
      const s = sessionStore.getSession(interaction.user.id);
      templateStore.saveTemplate(s.guildId, name, {
        embed: s.draft,
        reactions: s.draft.reactions,
        buttons: s.draft.buttons,
        createdBy: interaction.user.id,
      });
      sessionStore.updateSession(interaction.user.id, (s2) => { s2.name = name; });
      await interaction.reply({ content: `Saved template **${name}**.`, ephemeral: true });
      return;
    }
  }

  // deferUpdate first - followUp requires the interaction to already be
  // deferred or replied to, so the URL-rejection note has to come after this.
  await interaction.deferUpdate();

  if (rejected.length) {
    await interaction.followUp({
      content: `Note: ${rejected.join(', ')} ${rejected.length > 1 ? 'were' : 'was'} not a valid URL and got skipped. Everything else was saved.`,
      ephemeral: true,
    }).catch(() => null);
  }

  await refreshPanel(interaction, sessionStore.getSession(interaction.user.id));
}

async function sendDraft(interaction, session) {
  const embed = buildEmbedFromDraft(session.draft);
  const buttonRows = buildLiveButtonRows(session.draft.buttons);

  const channel = await interaction.client.channels.fetch(session.channelId);
  const sentMessage = await channel.send({ embeds: [embed], components: buttonRows });

  for (const emoji of session.draft.reactions) {
    try {
      await sentMessage.react(emoji);
    } catch (err) {
      console.error(`[embedBuilder] Failed to react with ${emoji}:`, err.message);
    }
  }

  sessionStore.deleteSession(interaction.user.id);
  await interaction.editReply({
    content: `Sent to <#${session.channelId}>.`,
    embeds: [],
    components: [],
  });
}

module.exports = { handleEmbedInteraction };
