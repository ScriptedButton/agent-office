/** On the live development office, reload this page when a new client bundle is served. */

const EVERY_MS = 1000;
const LIVE_PATH = '/api/live';

/** Polls `/api/live`. A production office answers `{ live: false }` and this stops. */
export function watchLive() {
  let seen = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async () => {
    try {
      const res = await fetch(LIVE_PATH, { cache: 'no-store' });
      if (res.ok) {
        const body = (await res.json()) as { live?: boolean; client?: string };
        if (!body.live) {
          clearTimeout(timer);
          return;
        }
        if (!body.client) {
          // The bundle is being rewritten; keep the stamp we already have.
        } else if (!seen) seen = body.client;
        else if (body.client !== seen) {
          location.reload();
          return;
        }
      }
    } catch {
      // The server is restarting; keep the stamp and try again.
    }
    timer = setTimeout(() => void tick(), EVERY_MS);
  };
  void tick();
}
