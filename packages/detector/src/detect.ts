import {
  contentFingerprint,
  fingerprintTextV1,
  MIN_FINGERPRINT_LENGTH,
  normalizeForFingerprintV1,
} from './fingerprint';
import { DEFAULT_HEURISTICS, type HeuristicRule } from './heuristics';
import { normalizeText } from './normalize';
import { SIMHASH_HAMMING_THRESHOLD, hammingDistance, isSimhashV1, simhashFromHex } from './simhash';
import type { Detection, DetectionSource } from './types';

export function normalizeHandle(handle: string): string {
  return normalizeText(handle).trim().replace(/^@+/, '').toLowerCase();
}

/** Detector 的最小输入（x-adapter 的 FeedItem 结构上天然满足）。 */
export interface DetectInput {
  /** 必需：handle 是 MVP 唯一稳定身份字段（冻结决策 #8）。 */
  handle: string;
  displayName?: string;
  text?: string;
  /** 账号简介。XHR 桥可稳定提供（PureTwitter 证明垃圾号常在 bio 埋话术）。 */
  bio?: string;
  /** hostname 由 Reader 预先解析好，Detector 不做 URL 解析。 */
  links?: ReadonlyArray<{ href: string; hostname?: string; display?: string }>;
  /**
   * 官方词库已佐证（调用方显式注入）。历史设计是「keyword:*official* 规则
   * 命中后循环内向前传播」，但因为启发式命中即 return，后续规则永远吃不到
   * 这个 flag，生产管线也会在 keyword 命中时直接返回——它从未真正生效。
   * 现在只作为评测层输入：corpus 用例用手工注入表达「词库先命中」的场景。
   */
  keywordCorroborated?: boolean;
  /**
   * 作者的公开账号数据（XHR 桥从 X 已返回的接口数据里取，缺字段即缺）：
   * 只给 fresh-account-combo（新注册小号 + 内容佐证）用，单独永不成立。
   */
  author?: DetectAuthor;
  /** 观测时刻（毫秒）；缺省取当前时间。算账号注册了几天用。 */
  observedAt?: number;
}

export interface DetectAuthor {
  followers?: number;
  following?: number;
  tweets?: number;
  /** 注册时间（毫秒） */
  createdAt?: number;
  /** 还在用 X 的默认头像 */
  defaultAvatar?: boolean;
}

/** 名单条目的最小形状：协议里只有 handle 是必需的。 */
export type ListEntryLike = string | { handle: string };

/**
 * 把名单条目归一化成查询集合。
 * 接受字符串数组或 community/lists/*.json 的 entries 数组。
 */
export function toHandleSet(entries: Iterable<ListEntryLike>): Set<string> {
  const set = new Set<string>();
  for (const entry of entries) {
    const handle = typeof entry === 'string' ? entry : entry.handle;
    if (typeof handle === 'string') {
      const normalized = normalizeHandle(handle);
      if (normalized) {
        set.add(normalized);
      }
    }
  }
  return set;
}

export interface DetectorOptions {
  /** 名单查询集合（内置快照或社区快照，本地查询，绝不在滚动时请求服务器）。 */
  list?: ReadonlySet<string>;
  /** 名单来源会出现在标注理由里；默认按社区名单处理。 */
  listSource?: Extract<DetectionSource, 'builtin-list' | 'community-list'>;
  /**
   * 社区快照下发的已知垃圾模板指纹集合（v0.4）。
   * 间接证据，默认只在「大扫除」强度档传入（门槛在扩展接线层）。
   */
  fingerprints?: ReadonlySet<string>;
  /**
   * 社区快照下发的已知垃圾模板 SimHash 位向量集合（v0.5 Campaign）。
   * 精确指纹 miss 时，按汉明距离 <= SIMHASH_HAMMING_THRESHOLD 判「话术变体」。
   * 门槛同指纹（只在大扫除档启用，扩展接线层收口）。
   */
  simhashes?: ReadonlySet<string>;
  /** 社区快照下发的垃圾外链域名集合（v0.4，同上按强度档启用）。 */
  domains?: ReadonlySet<string>;
  /** 启发式集合；默认 DEFAULT_HEURISTICS。传 [] 可只跑名单/指纹/域名。 */
  heuristics?: readonly HeuristicRule[];
}

/**
 * 统一检测管线：名单优先 -> 社区指纹(exact) -> 话术变体(simhash) -> 社区域名
 * -> 启发式按序 -> 全部未命中返回 null。
 *
 * 返回的每个 Detection 都带 source / reason / ruleId，满足「标注必须可解释」。
 * 干净账号返回 null（不产出任何 UI）。
 */
export function detect(input: DetectInput, options: DetectorOptions = {}): Detection | null {
  const handle = normalizeHandle(input.handle);
  if (!handle) {
    return null;
  }

  if (options.list?.has(handle)) {
    return {
      handle,
      marked: true,
      source: options.listSource ?? 'community-list',
      reason: '名单命中',
      ruleId: 'list',
    };
  }

  if (options.simhashes?.size || options.fingerprints?.size) {
    const text = input.text?.trim() ? input.text : input.bio;
    if (text) {
      // exact 优先（v0.4 行为）：同一模板精确出现，直接命中。
      // 仅在 fingerprints 集合非空时计算 v0 指纹；v1 指纹在 exact 与 simhash 路径间复用。
      const hasExactSet = Boolean(options.fingerprints?.size);
      const hasSimhashSet = Boolean(options.simhashes?.size);
      const fpV0 = hasExactSet ? contentFingerprint({ text }) : null;
      const fpV1 = hasExactSet || hasSimhashSet ? fingerprintTextV1(text) : null;
      const exactHit =
        hasExactSet &&
        ((fpV0 && options.fingerprints?.has(fpV0) && fpV0) ||
          (fpV1 && options.fingerprints?.has(fpV1) && fpV1) ||
          null);
      if (exactHit) {
        return {
          handle,
          marked: true,
          source: 'fingerprint',
          reason: '已知垃圾模板 · 社区指纹命中',
          ruleId: 'community-fingerprint',
          matchedFingerprint: exactHit,
        };
      }
      // 模糊兜底（v0.5）：精确集合 miss 时，按汉明距离找同模板的「换词变体」
      if (hasSimhashSet && fpV1) {
        const hit = findNearSimhash(text, fpV1, options.simhashes!);
        if (hit) {
          return {
            handle,
            marked: true,
            source: 'fingerprint',
            reason: '已知垃圾模板 · 话术变体（SimHash）',
            ruleId: 'community-fingerprint-sim',
            matchedFingerprint: hit,
          };
        }
      }
    }
  }

  if (options.domains?.size) {
    for (const link of input.links ?? []) {
      if (link.hostname && options.domains.has(link.hostname.toLowerCase())) {
        const hostname = link.hostname.toLowerCase();
        return {
          handle,
          marked: true,
          source: 'domain',
          reason: `链接指向社区名单域名（${hostname}）`,
          ruleId: 'community-domain',
        };
      }
    }
  }

  const heuristics = options.heuristics ?? DEFAULT_HEURISTICS;
  // 同一轮的所有启发式共享同一个输入对象。关键词规则组会以对象身份缓存
  // 一次批量匹配的结果，避免为数百条规则重复扫描同一昵称/正文/简介。
  const heuristicInput = { ...input, handle };
  for (const rule of heuristics) {
    let matched: string | null;
    try {
      matched = rule.check(heuristicInput);
    } catch (error) {
      // 单条规则异常不拖垮整个检测，但必须留痕：一条线上必炸的规则静默消失
      // 等于无声漏报。detection-log 不记异常，console 是唯一痕迹。
      console.warn(`[detector] heuristic ${rule.id} threw`, error);
      continue;
    }
    if (matched) {
      return {
        handle,
        marked: true,
        source: 'heuristic',
        reason: `启发式：${matched}`,
        ruleId: rule.id,
      };
    }
  }

  return null;
}

/**
 * 在 simhash 集合里找当前文本的「话术变体」：
 * 当前文本的位向量与某个已知模板的距离 <= 阈值即命中。
 * 集合/文本都不产位向量时返回 null（静默，与 exact 路径同语义）。
 *
 * v0.8 双版本：v1 算法空间与 v0 不同（NFKC + 停用字 + 新哈希 + 版本位），
 * 距离只在同版本模板内计算——本地同时产 v0/v1 指纹，
 * v0 指纹只与非 '3' 开头的模板比，v1 指纹只与 '3' 开头的模板比。
 * 生产 v0 值实测全部 'f' 开头（旧哈希高位坍缩），与 v1 的 '3' 前缀零重叠；
 * 假想的 '3' 开头 v0 旧值与 v1 距离属不同哈希族的伪随机值，阈值 2 必然拒绝。
 */
/**
 * 已知 v1 模板按集合对象缓存：预先解析位向量并按 3 段 × 20 bit 建鸽巢分桶索引。
 * 汉明距离 <= 2 时（v1 低 60 位），至少有 1 个 20 位分段完全相同；
 * 因此候选取并集后仍按 (dist, index) 精确比较，结果与全量暴力扫描 100% 一致。
 * WeakMap 挂在集合对象上——快照更新产生新 Set 时自然失效。
 */
const BAND_MASK_20 = 0xfffffn;

interface SimhashEntry {
  hex: string;
  bits: bigint;
  index: number;
}

interface SimhashIndex {
  size: number;
  entries: SimhashEntry[];
  bands: [Map<number, number[]>, Map<number, number[]>, Map<number, number[]>];
}

const SIMHASH_INDEX_CACHE = new WeakMap<ReadonlySet<string>, SimhashIndex>();

function bandKeysOf(bits: bigint): [number, number, number] {
  return [
    Number(bits & BAND_MASK_20),
    Number((bits >> 20n) & BAND_MASK_20),
    Number((bits >> 40n) & BAND_MASK_20),
  ];
}

function getSimhashIndex(simhashes: ReadonlySet<string>): SimhashIndex {
  const cached = SIMHASH_INDEX_CACHE.get(simhashes);
  if (cached && cached.size === simhashes.size) {
    return cached;
  }
  const entries: SimhashEntry[] = [];
  const bands: [Map<number, number[]>, Map<number, number[]>, Map<number, number[]>] = [
    new Map(),
    new Map(),
    new Map(),
  ];
  for (const known of simhashes) {
    if (!isSimhashV1(known)) continue;
    const bits = simhashFromHex(known);
    if (bits === null) continue;
    const idx = entries.length;
    entries.push({ hex: known, bits, index: idx });
    const keys = bandKeysOf(bits);
    for (let b = 0; b < 3; b++) {
      const bucketMap = bands[b]!;
      const key = keys[b]!;
      const bucket = bucketMap.get(key);
      if (bucket) bucket.push(idx);
      else bucketMap.set(key, [idx]);
    }
  }
  const built: SimhashIndex = { size: simhashes.size, entries, bands };
  SIMHASH_INDEX_CACHE.set(simhashes, built);
  return built;
}

function findNearSimhash(
  text: string,
  localV1Hex: string,
  simhashes: ReadonlySet<string>,
): string | null {
  // 退化的 v0 旧指纹（hashTokenLegacy）存在 21/64 位恒定坍缩，模糊匹配会误伤大量正常推文
  // （如 @cz_binance / @amazon）；只对分布均匀的 v1 指纹（'3' 开头）做汉明距离模糊匹配，
  // 且模糊匹配要求归一化正文 ≥ MIN_FINGERPRINT_LENGTH（12 字符），短隐语只走精确命中。
  if (normalizeForFingerprintV1(text).length < MIN_FINGERPRINT_LENGTH) {
    return null;
  }
  const localBitsV1 = simhashFromHex(localV1Hex);
  if (localBitsV1 === null) {
    return null;
  }
  const index = getSimhashIndex(simhashes);
  if (index.entries.length === 0) {
    return null;
  }

  const keys = bandKeysOf(localBitsV1);
  const visited = new Set<number>();
  let nearest: string | null = null;
  let nearestIndex = Number.POSITIVE_INFINITY;
  let nearestDist = SIMHASH_HAMMING_THRESHOLD + 1;

  for (let b = 0; b < 3; b++) {
    const bucket = index.bands[b]!.get(keys[b]!);
    if (!bucket) continue;
    for (const idx of bucket) {
      if (visited.has(idx)) continue;
      visited.add(idx);
      const entry = index.entries[idx]!;
      const dist = hammingDistance(localBitsV1, entry.bits);
      if (dist < nearestDist || (dist === nearestDist && entry.index < nearestIndex)) {
        nearestDist = dist;
        nearestIndex = entry.index;
        nearest = entry.hex;
      }
    }
  }
  return nearestDist <= SIMHASH_HAMMING_THRESHOLD ? nearest : null;
}
