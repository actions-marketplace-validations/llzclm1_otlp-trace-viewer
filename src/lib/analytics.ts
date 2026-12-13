const ENDPOINT = 'https://tool-analytics.llzclm.workers.dev/collect';

export function trackEvent(event = 'pageview'): void {
  if (typeof window === 'undefined') return;
  try {
    const payload = JSON.stringify({
      site: window.location.hostname,
      path: window.location.pathname,
      event,
      ref: document.referrer || '',
      viaExt: window.location.hash.startsWith('#json='),
    });
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // never disrupt tool UX
  }
}
