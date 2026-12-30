// Emit locations and rule names only. Never write matching source or secret values.
import { Linter } from 'eslint';
import js from '@eslint/js';
import security from 'eslint-plugin-security';
import noSecrets from 'eslint-plugin-no-secrets';
import globals from 'globals';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const revision = process.argv[2];
if (revision && !/^[a-f0-9]{40}$/.test(revision)) throw new Error('Expected a full Git SHA');
const files = [...new Set(execFileSync('git', revision ? ['ls-tree', '-r', '-z', '--name-only', revision] : [
  'ls-files', '-z', '--cached', '--others', '--exclude-standard'
], {encoding: 'utf8'}).split('\0'))].filter(f => (revision || existsSync(f)) && /\.(?:[cm]?js|jsx|html|ps1)$/i.test(f)).sort();
const rules = {
  ...js.configs.recommended.rules,
  'no-unused-vars': 'off', // JSX and HTML references are outside Espree scope
  'no-irregular-whitespace': ['error', {skipTemplates: true, skipJSXText: true}],
  'no-eval': 'error', 'no-implied-eval': 'error', 'no-new-func': 'error',
  'no-script-url': 'error', 'no-secrets/no-secrets': 'error',
  'security/detect-eval-with-expression': 'error',
  'security/detect-bidi-characters': 'error',
  'security/detect-new-buffer': 'error',
  'security/detect-buffer-noassert': 'error',
  'security/detect-pseudoRandomBytes': 'error',
  'security/detect-disable-mustache-escape': 'error',
  'security/detect-no-csrf-before-method-override': 'error',
};
const linter = new Linter();
const findings = [];
let units = 0;
function lint(file, text, sourceType) {
  units++;
  const results = linter.verify(text, [{
    plugins: { security, 'no-secrets': noSecrets },
    languageOptions: {
      sourceType, ecmaVersion: 'latest', globals: {...globals.node, ...globals.browser},
      parserOptions: {ecmaFeatures: {jsx: true}},
    },
    rules,
  }], {allowInlineConfig: false});
  for (const {line, column, ruleId, severity} of results) {
    findings.push({file, line, column, rule: ruleId || 'parse-error', severity});
  }
}
for (const file of files) {
  const text = revision ? execFileSync('git', ['show', revision+':'+file], {encoding:'utf8',maxBuffer:8*1024*1024}) : readFileSync(file, 'utf8');
  if (file.endsWith('.html')) {
    for (const m of text.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script>/gi)) {
      if (!m[2].trim()) continue;
      const offset = text.slice(0,m.index).split('\n').length - 1;
      lint(file, '\n'.repeat(offset) + m[2], /type=["']module/.test(m[1]) ? 'module' : 'script');
    }
  } else if (!file.endsWith('.ps1')) {
    lint(file, text, file.endsWith('.cjs') ? 'commonjs' : 'module');
  }
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.replace(/\\["']/g, '"');
    if (/(?:^|[\s.$,{])["']?(?:password|passwd|api_?key|(?:jwt_)?(?:access_)?secret|import_secret|test_password|admin_password)["']?\s*[:=]\s*["'][^'"]+["']/i.test(line)
        || /process\.env\.\w*(?:PASSWORD|SECRET|API_KEY)\s*\|\|\s*["'][^"']+["']/i.test(line)
        || /postgres(?:ql)?:\/\/[^/\s:@]+:[^/\s@]+@/i.test(line)) {
      findings.push({file, line:i+1, rule:'project/literal-credential',severity:2});
    }
  }
}
if (!units) throw new Error('No JavaScript inputs found');
console.log(JSON.stringify({
  revision: revision || 'worktree', timestamp:new Date().toISOString(), eslint:Linter.version, files, units,
  rules:Object.keys(rules).filter(k=>rules[k]!=='off').concat('project/literal-credential'),
  findings
}, null, 2));
if (findings.length) process.exitCode = 1;
