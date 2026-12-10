import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIgnore, skips, defaultRules, engineRules, isJunk } from '../lib/ignore.js';

const check = (text, cases, base = '') => {
  const shared = parseIgnore(text, base);
  for (const [path, isDir, want] of cases) {
    assert.equal(skips({ shared }, path, isDir), want, `${JSON.stringify(text)} vs ${path}${isDir ? '/' : ''}`);
  }
};

test('a bare name matches at any depth; a slash ties it to the rule\'s folder', () => {
  check('build\n', [['build', true, true], ['src/build', true, true], ['build.txt', false, false]]);
  check('/build\n', [['build', true, true], ['src/build', true, false]]);
  check('docs/out\n', [['docs/out', true, true], ['x/docs/out', true, false]]);
});

test('a trailing slash means folders only', () => {
  check('logs/\n', [['logs', true, true], ['logs', false, false], ['a/logs', true, true]]);
});

test('stars stay inside one folder, double stars cross them', () => {
  check('*.log\n', [['a.log', false, true], ['deep/er/b.log', false, true], ['a.logs', false, false]]);
  check('src/*.js\n', [['src/a.js', false, true], ['src/x/a.js', false, false]]);
  check('**/cache\n', [['cache', true, true], ['a/b/cache', true, true]]);
  check('assets/**/tmp\n', [['assets/tmp', true, true], ['assets/a/b/tmp', true, true], ['tmp', true, false]]);
  check('out/**\n', [['out/a', false, true], ['out/a/b', false, true], ['out', true, false]]);
  check('?.txt\n', [['a.txt', false, true], ['ab.txt', false, false]]);
  check('[ab].c\n[!x]y\n', [['a.c', false, true], ['c.c', false, false], ['zy', false, true], ['xy', false, false]]);
});

test('the last matching rule wins, and ! brings a file back', () => {
  check('*.png\n!keep.png\n', [['a.png', false, true], ['keep.png', false, false]]);
  check('!keep.png\n*.png\n', [['keep.png', false, true]]);
});

test('comments, blank lines and escapes', () => {
  check('# not a rule\n\n\\#hash\n\\!bang\nspace \n', [
    ['#hash', false, true], ['!bang', false, true], ['space', false, true], ['# not a rule', false, false],
  ]);
  check('a.b\n', [['a.b', false, true], ['aXb', false, false]]);
  check('we(ird)+name\n', [['we(ird)+name', false, true]]);
});

test('a nested .gitignore only speaks for its own folder', () => {
  check('/dist\n*.tmp\n', [
    ['tools/dist', true, true], ['dist', true, false], ['tools/x/dist', true, false],
    ['tools/a.tmp', false, true], ['tools/deep/a.tmp', false, true], ['a.tmp', false, false],
  ], 'tools/');
});

test('.cloverprintignore outranks .gitignore and the defaults', () => {
  const shared = [...defaultRules(), ...parseIgnore('build/\n')];
  assert.equal(skips({ shared }, 'node_modules', true), true);
  assert.equal(skips({ shared }, 'build', true), true);
  const own = parseIgnore('!node_modules/\n!build/\nsecret.txt\n');
  assert.equal(skips({ own, shared }, 'node_modules', true), false);
  assert.equal(skips({ own, shared }, 'build', true), false);
  assert.equal(skips({ own, shared }, 'secret.txt', false), true);
});

test('version-control folders and system clutter can never be included', () => {
  const own = parseIgnore('!.git/\n!.DS_Store\n');
  assert.equal(skips({ own }, '.git', true), true);
  assert.equal(skips({ own }, 'sub/.DS_Store', false), true);
  assert.ok(isJunk('Thumbs.db') && isJunk('.Trash') && !isJunk('.gitignore') && !isJunk('.github'));
});

test('engine caches are skipped only in that engine\'s projects', () => {
  assert.deepEqual(engineRules(['README.md', 'Library']), []);
  const unity = parseIgnore(engineRules(['Assets', 'ProjectSettings', 'Library']).join('\n'));
  assert.equal(skips({ shared: unity }, 'Library', true), true);
  assert.equal(skips({ shared: unity }, 'Assets/Library', true), false, 'only at the project root');
  const godot = parseIgnore(engineRules(['project.godot']).join('\n'));
  assert.equal(skips({ shared: godot }, '.godot', true), true);
  const unreal = parseIgnore(engineRules(['MyGame.uproject']).join('\n'));
  assert.equal(skips({ shared: unreal }, 'Intermediate', true), true);
  assert.equal(skips({ shared: unreal }, 'Content', true), false);
});
