import test from 'node:test';
import assert from 'node:assert/strict';
import placeholder from '../config.js';
import { configProblems, readSecrets, secretProblems } from '../src/config.js';
import { testConfig } from './helpers.js';

const broken = (change) => { const c = testConfig(); change(c); return configProblems(c).join('\n'); };

test('the included puzzle is valid', () => assert.deepEqual(configProblems(placeholder), []));
test('needs 4 groups', () => assert.match(broken((c) => c.groups.pop()), /exactly 4 groups; found 3/));
test('needs 4 items per group', () => assert.match(broken((c) => c.groups[0].items.pop()), /exactly 4 items; found 3/));
test('finds duplicates, ignoring case and spaces', () => {
  assert.match(broken((c) => { c.groups[1].items[0] = ' a1 '; }), /used twice/);
});
test('checks numbers and colors', () => {
  assert.match(broken((c) => { c.mistakeLimit = 0; c.theme.accent = 'gold'; }), /mistakeLimit[\s\S]*theme\.accent/);
});
test('an empty config gives messages, not a crash', () => assert.ok(configProblems(undefined).length > 0));

test('checks .env without printing its values', () => {
  const problems = secretProblems(readSecrets({ HOST_PIN: 'abc', SOLVE_WEBHOOK_URL: 'private-thing' }), testConfig()).join('\n');
  assert.match(problems, /HOST_PIN[\s\S]*SOLVE_WEBHOOK_URL/);
  assert.doesNotMatch(problems, /private-thing/);
});
test('the loss URL is only required when the loss webhook is on', () => {
  const secrets = readSecrets({ HOST_PIN: '1234', SOLVE_WEBHOOK_URL: 'http://x/y' });
  assert.deepEqual(secretProblems(secrets, testConfig()), []);
  assert.match(secretProblems(secrets, testConfig({ lossWebhook: { enabled: true } })).join(), /LOSS_WEBHOOK_URL/);
});
