import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const srcRoot = path.resolve('src');
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

test('every guarded feature module imports AuthModule so guards resolve at runtime', () => {
  const controllers = walk(srcRoot).filter((file) => file.endsWith('.controller.ts'));
  const guarded = controllers.filter((file) => fs.readFileSync(file, 'utf8').includes('@UseGuards('));
  const featureModules = guarded.filter((file) => !file.includes(`${path.sep}auth${path.sep}`));
  assert.ok(featureModules.length > 0, 'expected guarded feature controllers');
  for (const controller of featureModules) {
    const moduleFile = controller.replace(/\.controller\.ts$/, '.module.ts');
    assert.ok(fs.existsSync(moduleFile), `missing Nest module for ${controller}`);
    const source = fs.readFileSync(moduleFile, 'utf8');
    assert.match(source, /import\s*\{\s*AuthModule\s*\}\s*from\s*['"]\.\.\/auth\/auth\.module['"]/,
      `${path.relative(srcRoot, moduleFile)} must import AuthModule`);
    assert.match(source, /imports\s*:\s*\[[^\]]*AuthModule/,
      `${path.relative(srcRoot, moduleFile)} must register AuthModule in imports`);
  }
});
