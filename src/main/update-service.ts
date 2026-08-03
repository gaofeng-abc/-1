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

  const releaseUrl = typeof payload.html_url === 'string' && payload.html_url.trim()
    ? payload.html_url
    : HK64S8X_GITHUB_RELEASES_URL;
  const assets = Array.isArray(payload.assets) ? payload.assets : [];
  const firstAsset = assets.find(
    (asset): asset is { browser_download_url: string } =>
      isRecord(asset) && typeof asset.browser_download_url === 'string' && asset.browser_download_url.trim() !== ''
  );

  return {
    version,
    releaseUrl,
    publishedAt: typeof payload.published_at === 'string' ? payload.published_at : '',
    releaseNotes: typeof payload.body === 'string' ? payload.body.trim() : '',
    downloadUrl: firstAsset?.browser_download_url ?? releaseUrl
  };
}

export function normalizeReleaseVersion(value: string): string | null {
  const match = /^v?(\d+(?:\.\d+){1,3})$/i.exec(value.trim());
  return match ? match[1] : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
