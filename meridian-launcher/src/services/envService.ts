// src/services/envService.ts

/**
 * Returns true when `url` looks like a hosted Meridian Store API base URL
 * rather than an empty string or a plain GitHub repository page (which has no
 * `/api/extensions/*` endpoints and responds with HTTP 422 to POSTs).
 */
export function isStoreApiUrl(url: string | undefined): boolean {
  const trimmed = url?.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'github.com' || host === 'www.github.com') {
      return false;
    }
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

class EnvService {
  /**
   * Returns the current application mode (development or production).
   */
  get mode(): string {
    return import.meta.env.MODE;
  }

  /**
   * Detects if the application is running in development mode.
   */
  get isDev(): boolean {
    return import.meta.env.MODE === 'development';
  }

  get storeApiBaseUrl(): string {
    return (
      (import.meta.env.VITE_MERIDIAN_STORE_URL as string | undefined) ??
      'https://github.com/anuragdeshpande/meridian'
    );
  }

  get hasStoreApi(): boolean {
    return isStoreApiUrl(this.storeApiBaseUrl);
  }

  /**
   * The semver version of the Meridian SDK bundled and supported by this host.
   */
  get supportedSdkVersion(): string {
    return SUPPORTED_SDK_VERSION;
  }
}

export const SUPPORTED_SDK_VERSION = '4.24.0';
export const envService = new EnvService();
