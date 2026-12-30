// Gets the VS Code the integration tests run in. @vscode/test-electron tries the download itself
// again, but not the question before it, which versions there are: one moment without an answer from
// Microsoft's server failed the whole job, and with an empty message.
import { downloadAndUnzipVSCode } from '@vscode/test-electron';

/** An error in words. Node's own for "no address answered" has no message, only a list of errors. */
export function reason(err) {
  const said = [];
  const add = (e, depth) => {
    if (!e || depth > 4) return;
    // A list says it all itself; its own code only repeats that of the first in it.
    const text = e.message || (typeof e === 'string' ? e : e.errors?.length ? '' : e.code) || '';
    const one = text && e.code && !text.includes(e.code) ? `${text} (${e.code})` : text;
    if (one && !said.includes(one)) said.push(one);
    for (const inner of e.errors ?? []) add(inner, depth + 1);
    add(e.cause, depth + 1);
  };
  add(err, 0);
  return said.join('; ') || err?.name || 'no reason given';
}

/** The path of the VS Code executable. `waits`: seconds before each further try. */
export async function getVscode(version, { waits = [5, 15, 30], get = downloadAndUnzipVSCode, log = console.log } = {}) {
  for (let i = 0; ; i++) {
    try {
      return await get(version);
    } catch (err) {
      const why = reason(err);
      // The server did answer: there is no such version, and there will be none in a minute.
      if (/^Invalid version/.test(why)) throw new Error(`There is no VS Code ${version} to download.`, { cause: err });
      if (i >= waits.length) throw new Error(`Could not get VS Code ${version} in ${i + 1} tries: ${why}. No test has run. This is Microsoft's server or the network, not OpenHub: run the job again.`, { cause: err });
      log(`Could not get VS Code ${version}: ${why}. Trying again in ${waits[i]} s (${i + 1} of ${waits.length}).`);
      await new Promise((r) => setTimeout(r, waits[i] * 1000));
    }
  }
}
