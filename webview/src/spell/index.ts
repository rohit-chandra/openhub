/** The spelling worker as text: the page starts it from a blob, because a webview cannot start one from a file. Loaded with the first word typed. */
import source from 'bundled-text:./worker';

declare global {
  interface Window {
    OhSpell?: { source: string };
  }
}
window.OhSpell = { source };
