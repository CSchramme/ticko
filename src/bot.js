import {
  Client, GatewayIntentBits, ChannelType, PermissionFlagsBits,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { loadConfig } from './config.js';

export const client = new Client({
  // MessageContent is needed to see attachments (enable it in the Developer Portal)
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

const closeRow = () => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('ticket:close').setLabel('Ticket schließen').setStyle(ButtonStyle.Danger),
);

export async function sendPanel(guildId) {
  const cfg = loadConfig(guildId);
  const channel = await client.guilds.cache.get(guildId)?.channels.fetch(cfg.panel.channelId);
  if (!channel) throw new Error('Panel-Kanal nicht gefunden');
  const embed = new EmbedBuilder()
    .setTitle(cfg.panel.title)
    .setDescription(cfg.panel.description || null)
    .setColor(cfg.panel.color);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:support').setLabel(cfg.support.buttonLabel).setStyle(ButtonStyle.Primary).setEmoji('🎫'),
    new ButtonBuilder().setCustomId('ticket:apply').setLabel(cfg.application.buttonLabel).setStyle(ButtonStyle.Success).setEmoji('📄'),
  );
  await channel.send({ embeds: [embed], components: [row] });
}

// Ticket owner + type live in the channel topic, e.g. "support:123" / "apply:123"
const findTicket = (guild, type, userId) =>
  guild.channels.cache.find((c) => c.topic === `${type}:${userId}`);

async function createTicket(guild, user, type) {
  const cfg = loadConfig(guild.id);
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ReadMessageHistory] },
    { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
  ];
  if (cfg.staffRoleId) overwrites.push({ id: cfg.staffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
  return guild.channels.create({
    name: `${type === 'apply' ? 'bewerbung' : 'support'}-${user.username}`.slice(0, 100),
    type: ChannelType.GuildText,
    parent: cfg.categoryId || null,
    topic: `${type}:${user.id}`,
    permissionOverwrites: overwrites,
  });
}

const staffPing = (cfg) => (cfg.staffRoleId ? `<@&${cfg.staffRoleId}>` : '');

client.on('interactionCreate', async (i) => {
  if (!i.inGuild()) return;
  try {
    const cfg = loadConfig(i.guildId);

    if (i.isButton() && i.customId === 'ticket:support') {
      const existing = findTicket(i.guild, 'support', i.user.id);
      if (existing) return i.reply({ content: `Du hast schon ein Ticket: ${existing}`, ephemeral: true });
      if (!cfg.support.questions.length) return i.reply({ content: 'Keine Fragen konfiguriert.', ephemeral: true });
      const modal = new ModalBuilder().setCustomId('ticket:supportModal').setTitle(cfg.support.buttonLabel.slice(0, 45));
      cfg.support.questions.forEach((q, n) => modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId(`q${n}`).setLabel(q.label).setRequired(q.required)
          .setStyle(q.style === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short),
      )));
      return i.showModal(modal);
    }

    if (i.isModalSubmit() && i.customId === 'ticket:supportModal') {
      await i.deferReply({ ephemeral: true });
      const channel = await createTicket(i.guild, i.user, 'support');
      const embed = new EmbedBuilder().setTitle('Support-Ticket').setColor(cfg.panel.color)
        .setAuthor({ name: i.user.tag, iconURL: i.user.displayAvatarURL() })
        .addFields(cfg.support.questions.map((q, n) => ({
          name: q.label, value: (i.fields.getTextInputValue(`q${n}`) || '—').slice(0, 1024),
        })));
      await channel.send({ content: `${i.user} ${staffPing(cfg)}`, embeds: [embed], components: [closeRow()] });
      return i.editReply(`Ticket erstellt: ${channel}`);
    }

    if (i.isButton() && i.customId === 'ticket:apply') {
      const existing = findTicket(i.guild, 'apply', i.user.id);
      if (existing) return i.reply({ content: `Du hast schon eine Bewerbung offen: ${existing}`, ephemeral: true });
      await i.deferReply({ ephemeral: true });
      const channel = await createTicket(i.guild, i.user, 'apply');
      const embed = new EmbedBuilder().setTitle('Bewerbung').setColor(cfg.panel.color).setDescription(cfg.application.message || 'Lade deine Bewerbung als PDF hoch.');
      await channel.send({ content: `${i.user}`, embeds: [embed], components: [closeRow()] });
      return i.editReply(`Bewerbungs-Kanal erstellt: ${channel}`);
    }

    if (i.isButton() && i.customId === 'ticket:close') {
      const ownerId = i.channel.topic?.split(':')[1];
      const isStaff = cfg.staffRoleId && i.member.roles.cache.has(cfg.staffRoleId);
      if (i.user.id !== ownerId && !isStaff && !i.memberPermissions.has(PermissionFlagsBits.ManageChannels)) {
        return i.reply({ content: 'Keine Berechtigung.', ephemeral: true });
      }
      await i.reply('Ticket wird in 5 Sekunden geschlossen…');
      setTimeout(() => i.channel.delete().catch(console.error), 5000);
    }
  } catch (err) {
    console.error(err);
    const msg = { content: 'Fehler – prüfe Kategorie/Rechte im Dashboard.', ephemeral: true };
    (i.deferred || i.replied ? i.editReply(msg) : i.reply?.(msg))?.catch(() => {});
  }
});

// Bewerbung: only PDFs from the applicant are accepted in their channel
client.on('messageCreate', async (m) => {
  if (m.author.bot || !m.inGuild() || !m.channel.topic?.startsWith('apply:')) return;
  if (m.author.id !== m.channel.topic.split(':')[1] || !m.attachments.size) return;
  const pdfs = m.attachments.filter((a) => a.contentType === 'application/pdf' || a.name.toLowerCase().endsWith('.pdf'));
  if (pdfs.size !== m.attachments.size) {
    await m.delete().catch(() => {});
    return m.channel.send(`${m.author} Bitte nur **PDF**-Dateien hochladen.`);
  }
  await m.react('✅').catch(() => {});
  await m.channel.send(`${staffPing(loadConfig(m.guildId))} Neue Bewerbung von ${m.author} eingegangen.`);
});
