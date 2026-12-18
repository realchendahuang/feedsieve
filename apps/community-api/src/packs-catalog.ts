/**
 * 社区规则包与 Starter Pack 静态捆绑目录（零数据库迁移、零运行期磁盘 IO）：
 * 直接从仓库 `community/packs/index.json` 与对应包体 JSON 静态捆绑，
 * 启动/首次读取时经 `@feedsieve/community-lists` 强校验器（含 ReDoS 与越权拦截）过滤，
 * 同时服务官网 `/packs` SSR 与只读 CORS 接口 `/v1/packs/*`。
 */
import {
  validateCommunityPack,
  validatePacksIndex,
  type CommunityPack,
  type PacksIndex,
  type PacksIndexItem,
} from '@feedsieve/community-lists';
import rawPacksIndex from '../../../community/packs/index.json';
import { GITHUB_URL, SITE_URL } from './site/site';

const BUNDLED_PACK_MODULES = import.meta.glob<unknown>(
  ['../../../community/packs/filters/*.json', '../../../community/packs/starters/*.json'],
  { eager: true, import: 'default' },
);

export interface CatalogPackRecord {
  meta: PacksIndexItem;
  pack: CommunityPack;
  /** 供扩展直接粘贴订阅的公开只读 JSON 地址（原生 CORS） */
  subscribe_url: string;
  /** 仓库内开源审阅源文件路径 */
  github_url: string;
}

export interface PacksCatalogPayload {
  schema_version: 1;
  generated_at: string;
  index: PacksIndex;
  packs: CatalogPackRecord[];
}

let cachedCatalog: PacksCatalogPayload | null = null;
let cachedById: Map<string, CatalogPackRecord> | null = null;

function buildCatalog(): { payload: PacksCatalogPayload; byId: Map<string, CatalogPackRecord> } {
  const parsedIndex = validatePacksIndex(rawPacksIndex);
  if (!parsedIndex.ok) {
    throw new Error(`invalid_bundled_packs_index:${parsedIndex.error}`);
  }

  const byRelPath = new Map<string, unknown>();
  for (const [fullPath, mod] of Object.entries(BUNDLED_PACK_MODULES)) {
    const marker = '/community/packs/';
    const idx = fullPath.indexOf(marker);
    const rel =
      idx >= 0 ? fullPath.slice(idx + marker.length) : fullPath.replace(/^.*\/packs\//, '');
    byRelPath.set(rel, mod);
  }

  const packs: CatalogPackRecord[] = [];
  const byId = new Map<string, CatalogPackRecord>();

  for (const meta of parsedIndex.value.packs) {
    const rawPack = byRelPath.get(meta.path);
    if (!rawPack) continue;
    const parsedPack = validateCommunityPack(rawPack);
    if (!parsedPack.ok) continue;
    if (parsedPack.value.id !== meta.id || parsedPack.value.kind !== meta.kind) continue;

    const record: CatalogPackRecord = {
      meta,
      pack: parsedPack.value,
      subscribe_url: `${SITE_URL}/v1/packs/${encodeURIComponent(meta.id)}.json`,
      github_url: `${GITHUB_URL}/blob/main/community/packs/${meta.path}`,
    };
    packs.push(record);
    byId.set(meta.id, record);
  }

  const index: PacksIndex = {
    schema_version: 1,
    generated_at: parsedIndex.value.generated_at,
    packs: packs.map((p) => p.meta),
  };

  return {
    payload: {
      schema_version: 1,
      generated_at: index.generated_at,
      index,
      packs,
    },
    byId,
  };
}

function ensureCatalog(): { payload: PacksCatalogPayload; byId: Map<string, CatalogPackRecord> } {
  if (!cachedCatalog || !cachedById) {
    const built = buildCatalog();
    cachedCatalog = built.payload;
    cachedById = built.byId;
  }
  return { payload: cachedCatalog, byId: cachedById };
}

/** 官网 `/packs` 完整目录数据（含索引元数据与各包预览内容）。 */
export function getPacksCatalog(): PacksCatalogPayload {
  return ensureCatalog().payload;
}

/** `GET /v1/packs/index.json` 机器可读索引。 */
export function getPacksIndex(): PacksIndex {
  return ensureCatalog().payload.index;
}

/** `GET /v1/packs/:id.json` 单包读取（id 不带 `.json` 后缀）。 */
export function getPackRecordById(rawId: string): CatalogPackRecord | null {
  const id = rawId.endsWith('.json') ? rawId.slice(0, -5) : rawId;
  return ensureCatalog().byId.get(id) ?? null;
}
