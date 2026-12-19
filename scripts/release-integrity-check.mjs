#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const required = [
  ['Flutter local database source', 'apps/mobile/lib/data/local_db.dart'],
  ['Android build bootstrap script', 'scripts/prepare-mobile-android.sh'],
  ['Full-stack production compose', 'docker-compose.full-stack.production.yml'],
  ['Full-stack TLS reverse proxy', 'Caddyfile.full-stack'],
  ['Production stack preflight', 'scripts/production-stack-preflight.mjs'],
  ['WhatsApp live credential checker', 'scripts/check-whatsapp-live.mjs'],
];
const generatedAtBuild = [
  ['Android platform project', 'apps/mobile/android'],
  ['API npm lockfile', 'apps/api/package-lock.json'],
  ['Flutter package lockfile', 'apps/mobile/pubspec.lock'],
];
const failures = [];
const warnings = [];
console.log('Dukkan release integrity check\n');
for (const [label, relative] of required) {
  const exists = fs.existsSync(path.join(root, relative));
  console.log(`${exists ? '[OK]' : '[MISSING]'} ${label}: ${relative}`);
  if (!exists) failures.push(`${label} is missing (${relative})`);
}

for (const [label, relative] of generatedAtBuild) {
  const exists = fs.existsSync(path.join(root, relative));
  console.log(`${exists ? '[OK]' : '[GENERATED AT BUILD]'} ${label}: ${relative}`);
  if (!exists) warnings.push(`${label} is not bundled; the setup/CI workflow must generate and verify it`);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const productionEnv = fs.readFileSync(path.join(root, '.env.production.example'), 'utf8');
const compose = fs.readFileSync(path.join(root, 'docker-compose.production.yml'), 'utf8');
const envVersion = productionEnv.match(/^DUKKAN_VERSION=(.+)$/m)?.[1]?.trim();
const composeVersion = compose.match(/image:\s*dukkan-erp:\$\{DUKKAN_VERSION:-([^}]+)\}/)?.[1]?.trim();
for (const [label, version] of [['.env.production.example', envVersion], ['docker-compose.production.yml fallback', composeVersion]]) {
  const ok = version === pkg.version;
  console.log(`${ok ? '[OK]' : '[MISMATCH]'} ${label}: ${version ?? 'not found'} (package ${pkg.version})`);
  if (!ok) failures.push(`${label} version does not match package.json`);
}

// Catch broken relative Dart imports while ignoring SDK and package imports.
const dartRoot = path.join(root, 'apps/mobile/lib');
if (fs.existsSync(dartRoot)) {
  const dartFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.dart')) dartFiles.push(full);
    }
  };
  walk(dartRoot);
  for (const file of dartFiles) {
    const source = fs.readFileSync(file, 'utf8');
    const imports = source.matchAll(/import\s+['"]([^'"]+)['"]/g);
    for (const match of imports) {
      const specifier = match[1];
      if (specifier.startsWith('dart:') || specifier.startsWith('package:')) continue;
      const target = path.resolve(path.dirname(file), specifier);
      if (!fs.existsSync(target)) {
        const message = `Broken Dart import: ${path.relative(root, file)} -> ${specifier}`;
        failures.push(message);
        console.log(`[BROKEN] ${message}`);
      }
    }
  }
}

console.log('');
if (failures.length) {
  console.error(`Source integrity FAILED: ${failures.length} required source issue(s) must be resolved.`);
  process.exitCode = 1;
} else {
  console.log('Source integrity passed.');
  if (warnings.length) {
    console.warn(`Build-time requirements: ${warnings.length}. These must be generated and tested by Flutter/Node CI before a production release.`);
    for (const warning of warnings) console.warn(` - ${warning}`);
  }
  console.log('This source check does not certify Android builds, PostgreSQL runtime, tax authority acceptance, device peripherals or production security.');
}
