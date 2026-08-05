# Event / Mod / Welcomer Bot

A Discord.js v14 bot with three modules:

- **Moderation** — ban, kick, timeout, warn, warnings, purge, with a mod-log channel.
- **Welcomer** — customizable welcome message + image posted when someone joins.
- **Event Roster Panels** — multi-event signup panels (Join / Leave / Lock, main + subs, auto-promotion) like the screenshot you shared. You can run as many of these panels at once as you want, in any channel.
- **Config Dashboard** (`/panel`) — an in-Discord control panel to set the welcome channel, log channel, mod roles, and welcome message without touching code.

## 1. Create the bot on Discord

1. Go to https://discord.com/developers/applications → **New Application**.
2. Open the **Bot** tab → **Reset Token** → copy it (this is your `DISCORD_TOKEN`).
3. On the same Bot tab, turn ON these **Privileged Gateway Intents**:
   - Server Members Intent
   - Message Content Intent
4. Go to **General Information** → copy the **Application ID** (this is your `CLIENT_ID`).
5. Go to **OAuth2 → URL Generator**:
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: Administrator (easiest), or at minimum: Manage Roles, Kick Members, Ban Members, Moderate Members, Manage Messages, Manage Events, Send Messages, Embed Links, Read Message History.
   - Copy the generated URL, open it, and invite the bot to your server.

## 2. Install & configure

```bash
npm install
cp .env.example .env
```

Fill in `.env`:
```
DISCORD_TOKEN=your-bot-token
CLIENT_ID=your-application-id
GUILD_ID=your-test-server-id   # optional but recommended while testing — instant command updates
```

## 3. Deploy slash commands & start the bot

```bash
npm run deploy   # registers all slash commands
npm start        # starts the bot
```

Leave `GUILD_ID` blank once you're ready to deploy globally (takes up to ~1 hour to show everywhere).

## Commands

**Moderation** (needs the matching Discord permission)
- `/ban user reason delete_days`
- `/kick user reason`
- `/timeout user duration unit reason`
- `/untimeout user`
- `/warn user reason`
- `/warnings list|clear user`
- `/purge amount [user]`

**Welcomer** (needs Manage Server)
- `/welcome setup channel message image` — `message` supports `{user}`, `{server}`, `{memberCount}`.
- `/welcome test` — preview it on yourself.
- `/welcome disable`

**Event Roster Panels** (needs Manage Events)
- `/event create [channel] [thumbnail]` — opens a form: title, description, category, main slots, sub slots. Posts a live panel with ✅ Join / ❌ Leave / 🔒 Lock buttons — exactly like your screenshot, and you can create as many separate panels as you like. The `thumbnail` image URL is optional and set via the command itself, not the form.
- `/event list` — shows every active panel and its fill count.
- `/event close message_id` — locks a panel.
- `/event delete message_id` — deletes a panel and its data.

Roster behavior:
- Clicking **Join** fills the next open main slot, then overflows to subs once main is full.
- Clicking **Leave** removes you and auto-promotes the next waiting sub into the open main slot.
- **Lock/Unlock** can only be used by the event host or someone with Manage Events, and instantly greys out Join while locked.
- **Attendance tracking:** the first time someone lands a **main** roster slot on a panel (either by joining directly or being promoted from subs), it's permanently credited to their stats under that panel's **category** — leaving afterward does not remove the credit, and rejoining the same panel won't double-count it.

**Stats**
- `/stats [user]` — shows an attendance card (total events attended, last attendance, and a per-category breakdown like "Informal: 36, Bizwar: 8...") for yourself or someone else, styled after the reference screenshot you shared.

**Dashboard**
- `/panel` (needs Manage Server) — select your welcome channel, log channel, and mod roles from dropdowns, and edit the welcome message, all without commands or code.

## Data storage

Everything (guild settings, warnings, and every event panel) is stored as plain JSON in `/data`. No external database required. Back up that folder if you want to preserve state across migrations.

## Notes / things you may want to customize

- Welcome messages currently use a Discord embed with a thumbnail/image URL, not a generated image "card" — if you want a Photoshop-style banner with the user's avatar composited onto a background, that needs `canvas` or a hosted image-generation step; ask and it can be added.
- The roster panel shows the host with a 🏆 crown if they join their own roster, matching your screenshot's example.
- All moderation actions are logged to the channel you set via `/panel` or `/welcome`-style setup if `logChannelId` is configured.
