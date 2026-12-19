#!/usr/bin/env node
/**
 * 社区资产门禁校验（零外部依赖，与 keyword-packs:check 对称）：
 * 1. 用 community/schema/account-list.schema.json 真实校验 community/lists/official.json，
 *    并叠加 parseSnapshotBody 业务不变量校验；
 * 2. 校验 community/packs/index.json、filters/*.json、starters/*.json 的文件一致性、
 *    SHA-256、封闭被动 Schema、ReDoS 门禁与 Starter Pack 黑名单交叉检查。
 *
 * 用法：node scripts/check-packs.mjs
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkSafeRegex,
  validateCommunityPack,
  validatePacksIndex,
} from '../packages/community-lists/src/packs.ts';
import { parseSnapshotBody } from '../packages/community-lists/src/validate.ts';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = resolve(repoRoot, 'community/schema/account-list.schema.json');
const officialListPath = resolve(repoRoot, 'community/lists/official.json');
const packsDir = resolve(repoRoot, 'community/packs');
const packsIndexPath = resolve(packsDir, 'index.json');

const SUPPORTED_SCHEMA_KEYS = new Set([
  '$schema',
  '$id',
  'title',
  'description',
  'type',
  'const',
  'enum',
  'required',
  'properties',
  'additionalProperties',
  'items',
  'minItems',
  'maxItems',
  'uniqueItems',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'pattern',
  'format',
  'allOf',
  'if',
  'then',
  'contains',
]);

const ISO_DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function jsonType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function matchesSchemaType(value, expected) {
  const actual = jsonType(value);
  if (expected === 'integer') return actual === 'number' && Number.isInteger(value);
  if (expected === 'number') return actual === 'number' && Number.isFinite(value);
  return actual === expected;
}

function byteCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function canonicalKey(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalKey).join(',')}]`;
  const entries = Object.keys(value)
    .toSorted(byteCompare)
    .map((k) => `${JSON.stringify(k)}:${canonicalKey(value[k])}`);
  return `{${entries.join(',')}}`;
}

/**
 * 严格按 JSON Schema 2020-12 子集校验数据；遇未知关键字直接报错，避免静默漏检。
 */
function validateAgainstSchema(value, schema, path, errors, maxErrors = 20) {
  if (errors.length >= maxErrors) return;
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    errors.push(`${path}: invalid schema node`);
    return;
  }
  for (const key of Object.keys(schema)) {
    if (!SUPPORTED_SCHEMA_KEYS.has(key)) {
      errors.push(`${path}: unsupported schema keyword "${key}"`);
      return;
    }
  }

  if ('type' in schema) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.some((t) => matchesSchemaType(value, t))) {
      errors.push(`${path}: expected type ${allowed.join('|')}, got ${jsonType(value)}`);
      return;
    }
  }
  if ('const' in schema && canonicalKey(value) !== canonicalKey(schema.const)) {
    errors.push(`${path}: expected const ${JSON.stringify(schema.const)}`);
    return;
  }
  if ('enum' in schema && !schema.enum.some((item) => canonicalKey(item) === canonicalKey(value))) {
    errors.push(`${path}: value ${JSON.stringify(value)} not in enum`);
    return;
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${path}: string length ${value.length} < minLength ${schema.minLength}`);
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push(`${path}: string length ${value.length} > maxLength ${schema.maxLength}`);
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${path}: string ${JSON.stringify(value)} does not match ${schema.pattern}`);
    }
    if (schema.format === 'date-time') {
      if (!ISO_DATE_TIME_RE.test(value) || !Number.isFinite(Date.parse(value))) {
        errors.push(`${path}: invalid date-time ${JSON.stringify(value)}`);
      }
    } else if (schema.format !== undefined) {
      errors.push(`${path}: unsupported format "${schema.format}"`);
    }
  }

  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push(`${path}: number ${value} < minimum ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push(`${path}: number ${value} > maximum ${schema.maximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`${path}: array length ${value.length} < minItems ${schema.minItems}`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push(`${path}: array length ${value.length} > maxItems ${schema.maxItems}`);
    }
    if (schema.uniqueItems) {
      const seen = new Set();
      for (let i = 0; i < value.length; i += 1) {
        const key = canonicalKey(value[i]);
        if (seen.has(key)) {
          errors.push(`${path}[${i}]: duplicate item`);
          break;
        }
        seen.add(key);
      }
    }
    if (schema.contains) {
      const matched = value.some((item) => {
        const sub = [];
        validateAgainstSchema(item, schema.contains, `${path}[]`, sub, 1);
        return sub.length === 0;
      });
      if (!matched) errors.push(`${path}: array does not match contains schema`);
    }
    if (schema.items) {
      for (let i = 0; i < value.length && errors.length < maxErrors; i += 1) {
        validateAgainstSchema(value[i], schema.items, `${path}[${i}]`, errors, maxErrors);
      }
    }
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const props = schema.properties ?? {};
    if (schema.required) {
      for (const req of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(value, req)) {
          errors.push(`${path}: missing required property "${req}"`);
        }
      }
    }
    for (const [k, v] of Object.entries(value)) {
      if (errors.length >= maxErrors) break;
      if (Object.prototype.hasOwnProperty.call(props, k)) {
        validateAgainstSchema(v, props[k], `${path}.${k}`, errors, maxErrors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}: unexpected property "${k}"`);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        validateAgainstSchema(v, schema.additionalProperties, `${path}.${k}`, errors, maxErrors);
      }
    }
  }

  if (Array.isArray(schema.allOf)) {
    for (const sub of schema.allOf) {
      if (errors.length >= maxErrors) break;
      validateAgainstSchema(value, sub, path, errors, maxErrors);
    }
  }
  if (schema.if && schema.then) {
    const condErrors = [];
    validateAgainstSchema(value, schema.if, path, condErrors, 1);
    if (condErrors.length === 0) {
      validateAgainstSchema(value, schema.then, path, errors, maxErrors);
    }
  }
}

async function listPackFiles(subdir) {
  const dir = resolve(packsDir, subdir);
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => `${subdir}/${entry.name}`);
}

function fail(message, details = []) {
  const lines = [`[packs:check] FAILED: ${message}`, ...details.map((d) => `  - ${d}`)];
  process.stderr.write(`${lines.join('\n')}\n`);
  process.exit(1);
}

async function main() {
  const [schemaRaw, officialRaw, indexRaw] = await Promise.all([
    readFile(schemaPath, 'utf8'),
    readFile(officialListPath, 'utf8'),
    readFile(packsIndexPath, 'utf8'),
  ]);

  const schema = JSON.parse(schemaRaw);
  const officialData = JSON.parse(officialRaw);

  // 1. 真实执行 account-list.schema.json 校验
  const schemaErrors = [];
  validateAgainstSchema(officialData, schema, '$', schemaErrors);
  if (schemaErrors.length > 0) {
    fail('community/lists/official.json failed account-list.schema.json', schemaErrors);
  }

  const parsedOfficial = parseSnapshotBody(officialRaw);
  if (!parsedOfficial.ok) {
    fail(`community/lists/official.json failed parseSnapshotBody: ${parsedOfficial.error}`);
  }
  const blacklistedHandles = new Set(
    parsedOfficial.value.entries.map((entry) => entry.handle.toLowerCase()),
  );

  // 2. 校验 community/packs/ 索引、磁盘文件、SHA-256、Schema、ReDoS 与黑名单交叉
  const parsedIndex = validatePacksIndex(JSON.parse(indexRaw));
  if (!parsedIndex.ok) {
    fail(`community/packs/index.json failed validatePacksIndex: ${parsedIndex.error}`);
  }

  const diskFiles = [
    ...(await listPackFiles('filters')),
    ...(await listPackFiles('starters')),
  ].toSorted(byteCompare);
  const indexedFiles = parsedIndex.value.packs.map((p) => p.path).toSorted(byteCompare);
  if (JSON.stringify(diskFiles) !== JSON.stringify(indexedFiles)) {
    fail('community/packs/index.json paths do not match files on disk', [
      `disk: ${JSON.stringify(diskFiles)}`,
      `index: ${JSON.stringify(indexedFiles)}`,
    ]);
  }

  const packErrors = [];
  for (const item of parsedIndex.value.packs) {
    const rawText = await readFile(resolve(packsDir, item.path), 'utf8');
    const actualSha = sha256Hex(rawText);
    if (actualSha !== item.sha256) {
      packErrors.push(`${item.path}: sha256 mismatch (expected ${item.sha256}, got ${actualSha})`);
      continue;
    }

    const parsedPack = validateCommunityPack(JSON.parse(rawText));
    if (!parsedPack.ok) {
      packErrors.push(`${item.path}: validateCommunityPack failed (${parsedPack.error})`);
      continue;
    }
    const pack = parsedPack.value;
    if (pack.id !== item.id) packErrors.push(`${item.path}: id mismatch`);
    if (pack.kind !== item.kind) packErrors.push(`${item.path}: kind mismatch`);
    if (pack.version !== item.version) packErrors.push(`${item.path}: version mismatch`);
    if (pack.category !== item.category) packErrors.push(`${item.path}: category mismatch`);
    if (canonicalKey(pack.name) !== canonicalKey(item.name)) {
      packErrors.push(`${item.path}: name mismatch`);
    }
    if (canonicalKey(pack.maintainer) !== canonicalKey(item.maintainer)) {
      packErrors.push(`${item.path}: maintainer mismatch`);
    }

    if (pack.kind === 'filter') {
      if (pack.rules.length !== item.item_count) {
        packErrors.push(`${item.path}: item_count mismatch`);
      }
      if (pack.default_action !== item.default_action) {
        packErrors.push(`${item.path}: default_action mismatch`);
      }
      for (const rule of pack.rules) {
        if (rule.regex) {
          const safe = checkSafeRegex(rule.regex.pattern, rule.regex.flags);
          if (!safe.ok) packErrors.push(`${item.path}: unsafe regex in ${rule.id} (${safe.error})`);
        }
      }
    } else {
      if (pack.entries.length !== item.item_count) {
        packErrors.push(`${item.path}: item_count mismatch`);
      }
      if (!pack.pledge.free_curation || !pack.pledge.no_paid_placement) {
        packErrors.push(`${item.path}: missing required starter pack pledge`);
      }
      for (const entry of pack.entries) {
        if (blacklistedHandles.has(entry.handle)) {
          packErrors.push(`${item.path}: handle @${entry.handle} is in official blocklist`);
        }
      }
    }
  }

  if (packErrors.length > 0) {
    fail('community/packs validation failed', packErrors);
  }

  process.stdout.write(
    `[packs:check] ok (official.json: ${parsedOfficial.value.entries.length} entries, ` +
      `${parsedOfficial.value.whitelist?.length ?? 0} whitelist; ` +
      `packs: ${parsedIndex.value.packs.length} packs)\n`,
  );
}

main().catch((err) => {
  fail(err instanceof Error ? err.message : String(err));
});
