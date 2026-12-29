// Browsers keep old copies of a site for a while after it changes. This compares the running copy with
// version.json, and fetches everything again if they differ. When you change any file, change both versions.
export const VERSION = '2026-12-29c';

const FILES = ['config.js', 'css/style.css', 'lib/qrcode.js', 'packs/index.json', ...['fresh', 'dom', 'engine', 'store', 'charts', 'check', 'student', 'host'].map(f => `js/${f}.js`)];

export async function refresh(target) {
  try {
    if (sessionStorage.getItem('live:refreshed') === target) return false; // once per version, so it can never loop
    sessionStorage.setItem('live:refreshed', target);
  } catch { return false; }
  await Promise.all(FILES.map(f => fetch(f, { cache: 'reload' })));
  location.reload();
  return true;
}

// Resolves to true when the page is about to reload. Gives up quietly on a slow or missing connection.
export async function updating() {
  try {
    const { version } = await fetch('version.json', { cache: 'no-store', signal: AbortSignal.timeout(4000) }).then(r => r.json());
    return version !== VERSION && await refresh(version);
  } catch { return false; }
}
