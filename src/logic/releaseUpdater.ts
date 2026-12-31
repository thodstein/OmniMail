export const CURRENT_APP_VERSION = '2.5.0';

export type UpdateChannel = 'stable' | 'beta';

export interface ReleaseAsset {
  name: string;
  sizeBytes: number;
  downloadUrl: string;
  contentType?: string;
}

export interface GithubReleaseInfo {
  tag: string;
  version: string;
  name: string;
  body: string;
  prerelease: boolean;
  publishedAt: string;
  htmlUrl: string;
  assets: ReleaseAsset[];
}

export interface UpdaterConfig {
  repo: string; // "owner/repo"
  channel: UpdateChannel;
  autoCheck: boolean;
  intervalMinutes: number;
  lastCheckedAt: string | null;
}

export const DEFAULT_UPDATER_CONFIG: UpdaterConfig = {
  repo: 'thodstein/OmniMail',
  channel: 'stable',
  autoCheck: true,
  intervalMinutes: 360,
  lastCheckedAt: null,
};

const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

export function isValidGithubRepo(slug: string): boolean {
  const trimmed = slug.trim();
  if (!GITHUB_REPO_RE.test(trimmed)) return false;
  const [owner, repo] = trimmed.split('/');
  if (!owner || !repo || owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    return false;
  }
  return true;
}

export function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

/**
 * Returns > 0 if `a > b`, < 0 if `a < b`, and 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;

  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;

  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i++) {
    const ida = pa.prerelease[i];
    const idb = pb.prerelease[i];
    if (ida === undefined) return -1;
    if (idb === undefined) return 1;
    const numa = /^\d+$/.test(ida) ? Number(ida) : NaN;
    const numb = /^\d+$/.test(idb) ? Number(idb) : NaN;
    if (!Number.isNaN(numa) && !Number.isNaN(numb)) {
      if (numa !== numb) return numa - numb;
    } else if (ida !== idb) {
      return ida.localeCompare(idb);
    }
  }
  return 0;
}

export interface ClassifiedAssets {
  androidApk: ReleaseAsset | null;
  windowsInstaller: ReleaseAsset | null;
  windowsPortable: ReleaseAsset | null;
  checksums: ReleaseAsset | null;
  other: ReleaseAsset[];
}

export function classifyReleaseAssets(assets: ReleaseAsset[]): ClassifiedAssets {
  const result: ClassifiedAssets = {
    androidApk: null,
    windowsInstaller: null,
    windowsPortable: null,
    checksums: null,
    other: [],
  };

  for (const asset of assets) {
    const lower = asset.name.toLowerCase();
    if (lower.endsWith('.apk')) {
      if (!result.androidApk || (!lower.includes('debug') && result.androidApk.name.toLowerCase().includes('debug'))) {
        result.androidApk = asset;
      }
    } else if (lower.endsWith('.exe') || lower.endsWith('.msi')) {
      if (lower.includes('portable')) {
        result.windowsPortable = asset;
      } else {
        result.windowsInstaller = asset;
      }
    } else if (lower.includes('sha256') || lower.endsWith('.sha256')) {
      result.checksums = asset;
    } else {
      result.other.push(asset);
    }
  }

  return result;
}

export function parseSha256Checksums(rawText: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of rawText.split(/\r?\n/)) {
    const match = /^([a-fA-F0-9]{64})\s+\*?(.+)$/.exec(line.trim());
    if (match) {
      map[match[2].trim()] = match[1].toLowerCase();
    }
  }
  return map;
}

export function shouldAutoCheck(lastCheckedAt: string | null, intervalMinutes: number, nowMs = Date.now()): boolean {
  if (intervalMinutes <= 0) return false;
  if (!lastCheckedAt) return true;
  const lastMs = Date.parse(lastCheckedAt);
  if (Number.isNaN(lastMs)) return true;
  return nowMs - lastMs >= intervalMinutes * 60 * 1000;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
