import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { client, sendPanel } from './bot.js';
import { loadConfig, saveConfig, sanitize } from './config.js';

const { DISCORD_TOKEN, CLIENT_ID, CLIENT_SECRET, BASE_URL = 'http://localhost:3090', PORT = 3090 } = process.env;
for (const k of ['DISCORD_TOKEN', 'CLIENT_ID', 'CLIENT_SECRET']) {
  if (!process.env[k]) throw new Error(`${k} fehlt in .env`);
}
const REDIRECT = `${BASE_URL}/callback`;
// View, Send, Manage Channels, Read History, Attach Files, Add Reactions, Manage Messages, Embed Links
const BOT_PERMS = (PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages | PermissionFlagsBits.ManageChannels
  | PermissionFlagsBits.ReadMessageHistory | PermissionFlagsBits.AttachFiles | PermissionFlagsBits.AddReactions
  | PermissionFlagsBits.ManageMessages | PermissionFlagsBits.EmbedLinks | PermissionFlagsBits.ManageRoles).toString();

// shortcut: in-memory sessions, everyone is logged out on restart; use a store if that annoys
const sessions = new Map();
const pendingStates = new Set();
const sid = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));

app.get('/login', (req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  pendingStates.add(state);
  setTimeout(() => pendingStates.delete(state), 10 * 60_000);
  const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: 'identify guilds', state });
  res.redirect(`https://discord.com/oauth2/authorize?${q}`);
});

app.get('/callback', async (req, res) => {
  const { code, state } = req.query;
  if (!code || !pendingStates.delete(state)) return res.redirect('/');
  const tok = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: REDIRECT }),
  }).then((r) => r.json());
  if (!tok.access_token) return res.status(400).send('Login fehlgeschlagen.');
  const headers = { Authorization: `Bearer ${tok.access_token}` };
  const [user, guilds] = await Promise.all([
    fetch('https://discord.com/api/users/@me', { headers }).then((r) => r.json()),
    fetch('https://discord.com/api/users/@me/guilds', { headers }).then((r) => r.json()),
  ]);
  const manageable = (Array.isArray(guilds) ? guilds : [])
    .filter((g) => (BigInt(g.permissions) & PermissionFlagsBits.ManageGuild) === PermissionFlagsBits.ManageGuild)
    .map((g) => ({ id: g.id, name: g.name, icon: g.icon }));

  const id = crypto.randomBytes(32).toString('hex');
  sessions.set(id, { id: user.id, name: user.global_name || user.username, avatar: user.avatar, guilds: manageable });
  res.setHeader('Set-Cookie', `sid=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${BASE_URL.startsWith('https') ? '; Secure' : ''}`);
  res.redirect('/');
});

app.get('/logout', (req, res) => {
  sessions.delete(sid(req));
  res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0');
  res.redirect('/');
});

const auth = (req, res, next) => ((req.user = sessions.get(sid(req))) ? next() : res.status(401).json({ error: 'login' }));

// Re-checks live via the bot that the user still has "Server verwalten" on this guild
const guildAuth = async (req, res, next) => {
  const guild = client.guilds.cache.get(req.params.guildId);
  const member = await guild?.members.fetch(req.user.id).catch(() => null);
  if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) return res.status(403).json({ error: 'Kein Zugriff' });
  req.guild = guild;
  next();
};

app.get('/api/me', auth, (req, res) => {
  const { guilds, ...user } = req.user;
  res.json({
    ...user,
    guilds: guilds.map((g) => ({
      ...g,
      botIn: client.guilds.cache.has(g.id),
      invite: `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: CLIENT_ID, scope: 'bot', permissions: BOT_PERMS, guild_id: g.id, disable_guild_select: 'true' })}`,
    })),
  });
});

app.get('/api/g/:guildId/meta', auth, guildAuth, (req, res) => {
  const g = req.guild;
  const pick = (type) => g.channels.cache.filter((c) => c.type === type).sort((a, b) => a.rawPosition - b.rawPosition).map((c) => ({ id: c.id, name: c.name }));
  res.json({
    guild: { id: g.id, name: g.name, icon: g.iconURL() },
    textChannels: pick(ChannelType.GuildText),
    categories: pick(ChannelType.GuildCategory),
    roles: g.roles.cache.filter((r) => r.id !== g.id && !r.managed).sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, name: r.name })),
  });
});

app.get('/api/g/:guildId/config', auth, guildAuth, (req, res) => res.json(loadConfig(req.guild.id)));
app.post('/api/g/:guildId/config', auth, guildAuth, (req, res) => {
  const cfg = sanitize(req.body);
  try {
    saveConfig(req.guild.id, cfg);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: `Speichern fehlgeschlagen: ${e.code || e.message}` });
  }
  res.json(cfg);
});

app.post('/api/g/:guildId/panel', auth, guildAuth, async (req, res) => {
  try {
    await sendPanel(req.guild.id);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: `Panel konnte nicht gesendet werden: ${e.message}` });
  }
});

app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));

client.once('clientReady', () => {
  console.log(`Bot online als ${client.user.tag} auf ${client.guilds.cache.size} Servern`);
  app.listen(PORT, () => console.log(`Dashboard: ${BASE_URL}`));
});
client.login(DISCORD_TOKEN);
