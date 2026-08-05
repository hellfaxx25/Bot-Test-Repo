const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '..', 'data', 'botConfig.json');

const DEFAULTS = {
  status: 'online',       // online | idle | dnd | invisible
  activityType: null,     // Playing | Watching | Listening | Competing | Custom | null (cleared)
  activityText: '',
  lastUsername: null,     // informational only - Discord is the source of truth
  lastAvatarUrl: null,
};

function ensureFile() {
  if (!fs.existsSync(DATA_PATH)) {
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, JSON.stringify(DEFAULTS, null, 2));
  }
}

function getBotConfig() {
  ensureFile();
  try {
    const raw = fs.readFileSync(DATA_PATH, 'utf8');
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

function setBotConfig(patch) {
  const current = getBotConfig();
  const updated = { ...current, ...patch };
  ensureFile();
  fs.writeFileSync(DATA_PATH, JSON.stringify(updated, null, 2));
  return updated;
}

module.exports = { getBotConfig, setBotConfig };
