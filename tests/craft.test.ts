import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseForTask, classifyTask, launchPrompt } from '../src/server/craft.js';
import { PROMPTS } from '../src/shared/prompts.js';
import type { PromptSource } from '../src/server/prompts.js';

test('a task is classed by what it asks, so the office can pick a model for it', () => {
  assert.equal(classifyTask('Review pull request #12: look for bugs'), 'review');
  assert.equal(classifyTask('You are an adversarial reviewer of Mochi\'s work'), 'review');
  assert.equal(classifyTask('Design the cache layout and write an architecture note'), 'design');
  assert.equal(classifyTask('Fix a typo in the README'), 'mechanical');
  assert.equal(classifyTask('Rename getFoo to getBar'), 'mechanical');
  assert.equal(classifyTask('Implement dark mode and add tests'), 'implement');
  assert.equal(classifyTask(''), 'implement');
});

test('Claude tasks pick a model and effort when nobody chose one; an explicit pick stays', () => {
  assert.deepEqual(chooseForTask('claude', 'Review PR #4', {}), { model: 'sonnet', effort: 'high' });
  assert.deepEqual(chooseForTask('claude', 'Fix a typo in README', {}), { model: 'haiku', effort: 'low' });
  assert.deepEqual(chooseForTask('claude', 'Design the new meeting protocol', {}), { model: 'opus', effort: 'high' });
  assert.deepEqual(chooseForTask('claude', 'Add a dark mode toggle', {}), { model: 'sonnet', effort: 'medium' });
  assert.deepEqual(chooseForTask('claude', 'Add a dark mode toggle', { model: 'haiku', effort: 'max' }), { model: 'haiku', effort: 'max' });
  assert.deepEqual(chooseForTask('claude', 'Add a dark mode toggle', { model: 'opus' }), { model: 'opus', effort: 'medium' });
});

test('other providers keep their own models and only pick an effort that fits the task', () => {
  assert.deepEqual(chooseForTask('codex', 'Review PR #4', {}), { effort: 'high' });
  assert.deepEqual(chooseForTask('grok', 'Fix a typo', {}), { effort: 'low' });
  assert.deepEqual(chooseForTask('codex', 'Add a feature', { model: 'gpt-5.5' }), { model: 'gpt-5.5', effort: 'medium' });
  assert.deepEqual(chooseForTask('custom', 'Add a feature', {}), {});
});

test('a desk worker is launched with the office brief ahead of its task; stations, meetings and reviewers are not', () => {
  const source: PromptSource = { text: (id) => PROMPTS[id].text, agent: () => undefined };
  const launched = launchPrompt({ prompt: 'Add dark mode', prompts: source });
  assert.ok(launched?.startsWith(PROMPTS['worker.brief'].text));
  assert.ok(launched?.endsWith('Add dark mode'));
  assert.equal(launchPrompt({ prompt: 'Add dark mode', station: true, prompts: source }), 'Add dark mode');
  assert.equal(launchPrompt({ prompt: 'Sit down', meeting: true, prompts: source }), 'Sit down');
  assert.equal(launchPrompt({ prompt: 'Challenge this', reviewer: true, prompts: source }), 'Challenge this');
  assert.equal(launchPrompt({ prompt: undefined, prompts: source }), undefined);
  const rewritten: PromptSource = { text: (id) => (id === 'worker.brief' ? 'Follow the house rules.' : PROMPTS[id].text), agent: () => undefined };
  assert.equal(launchPrompt({ prompt: 'Do it', prompts: rewritten }), 'Follow the house rules.\n\nDo it');
  const off: PromptSource = { text: (id) => (id === 'worker.brief' ? '' : PROMPTS[id].text), agent: () => undefined };
  assert.equal(launchPrompt({ prompt: 'Do it', prompts: off }), 'Do it');
});

test('the worker brief tells agents the superpowers workflow, scoped delegation and model choice', () => {
  const brief = PROMPTS['worker.brief'].text;
  assert.match(brief, /AGENTS\.md|CLAUDE\.md/);
  assert.match(brief, /design|brainstorm/i);
  assert.match(brief, /plan/i);
  assert.match(brief, /failing test|TDD|test first/i);
  assert.match(brief, /verif/i);
  assert.match(brief, /hire_worker|office-workers/);
  assert.match(brief, /scope/i);
  assert.match(brief, /model/i);
  assert.equal(PROMPTS['worker.brief'].optional, true);
});
