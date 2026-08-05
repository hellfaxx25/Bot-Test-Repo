# Event & Moderation Bot

A Discord bot for community/event servers — server dashboard, giveaways, polls, moderation, tickets, auto-react, temp voice channels, scheduled events, and more, all configurable through a single `/panel` dashboard.

```
  •• ••    •    •••• •••• ••••• ••••••  •• ••••    •    •   • •••• •••••
 •  •• • •••• •   • ••••• •  • •  •  • • • •  • •  • •  • • • •••   •••••
 ••• • • • • • • •  •  •• •••• •  • •  • • •  •• •• •• •• •• • •  • ••••
```
*(Startup banner rendered live in the console — "MADE BY DANTE")*

---

## ✨ Features

### 🖥️ Server Dashboard (`/panel`)
A two-page, modern Discord **Components V2** dashboard (thumbnails, status dots, dividers, dot-matrix banner styling) that puts every module's settings behind one command:
- Welcome message & log channel setup
- Mod roles & role request configuration
- Ticket system settings
- Upcoming board configuration
- Giveaway module (see below)
- One-click **full server reset** — wipes every module's data (settings, posted rosters/events, scheduled posts, autopost configs, warnings, stats, reaction-approval history, giveaways, polls, auto-react rules, and temp VC config) back to default, all guild-scoped and confirmation-gated so it can't be triggered by accident

### 🎉 Giveaways
- `/giveaway create | end | reroll | delete | list`
- Panel-based creation wizard (channel select → prize/duration/winners modal)
- Click-to-enter public button, live entry-count updates
- Customizable join button label/emoji
- **Server-wide message template** (`/panel` → Giveaways → Message Template): custom title, description, footer, color, thumbnail, and main image — all with `%placeholder%` support (`%prize%`, `%endAtDiscordFormation%`, `%winners%`, `%organiser%`, `%enteredCount%`, plus global placeholders like `%botName%`, `%guildIcon%`, `%relativeTime%`, etc.)
- Built-in **Preview** button to test the template against sample data before it goes live
- Auto-ends on schedule via the background scheduler; safe to also end manually

### 📊 Polls
- `/poll create | end | delete | results`
- Up to 10 options, single or multiple-choice voting via a dropdown menu on the posted message
- Live-updating vote bars and percentages as people vote
- Optional auto-end duration or manual `/poll end`
- `End Poll` button on the message itself, permission-gated (Manage Messages) at click-time — not just at the slash-command level
- ⚠️ Auto-ending on a timer isn't wired into the scheduler yet — polls with a duration set currently need `/poll end` to close (the scheduler hook for this is ready to go, just needs `utils/scheduler.js` updated)

### 🛡️ Moderation
- `/ban`, `/kick`, `/timeout`, `/untimeout`, `/warn`, `/warnings` (list/view/clear), `/purge`
- Action confirmations use the compact **Components V2 "toast" style** (`✅ user was banned.` + dimmed reason/moderator subtext) instead of full embeds
- Full detail still logged to your configured mod-log channel as a classic embed
- `/warnings list` includes a live Refresh button

### 🔁 Auto-React
- `/autoreact`, `/react`, and a **React to Message** right-click context menu command
- Rule-based automatic reactions on matching messages, managed per-guild

### 🎙️ Temp Voice Channels
- Join-to-create voice channel support with auto-role and live member-count channel status, configurable via `/panel`

### 🎟️ Tickets, Role Requests, Events & Scheduling
- `/ticket` — ticket system
- `/rolerequest` — member role request flow with approval
- `/event`, `/schedule`, `/roster-lock-time` — event/roster panels with scheduled posting and lock times
- `/stats` — attendance/activity stats

### 🖼️ Embed Builder & Bot Config
- `/embed` — custom embed builder
- `/bot-config` — misc bot-level configuration
- `/welcome` — welcome message setup

### 🎨 Premium Visual Theme
- Shared color palette (`utils/theme.js`) — champagne gold accent, deep jewel-tone status colors (crimson/plum/amber/sea-green) — applied consistently across the panel, giveaways, polls, and every moderation embed
- Small-caps styling on major dashboard headers
- Dot-matrix ASCII banner on bot startup

---

## 🚀 Setup

```bash
npm install
```

Create a `.env` file in the project root:

```
DISCORD_TOKEN=your-bot-token-here
```

Deploy slash commands (required after adding/renaming/removing any command):

```bash
npm run deploy
```

Start the bot:

```bash
npm start
```

---

## 📁 Project Structure

```
commands/
  Auro_React/       autoreact, react, React to Message (context menu)
  Bot_Config/        bot-config
  EmbedBuilder/      embed
  Events/            event
  Giveaway/          giveaway
  Moderation/        ban, kick, timeout, untimeout, warn, warnings, purge
  Panel/             panel
  Poll/              poll
  Role_Request/       rolerequest
  Schedule/          schedule, rosterLockTime
  Stats/             stats
  Ticket/            ticket
  Welcome/           welcome

events/
  interactionCreate.js   handles every button/select-menu/modal interaction

utils/
  db.js                 core JSON data store + full-reset logic
  panelBuilder.js        /panel dashboard + all sub-panel screens
  giveawayBuilder.js      posted giveaway embed/button
  giveawayManager.js      giveaway create/end/reroll/sync logic
  giveawayWizardStore.js  in-memory /panel creation wizard sessions
  pollBuilder.js          posted poll embed/vote menu
  pollManager.js          poll create/vote/end/sync logic
  moderationBuilder.js    Components V2 mod-action confirmations
  placeholders.js         %placeholder% resolver for giveaway templates
  theme.js               shared premium color palette + small-caps helper
  duration.js             duration string parsing/formatting
  autoReactStore.js       auto-react rule storage
  tempVcStore.js          temp voice channel config storage
  scheduler.js            background sweep — auto-ends giveaways on schedule

data/
  *.json                  all persisted bot data (gitignored — see below)
```

---

## 💾 Data & Persistence

All bot data lives in flat JSON files under `data/` (guild settings, events, scheduled posts, autopost rosters, warnings, stats, reaction approvals, giveaways, polls). Auto-React rules and Temp VC settings keep their own separate files (`autoReactRules.json`, `tempVcSettings.json`).

**If you're hosting on a platform with an ephemeral filesystem (e.g. Railway without a Volume attached), this data will be wiped on every redeploy.** Attach a persistent volume mounted at your `data/` directory if you need settings/giveaways/polls/etc. to survive restarts.

---

## ⚠️ Deployment Notes

- Requires **discord.js v14.17+** (Components V2 support)
- **Case-sensitive filesystems**: this project was originally developed on Windows, where folder names like `Moderation` vs `moderation` resolve the same. Linux hosts (Railway, most VPS/containers) are case-sensitive — double-check any `require()` paths match your actual folder casing exactly before deploying, or you'll get `MODULE_NOT_FOUND` errors that don't reproduce locally.
- Re-run `npm run deploy` any time slash commands are added, renamed, or removed — Discord won't pick up command changes otherwise, and can take up to an hour to propagate globally.
- Set `DISCORD_TOKEN` (and any other `.env` values) in your host's environment variables — hosting platforms don't read your local `.env` file.

---

*Made by Dante*
