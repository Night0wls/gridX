import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const TEAM_LEAD = 'Kav1nduAkalanka';

const SHARED_PATHS = [
  'frontend-web/src/App.tsx',
  'frontend-web/index.html',
  'frontend-web/package.json',
  'frontend-web/package-lock.json',
  'frontend-web/src/index.css',
  'frontend-web/src/components/layout/',
  'frontend-web/src/types/',
  'frontend-web/src/services/',
  'docs/',
  '.github/',
];

const errors = [];
const warnings = [];

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

// 1. Scan source files for empty stubs & domain rule violations
const sourceFiles = [
  ...walkFiles(path.join(ROOT, 'frontend-web', 'src')),
  ...walkFiles(path.join(ROOT, 'backend', 'app')),
];

for (const file of sourceFiles) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const stat = fs.statSync(file);

  if (stat.size === 0) {
    errors.push(`Empty 0-byte stub file is not allowed: ${rel}`);
    continue;
  }

  if (!/\.(ts|tsx|js|jsx|py)$/.test(file)) continue;
  const raw = fs.readFileSync(file, 'utf8');
  // Strip comments so JSDoc warnings like "Never use current_load_kva" don't false-positive
  const content = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/#.*$/gm, '');

  // Rule 1: Never use from_pole_id / to_pole_id
  if (/\b(from_pole_id|to_pole_id)\b/.test(content)) {
    errors.push(`Domain Rule 1 violation in ${rel}: use start_pole_id / end_pole_id instead of from_pole_id / to_pole_id.`);
  }

  // Rule 5: Never read static current_load_kva in UI components
  if (rel.startsWith('frontend-web/src/components/') && /\bcurrent_load_kva\b/.test(content)) {
    errors.push(`Domain Rule 5 violation in ${rel}: do not use static current_load_kva; compute dynamic ADMD (0.4 * sum(contract_demand_kva)).`);
  }
}

// 2. PR-only Boundary & Spaghetti Checks
const baseRef = process.env.BASE_REF;
const prAuthor = process.env.PR_AUTHOR || '';
const prLabels = new Set(
  (process.env.PR_LABELS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
);

async function hydratePrLabels() {
  const prNumberMatch = (process.env.GITHUB_REF || '').match(
    /^refs\/pull\/(\d+)\/(?:merge|head)$/
  );
  const prNumber = process.env.PR_NUMBER || prNumberMatch?.[1];

  if (
    prLabels.size > 0 ||
    !baseRef ||
    !prNumber ||
    !process.env.GITHUB_REPOSITORY
  ) {
    return;
  }

  try {
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    const response = await fetch(
      `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/issues/${prNumber}/labels`,
      { headers }
    );
    if (!response.ok) {
      warnings.push(`Could not read PR labels: GitHub API returned ${response.status}.`);
      return;
    }

    const labels = await response.json();
    for (const label of labels) {
      if (typeof label?.name === 'string') {
        prLabels.add(label.name);
      }
    }
  } catch (err) {
    warnings.push(`Could not read PR labels: ${err.message}`);
  }
}

if (baseRef) {
  await hydratePrLabels();

  let changedFiles = [];
  try {
    const out = execSync(`git diff --name-only origin/${baseRef}...HEAD`, {
      encoding: 'utf8',
    });
    changedFiles = out
      .split(/\r?\n/)
      .map(s => s.trim().replace(/\\/g, '/'))
      .filter(Boolean);
  } catch (err) {
    warnings.push(`Could not compute git diff against origin/${baseRef}: ${err.message}`);
  }

  const isLead = prAuthor.toLowerCase() === TEAM_LEAD.toLowerCase();

  if (!isLead && changedFiles.length > 0) {
    // Check shared files
    if (!prLabels.has('allow-shared-edit')) {
      const touchedShared = changedFiles.filter(f =>
        SHARED_PATHS.some(prefix => f === prefix || f.startsWith(prefix))
      );
      if (touchedShared.length > 0) {
        errors.push(
          `Shared/core files modified by @${prAuthor} without 'allow-shared-edit' label: ${touchedShared.join(', ')}. Ask @${TEAM_LEAD} to review or apply the label.`
        );
      }
    }

    // Check cross-module edits
    if (!prLabels.has('allow-cross-module')) {
      const touchedModules = new Set();
      for (const f of changedFiles) {
        const match = f.match(/^frontend-web\/src\/components\/modules\/([^/]+)\//);
        if (match) touchedModules.add(match[1]);
      }
      if (touchedModules.size > 1) {
        errors.push(
          `PR touches multiple module folders (${[...touchedModules].join(', ')}). Keep changes inside your own module folder or ask @${TEAM_LEAD} for the 'allow-cross-module' label.`
        );
      }
    }
  }

  // Warn on oversized component files (> 500 lines)
  for (const rel of changedFiles) {
    if (!/\.(ts|tsx)$/.test(rel)) continue;
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    const lineCount = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
    if (lineCount > 500) {
      warnings.push(`${rel} is ${lineCount} lines long (> 500). Consider splitting into smaller components/helpers.`);
    }
  }
}

for (const w of warnings) {
  console.log(`::warning::${w}`);
}

if (errors.length > 0) {
  console.error('\n❌ GridX Guardrail Check Failed:\n');
  for (const e of errors) {
    console.error(`  - ${e}`);
  }
  process.exit(1);
}

console.log(`✅ GridX Guardrail Check Passed (${sourceFiles.length} source files scanned).`);
