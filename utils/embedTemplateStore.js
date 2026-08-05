const fs = require('fs');
const path = require('path');

const FILE_PATH = path.join(__dirname, '..', 'data', 'embedTemplates.json');

function ensureFile() {
  if (!fs.existsSync(FILE_PATH)) {
    fs.writeFileSync(FILE_PATH, JSON.stringify({}, null, 2));
  }
}

function loadAll() {
  ensureFile();
  try {
    const raw = fs.readFileSync(FILE_PATH, 'utf8');
    return JSON.parse(raw || '{}');
  } catch (err) {
    console.error('[embedTemplateStore] Failed to read/parse file, resetting.', err);
    return {};
  }
}

function saveAll(data) {
  fs.writeFileSync(FILE_PATH, JSON.stringify(data, null, 2));
}

function getGuildTemplates(guildId) {
  const all = loadAll();
  return all[guildId] || {};
}

function getTemplate(guildId, name) {
  const templates = getGuildTemplates(guildId);
  return templates[name] || null;
}

function saveTemplate(guildId, name, templateData) {
  const all = loadAll();
  if (!all[guildId]) all[guildId] = {};
  all[guildId][name] = {
    ...templateData,
    updatedAt: new Date().toISOString(),
  };
  saveAll(all);
  return all[guildId][name];
}

function deleteTemplate(guildId, name) {
  const all = loadAll();
  if (!all[guildId] || !all[guildId][name]) return false;
  delete all[guildId][name];
  saveAll(all);
  return true;
}

function listTemplateNames(guildId) {
  return Object.keys(getGuildTemplates(guildId));
}

module.exports = {
  getGuildTemplates,
  getTemplate,
  saveTemplate,
  deleteTemplate,
  listTemplateNames,
};
