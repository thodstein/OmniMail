/**
 * Native Android intents -> web app.
 *
 * The Capacitor Android build registers `mailto:` VIEW/SENDTO intent-filters
 * (see scripts/patch-android-manifest.mjs, adapted from M66B/FairEmail) and
 * ships @capacitor/app. When the OS opens OmniMail for a `mailto:` URL, the
 * App plugin emits `appUrlOpen` (or exposes getLaunchUrl on cold start); this
 * module parses the URL and hands a compose prefill to the React app.
 */

export interface MailtoIntent {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
}

export function parseMailtoUrl(raw: string): MailtoIntent | null {
  if (!raw || !/^mailto:/i.test(raw)) return null;
  try {
    const withoutScheme = raw.slice('mailto:'.length);
    const qIndex = withoutScheme.indexOf('?');
    const addressPart = qIndex >= 0 ? withoutScheme.slice(0, qIndex) : withoutScheme;
    const queryPart = qIndex >= 0 ? withoutScheme.slice(qIndex + 1) : '';
    const params = new URLSearchParams(queryPart);
    const decodeList = (value: string | null): string[] => {
      if (!value) return [];
      return value
        .split(',')
        .map((v) => {
          try {
            return decodeURIComponent(v).trim();
          } catch {
            return v.trim();
          }
        })
        .filter(Boolean);
    };
    const decodeSingle = (value: string | null): string => {
      if (!value) return '';
      try {
        return decodeURIComponent(value.replace(/\+/g, ' '));
      } catch {
        return value;
      }
    };
    return {
      to: decodeList(addressPart ? decodeURIComponent(addressPart) : ''),
      cc: decodeList(params.get('cc')),
      bcc: decodeList(params.get('bcc')),
      subject: decodeSingle(params.get('subject')),
      body: decodeSingle(params.get('body')),
    };
  } catch {
    return null;
  }
}

/**
 * Subscribe to native mailto URLs. Safe no-op outside Capacitor (plain web /
 * Electron without the plugin) and returns a cleanup function.
 */
export async function initNativeIntents(
  onMailto: (intent: MailtoIntent) => void
): Promise<() => void> {
  const dispatch = (url?: string | null): void => {
    if (!url) return;
    const intent = parseMailtoUrl(url);
    if (intent) onMailto(intent);
  };
  try {
    const mod = await import('@capacitor/app');
    const App = mod.App;
    if (!App) return () => undefined;
    try {
      const launch = await App.getLaunchUrl();
      if (launch?.url) dispatch(launch.url);
    } catch {
      /* not running as native app */
    }
    const subscription = await App.addListener('appUrlOpen', (event) => {
      dispatch(event.url);
    });
    return () => {
      void subscription.remove();
    };
  } catch {
    return () => undefined;
  }
}
