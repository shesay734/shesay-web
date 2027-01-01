import { useEffect, useRef } from 'preact/hooks';
import { t } from './i18n.js';
import { toast } from './ui.js';

// editor_autosave.dart: what is written is saved when typing pauses, at least
// every 15 seconds, and when the page is hidden or left. `signature`: the
// content as text, null while it is loading; `save(leaving)` throws when it
// fails.
export function useAutosave(signature, save) {
  const s = useRef({ saved: null, seen: null, since: 0, running: null, failed: null }).current;
  s.now = signature;
  s.save = save;
  if (s.saved === null && signature !== null) s.saved = signature;
  s.run ||= leaving => {
    if (s.running) return s.running;
    if (s.off || s.now === null || s.now === s.saved) return Promise.resolve();
    const signature = s.now;
    s.since = 0;
    return (s.running = Promise.resolve(s.save(leaving)).then(() => { s.saved = signature; s.failed = null; }, () => { s.failed = signature; }).finally(() => { s.running = null; }));
  };
  s.api ||= {
    markSaved: signature => { s.saved = signature; s.failed = null; },
    // The editor is done with it (published): nothing more is saved.
    stop: () => { s.off = true; },
    idle: () => s.running || Promise.resolve(),
  };
  useEffect(() => {
    const timer = setInterval(() => {
      if (s.now === null || s.now === s.saved) { s.since = 0; return; }
      s.since ||= Date.now();
      const still = s.now === s.seen;
      s.seen = s.now;
      if ((still && s.failed !== s.now) || Date.now() - s.since >= 15000) s.run();
    }, 2000);
    const hidden = () => { if (document.visibilityState === 'hidden') s.run(); };
    const leaving = e => { if (!s.off && s.now !== null && s.now !== s.saved) { s.run(); e.preventDefault(); } };
    document.addEventListener('visibilitychange', hidden);
    addEventListener('beforeunload', leaving);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', hidden);
      removeEventListener('beforeunload', leaving);
      s.api.idle().then(() => s.run(true)).then(() => { if (s.failed !== null) toast(t('saveRetry')); });
    };
  }, []);
  return s.api;
}
