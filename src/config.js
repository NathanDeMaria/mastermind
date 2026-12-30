import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HEX = /^#[0-9a-f]{6}$/i;
const THEME_KEYS = ['background', 'text', 'mutedText', 'tile', 'tileText', 'tileSelected', 'tileSelectedText', 'accent'];
const MESSAGE_KEYS = ['title', 'intro', 'mistakes', 'correct', 'wrong', 'oneAway', 'alreadyGuessed', 'boardChanged',
  'winTitle', 'winBody', 'lossTitle', 'lossBody', 'retryWait', 'retryButton'];

export const normalize = (s) => String(s).trim().replace(/\s+/g, ' ').toLowerCase();

/** Returns a list of plain-English problems; empty means the config is good. */
export function configProblems(config) {
  const problems = [];
  const isText = (v) => typeof v === 'string' && v.trim() !== '';
  const number = (value, name, min, max, whole = true) => {
    if (typeof value !== 'number' || !(value >= min && value <= max) || (whole && !Number.isInteger(value))) {
      problems.push(`${name} must be a ${whole ? 'whole ' : ''}number from ${min} to ${max}.`);
    }
  };

  const groups = Array.isArray(config?.groups) ? config.groups : [];
  if (groups.length !== 4) problems.push(`The puzzle needs exactly 4 groups; found ${groups.length}.`);

  const seen = new Map();
  groups.forEach((group, i) => {
    const name = isText(group?.category) ? `"${group.category}"` : `Group ${i + 1}`;
    if (!isText(group?.category)) problems.push(`Group ${i + 1} needs a category name.`);
    if (!HEX.test(group?.color ?? '')) problems.push(`${name} needs a color like "#e3b341".`);
    const items = Array.isArray(group?.items) ? group.items : [];
    if (items.length !== 4) problems.push(`${name} needs exactly 4 items; found ${items.length}.`);
    for (const item of items) {
      if (!isText(item)) {
        problems.push(`${name} has an item that is blank or not text (put it in quotes).`);
        continue;
      }
      if (item.trim().length > 30) problems.push(`"${item}" is too long for a tile (30 characters max).`);
      const key = normalize(item);
      if (seen.has(key)) problems.push(`"${item}" is used twice (${seen.get(key)} and ${name}).`);
      else seen.set(key, name);
    }
  });

  number(config?.mistakeLimit, 'mistakeLimit', 1, 10);
  number(config?.retryDelaySeconds, 'retryDelaySeconds', 0, 86400);
  number(config?.webhook?.timeoutSeconds, 'webhook.timeoutSeconds', 0.05, 60, false);
  number(config?.webhook?.maxAttempts, 'webhook.maxAttempts', 1, 10);
  number(config?.webhook?.retryWaitSeconds, 'webhook.retryWaitSeconds', 0, 60, false);
  if (typeof config?.lossWebhook?.enabled !== 'boolean') problems.push('lossWebhook.enabled must be true or false.');
  for (const key of THEME_KEYS) {
    if (!HEX.test(config?.theme?.[key] ?? '')) problems.push(`theme.${key} must be a color like "#10231e".`);
  }
  for (const key of MESSAGE_KEYS) {
    if (typeof config?.messages?.[key] !== 'string') problems.push(`messages.${key} is missing (use "" for no text).`);
  }
  return problems;
}

export function readSecrets(env) {
  const get = (name) => (env[name] ?? '').trim();
  return {
    hostPin: get('HOST_PIN'),
    solveUrl: get('SOLVE_WEBHOOK_URL'),
    testUrl: get('TEST_WEBHOOK_URL'),
    lossUrl: get('LOSS_WEBHOOK_URL'),
    port: get('PORT') || '3000',
  };
}

export function secretProblems(secrets, config) {
  const problems = [];
  if (!/^\d{4,12}$/.test(secrets.hostPin)) problems.push('HOST_PIN in .env must be 4 to 12 digits.');
  const checkUrl = (value, name) => {
    let ok = false;
    try { ok = ['http:', 'https:'].includes(new URL(value).protocol); } catch { /* reported below */ }
    // Never echo the value: the webhook ID is a secret.
    if (!ok) problems.push(`${name} in .env must be a full address starting with http:// or https://.`);
  };
  checkUrl(secrets.solveUrl, 'SOLVE_WEBHOOK_URL');
  if (secrets.testUrl) checkUrl(secrets.testUrl, 'TEST_WEBHOOK_URL');
  if (config?.lossWebhook?.enabled) checkUrl(secrets.lossUrl, 'LOSS_WEBHOOK_URL (needed because lossWebhook is on)');
  const port = Number(secrets.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT in .env must be a number from 1 to 65535.');
  return problems;
}

/** Trims tile text so stray spaces in the config can't cause mismatches. */
export function cleanConfig(config) {
  return {
    ...config,
    groups: config.groups.map((g) => ({
      ...g,
      category: g.category.trim(),
      items: g.items.map((s) => s.trim().replace(/\s+/g, ' ')),
    })),
  };
}

export async function loadConfigFile(root) {
  const file = ['config.local.js', 'config.js'].find((f) => existsSync(join(root, f)));
  if (!file) throw new Error('config.js is missing.');
  const module = await import(pathToFileURL(join(root, file)).href);
  return { file, config: module.default };
}
