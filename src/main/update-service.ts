export const HK64S8X_GITHUB_RELEASES_URL = 'https://github.com/gaofeng-abc/-1/releases';

const HK64S8X_GITHUB_LATEST_RELEASE_API =
  'https://api.github.com/repos/gaofeng-abc/-1/releases/latest';

interface GitHubReleasePayload {
  tag_name?: unknown;
  html_url?: unknown;
  published_at?: unknown;
  body?: unknown;
  assets?: unknown;
}

interface GitHubReleaseAsset {
  name: string;
  browserDownloadUrl: string;
}

export interface GitHubReleaseInfo {
  version: string;
  releaseUrl: string;
  publishedAt: string;
  releaseNotes: string;
  downloadUrl: string;
}

/** Read the latest public GitHub release without coupling the renderer to GitHub's API. */
export async function getLatestGitHubRelease(
  fetchImpl: typeof fetch = fetch
): Promise<GitHubReleaseInfo> {
  const response = await fetchImpl(HK64S8X_GITHUB_LATEST_RELEASE_API, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'HK64S8x-C-IDE'
    }
  });
  if (!response.ok) {
    throw new Error(`GitHub release check failed with HTTP ${response.status}.`);
  }

  const payload = await response.json() as GitHubReleasePayload;
  const tagName = typeof payload.tag_name === 'string' ? payload.tag_name.trim() : '';
  const version = normalizeReleaseVersion(tagName);
  if (!version) {
    throw new Error('GitHub latest release does not contain a valid version tag.');
  }

  const releaseUrl = typeof payload.html_url === 'string' && isAllowedGitHubReleaseUrl(payload.html_url.trim())
    ? payload.html_url.trim()
    : HK64S8X_GITHUB_RELEASES_URL;
  const assets = Array.isArray(payload.assets) ? payload.assets : [];
  const releaseAssets = assets.flatMap(toReleaseAsset);
  const selectedAsset = selectWindowsReleaseAsset(releaseAssets);

  return {
    version,
    releaseUrl,
    publishedAt: typeof payload.published_at === 'string' ? payload.published_at : '',
    releaseNotes: typeof payload.body === 'string' ? payload.body.trim() : '',
    downloadUrl: selectedAsset && isAllowedGitHubReleaseUrl(selectedAsset.browserDownloadUrl)
      ? selectedAsset.browserDownloadUrl
      : releaseUrl
  };
}

/** Prefer a usable Windows installer over blockmaps, metadata, or a portable fallback. */
export function selectWindowsReleaseAsset(assets: readonly GitHubReleaseAsset[]): GitHubReleaseAsset | null {
  const usable = assets.filter((asset) => /^https:\/\//i.test(asset.browserDownloadUrl));
  const installer = usable.find((asset) =>
    /(?:setup|installer|install)/i.test(asset.name) && /\.exe$/i.test(asset.name)
  );
  if (installer) return installer;

  const executable = usable.find((asset) => /\.exe$/i.test(asset.name));
  if (executable) return executable;

  const archive = usable.find((asset) => /\.(?:zip|7z)$/i.test(asset.name));
  if (archive) return archive;

  return usable[0] ?? null;
}

export function normalizeReleaseVersion(value: string): string | null {
  const match = /^v?(\d+(?:\.\d+){1,3})$/i.exec(value.trim());
  return match ? match[1] : null;
}

export function isAllowedGitHubReleaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    const hostname = url.hostname.toLowerCase();
    if (hostname === 'github.com') {
      return /^\/gaofeng-abc\/\-1\/releases(?:\/|$)/i.test(url.pathname);
    }
    return hostname === 'objects.githubusercontent.com' || hostname === 'release-assets.githubusercontent.com';
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toReleaseAsset(value: unknown): GitHubReleaseAsset[] {
  if (!isRecord(value)) return [];
  const browserDownloadUrl =
    typeof value.browser_download_url === 'string' ? value.browser_download_url.trim() : '';
  if (!browserDownloadUrl) return [];
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  return [{ name, browserDownloadUrl }];
}
