require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Partials, Collection } = require('discord.js');
const { startScheduler } = require('./utils/scheduler');

// ---------- Startup banner ----------
// Hand-built 5x7 dot-matrix font (doubled horizontally for a chunkier look)
// instead of a figlet font — figlet's built-in fonts either render too
// dense (letters blur together once every filled pixel becomes a dot) or
// too wide for an 80-column terminal once converted. This one is sized and
// spaced by hand so "MADE BY" / "DANTE" both stay legible and fit 80 cols.
const BANNER_GLYPHS = {
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  ' ': ['...', '...', '...', '...', '...', '...', '...'],
};
const BANNER_DOT = '•';

function renderBannerLine(word) {
  const rows = ['', '', '', '', '', '', ''];
  for (const ch of word) {
    const glyph = BANNER_GLYPHS[ch];
    if (!glyph) continue; // unsupported char — skip rather than crash the banner
    for (let r = 0; r < 7; r++) {
      const doubled = glyph[r].split('').map((c) => c + c).join('');
      rows[r] += doubled.replace(/#/g, BANNER_DOT).replace(/\./g, ' ') + '  ';
    }
  }
  return rows.join('\n');
}

function printStartupBanner() {
  const line1 = renderBannerLine('MADE BY');
  const line2 = renderBannerLine('DANTE');
  const width = Math.max(...line1.split('\n').map((l) => l.length), ...line2.split('\n').map((l) => l.length));
  const center = (text) => text.split('\n').map((l) => ' '.repeat(Math.max(0, Math.floor((width - l.length) / 2))) + l).join('\n');
  console.log(`\x1b[36m${center(line1)}\n\n${center(line2)}\x1b[0m\n`);
}
printStartupBanner();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,      // needed for welcomer + moderation member fetches
    GatewayIntentBits.GuildMessages,     // needed for purge
    GatewayIntentBits.GuildVoiceStates,  // needed for temp voice channels (join/leave/move events)
    GatewayIntentBits.MessageContent,    // only needed if you add prefix/text-based features later
  ],
  partials: [Partials.GuildMember, Partials.User],
});

client.commands = new Collection();

// ---------- Load commands recursively from /commands ----------
function loadCommands(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      loadCommands(fullPath);
    } else if (entry.name.endsWith('.js')) {
      const command = require(fullPath);
      if (command?.data?.name) {
        client.commands.set(command.data.name, command);
      } else {
        console.warn(`[commands] Skipped ${fullPath} — missing "data"/"execute" export.`);
      }
    }
  }
}
loadCommands(path.join(__dirname, 'commands'));

// ---------- Load events from /events ----------
const eventsDir = path.join(__dirname, 'events');
for (const file of fs.readdirSync(eventsDir).filter(f => f.endsWith('.js'))) {
  const event = require(path.join(eventsDir, file));
  if (event.once) client.once(event.name, (...args) => event.execute(...args));
  else client.on(event.name, (...args) => event.execute(...args));
}

client.login(process.env.DISCORD_TOKEN);

// ---------- Start background scheduler ----------
// Checks scheduledEvents.json every 30s and posts any panel whose scheduled time has arrived.
startScheduler(client);
