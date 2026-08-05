const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');

const CID = 'embedbuilder'; // customId namespace prefix

// ---------- URL validation ----------
// Discord's embed/button URL fields require a real http(s) URL or nothing at all -
// anything else (like someone typing "idc" or "none") throws deep inside discord.js
// and takes the whole process down if not caught. Validate up front instead.
function isValidUrl(value) {
  if (!value) return true; // empty/null is fine, field just won't be set
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

// ---------- Color parsing ----------
function parseColor(input) {
  if (!input) return 0x5865f2;
  const cleaned = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return parseInt(cleaned, 16);
  const named = {
    red: 0xed4245, green: 0x57f287, blue: 0x3498db, yellow: 0xfee75c,
    orange: 0xe67e22, purple: 0x9b59b6, blurple: 0x5865f2, white: 0xffffff,
    black: 0x000000, random: Math.floor(Math.random() * 0xffffff),
  };
  return named[cleaned.toLowerCase()] ?? 0x5865f2;
}

// ---------- Build the live-preview Embed from draft data ----------
function buildEmbedFromDraft(draft) {
  const e = new EmbedBuilder().setColor(draft.color ?? 0x5865f2);

  if (draft.title) e.setTitle(draft.title.slice(0, 256));
  if (draft.description) e.setDescription(draft.description.slice(0, 4096));
  if (draft.url && draft.title) e.setURL(draft.url);
  if (draft.author?.name) {
    e.setAuthor({
      name: draft.author.name.slice(0, 256),
      iconURL: draft.author.iconURL || undefined,
      url: draft.author.url || undefined,
    });
  }
  if (draft.footer?.text) {
    e.setFooter({
      text: draft.footer.text.slice(0, 2048),
      iconURL: draft.footer.iconURL || undefined,
    });
  }
  if (draft.thumbnail) e.setThumbnail(draft.thumbnail);
  if (draft.image) e.setImage(draft.image);
  if (draft.fields?.length) {
    e.addFields(draft.fields.slice(0, 25).map((f) => ({
      name: f.name.slice(0, 256),
      value: f.value.slice(0, 1024),
      inline: !!f.inline,
    })));
  }
  if (draft.timestamp) e.setTimestamp();

  // Discord requires an embed to have at least one of these set to render.
  if (!draft.title && !draft.description && !draft.image && !draft.thumbnail && !draft.fields?.length) {
    e.setDescription('*(Empty embed - use the menus below to add content)*');
  }

  return e;
}

// ---------- Build real send-time buttons from draft.buttons ----------
function buildLiveButtonRows(buttons) {
  if (!buttons?.length) return [];
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) {
    const chunk = buttons.slice(i, i + 5);
    const row = new ActionRowBuilder().addComponents(
      chunk.map((b, idx) => {
        const btn = new ButtonBuilder().setLabel(b.label.slice(0, 80));
        if (b.emoji) btn.setEmoji(b.emoji);
        if (b.type === 'link') {
          btn.setStyle(ButtonStyle.Link).setURL(b.url);
        } else {
          // role-toggle button, stateless customId encodes the role id
          btn.setStyle(ButtonStyle[b.style] || ButtonStyle.Primary);
          btn.setCustomId(`embedbtn:role:${b.roleId}`);
        }
        return btn;
      })
    );
    rows.push(row);
  }
  return rows;
}

// ---------- Build the builder-panel control rows (select menus + action buttons) ----------
function buildPanelComponents(session) {
  const hasFields = session.draft.fields.length > 0;
  const hasReactions = session.draft.reactions.length > 0;
  const hasButtons = session.draft.buttons.length > 0;

  const sectionSelect = new StringSelectMenuBuilder()
    .setCustomId(`${CID}:section`)
    .setPlaceholder('Edit a section...')
    .addOptions([
      { label: 'Basic Info (title, description, color, url)', value: 'basic' },
      { label: 'Author', value: 'author' },
      { label: 'Footer', value: 'footer' },
      { label: 'Thumbnail & Image', value: 'images' },
      { label: session.draft.timestamp ? 'Remove Timestamp' : 'Add Timestamp', value: 'timestamp' },
    ]);

  const fieldsSelect = new StringSelectMenuBuilder()
    .setCustomId(`${CID}:fields`)
    .setPlaceholder('Manage fields...')
    .addOptions([
      { label: 'Add Field', value: 'add' },
      ...(hasFields ? [
        { label: 'Remove Last Field', value: 'remove_last' },
        { label: 'Clear All Fields', value: 'clear' },
      ] : []),
    ]);

  const extrasSelect = new StringSelectMenuBuilder()
    .setCustomId(`${CID}:extras`)
    .setPlaceholder('Reactions & buttons...')
    .addOptions([
      { label: 'Add Reaction', value: 'add_reaction' },
      ...(hasReactions ? [{ label: 'Remove Last Reaction', value: 'remove_reaction' }] : []),
      { label: 'Add Button (link or role)', value: 'add_button' },
      ...(hasButtons ? [{ label: 'Remove Last Button', value: 'remove_button' }] : []),
    ]);

  const actionRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${CID}:save`).setLabel('Save as Template').setStyle(ButtonStyle.Success).setEmoji('💾'),
    new ButtonBuilder().setCustomId(`${CID}:sendnow`).setLabel('Send Now').setStyle(ButtonStyle.Primary).setEmoji('📤'),
    new ButtonBuilder().setCustomId(`${CID}:cancel`).setLabel('Cancel').setStyle(ButtonStyle.Danger).setEmoji('✖️')
  );

  return [
    new ActionRowBuilder().addComponents(sectionSelect),
    new ActionRowBuilder().addComponents(fieldsSelect),
    new ActionRowBuilder().addComponents(extrasSelect),
    actionRow,
  ];
}

// ---------- Modals ----------
function buildModal(kind) {
  const modal = new ModalBuilder();

  const textInput = (id, label, opts = {}) =>
    new TextInputBuilder()
      .setCustomId(id)
      .setLabel(label)
      .setStyle(opts.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(!!opts.required)
      .setMaxLength(opts.maxLength || (opts.paragraph ? 4000 : 400));

  switch (kind) {
    case 'basic':
      modal.setCustomId(`${CID}:modal:basic`).setTitle('Basic Info');
      modal.addComponents(
        new ActionRowBuilder().addComponents(textInput('title', 'Title')),
        new ActionRowBuilder().addComponents(textInput('description', 'Description', { paragraph: true })),
        new ActionRowBuilder().addComponents(textInput('color', 'Color (hex, e.g. #5865F2, or "random")')),
        new ActionRowBuilder().addComponents(textInput('url', 'Title URL (optional, needs a title)'))
      );
      break;
    case 'author':
      modal.setCustomId(`${CID}:modal:author`).setTitle('Author');
      modal.addComponents(
        new ActionRowBuilder().addComponents(textInput('name', 'Author Name')),
        new ActionRowBuilder().addComponents(textInput('iconURL', 'Author Icon URL')),
        new ActionRowBuilder().addComponents(textInput('url', 'Author URL (link when name clicked)'))
      );
      break;
    case 'footer':
      modal.setCustomId(`${CID}:modal:footer`).setTitle('Footer');
      modal.addComponents(
        new ActionRowBuilder().addComponents(textInput('text', 'Footer Text')),
        new ActionRowBuilder().addComponents(textInput('iconURL', 'Footer Icon URL'))
      );
      break;
    case 'images':
      modal.setCustomId(`${CID}:modal:images`).setTitle('Thumbnail & Image');
      modal.addComponents(
        new ActionRowBuilder().addComponents(textInput('thumbnail', 'Thumbnail URL (small, top-right)')),
        new ActionRowBuilder().addComponents(textInput('image', 'Image URL (large, bottom)'))
      );
      break;
    case 'add_field':
      modal.setCustomId(`${CID}:modal:add_field`).setTitle('Add Field');
      modal.addComponents(
        new ActionRowBuilder().addComponents(textInput('name', 'Field Name', { required: true })),
        new ActionRowBuilder().addComponents(textInput('value', 'Field Value', { required: true, paragraph: true })),
        new ActionRowBuilder().addComponents(textInput('inline', 'Inline? (yes/no)'))
      );
      break;
    case 'add_reaction':
      modal.setCustomId(`${CID}:modal:add_reaction`).setTitle('Add Reaction');
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          textInput('emoji', 'Emoji (unicode 👍 or custom :name:id)', { required: true })
        )
      );
      break;
    case 'add_button':
      modal.setCustomId(`${CID}:modal:add_button`).setTitle('Add Button');
      modal.addComponents(
        new ActionRowBuilder().addComponents(textInput('label', 'Button Label', { required: true, maxLength: 80 })),
        new ActionRowBuilder().addComponents(textInput('type', 'Type: "link" or "role"', { required: true })),
        new ActionRowBuilder().addComponents(textInput('target', 'URL (for link) or Role ID (for role)', { required: true })),
        new ActionRowBuilder().addComponents(textInput('style', 'Role style (Primary/Secondary/etc)')),
        new ActionRowBuilder().addComponents(textInput('emoji', 'Emoji (optional)'))
      );
      break;
    case 'save_template':
      modal.setCustomId(`${CID}:modal:save_template`).setTitle('Save Template');
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          textInput('name', 'Template Name', { required: true, maxLength: 60 })
        )
      );
      break;
    default:
      throw new Error(`Unknown modal kind: ${kind}`);
  }

  return modal;
}

module.exports = {
  CID,
  isValidUrl,
  parseColor,
  buildEmbedFromDraft,
  buildLiveButtonRows,
  buildPanelComponents,
  buildModal,
};
