import { describe, expect, it } from 'vitest';
import {
  HK64S8X_GITHUB_RELEASES_URL,
  getLatestGitHubRelease,
  isAllowedGitHubReleaseUrl,
  normalizeReleaseVersion,
  selectWindowsReleaseAsset
} from './update-service';

describe('update service', () => {
  it('normalizes GitHub v-prefixed release tags', () => {
    expect(normalizeReleaseVersion('v0.0.44')).toBe('0.0.44');
    expect(normalizeReleaseVersion('0.0.44')).toBe('0.0.44');
    expect(normalizeReleaseVersion('preview')).toBeNull();
  });

  it('reads the current GitHub release and installer asset', async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          tag_name: 'v0.0.44',
          html_url: 'https://github.com/gaofeng-abc/-1/releases/tag/v0.0.44',
          published_at: '2026-08-03T03:00:00Z',
          body: 'Fix source-level debug stepping.',
          assets: [{ browser_download_url: 'https://objects.githubusercontent.com/assets/HK64S8x_C_IDE-0.0.44.exe' }]
        }),
        { status: 200 }
      )) as typeof fetch;

    await expect(getLatestGitHubRelease(fetchImpl)).resolves.toEqual({
      version: '0.0.44',
      releaseUrl: 'https://github.com/gaofeng-abc/-1/releases/tag/v0.0.44',
      publishedAt: '2026-08-03T03:00:00Z',
      releaseNotes: 'Fix source-level debug stepping.',
      downloadUrl: 'https://objects.githubusercontent.com/assets/HK64S8x_C_IDE-0.0.44.exe'
    });
  });

  it('prefers the Windows installer over portable and updater metadata assets', async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          tag_name: 'v0.0.45',
          html_url: 'https://github.com/gaofeng-abc/-1/releases/tag/v0.0.45',
          assets: [
            { name: 'latest.yml', browser_download_url: 'https://objects.githubusercontent.com/assets/latest.yml' },
            { name: 'HK64S8x_C_IDE.0.0.45.exe', browser_download_url: 'https://objects.githubusercontent.com/assets/portable.exe' },
            { name: 'HK64S8x_C_IDE.Setup.0.0.45.exe', browser_download_url: 'https://objects.githubusercontent.com/assets/setup.exe' },
            { name: 'HK64S8x_C_IDE.Setup.0.0.45.exe.blockmap', browser_download_url: 'https://objects.githubusercontent.com/assets/setup.blockmap' }
          ]
        }),
        { status: 200 }
      )) as typeof fetch;

    await expect(getLatestGitHubRelease(fetchImpl)).resolves.toMatchObject({
      version: '0.0.45',
      downloadUrl: 'https://objects.githubusercontent.com/assets/setup.exe'
    });
    expect(selectWindowsReleaseAsset([
      { name: 'latest.yml', browserDownloadUrl: 'https://example.test/latest.yml' },
      { name: 'portable.zip', browserDownloadUrl: 'https://example.test/portable.zip' }
    ])?.name).toBe('portable.zip');
  });

  it('rejects invalid GitHub release tags', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ tag_name: 'latest' }), { status: 200 })) as typeof fetch;

    await expect(getLatestGitHubRelease(fetchImpl)).rejects.toThrow('valid version tag');
    expect(HK64S8X_GITHUB_RELEASES_URL).toContain('github.com/gaofeng-abc/-1/releases');
  });

  it('allows only HTTPS GitHub release hosts for external update links', () => {
    expect(isAllowedGitHubReleaseUrl('https://github.com/gaofeng-abc/-1/releases/tag/v0.0.49')).toBe(true);
    expect(isAllowedGitHubReleaseUrl('https://objects.githubusercontent.com/assets/app.exe')).toBe(true);
    expect(isAllowedGitHubReleaseUrl('https://github.com/other-owner/other-repo/releases/tag/v0.0.49')).toBe(false);
    expect(isAllowedGitHubReleaseUrl('https://evil.github.com/gaofeng-abc/-1/releases/tag/v0.0.49')).toBe(false);
    expect(isAllowedGitHubReleaseUrl('https://raw.githubusercontent.com/gaofeng-abc/-1/main/app.exe')).toBe(false);
    expect(isAllowedGitHubReleaseUrl('http://github.com/gaofeng-abc/-1/releases')).toBe(false);
    expect(isAllowedGitHubReleaseUrl('https://example.com/download.exe')).toBe(false);
  });
});
