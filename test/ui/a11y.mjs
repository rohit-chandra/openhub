// What a screen reader gets from a page: Chrome's own accessibility tree, and what the live regions said.

/** Roles that hold others or are only focused from code: a name helps, but nobody lands on them with Tab. */
const CONTAINERS = new Set(['RootWebArea', 'generic', 'none', 'dialog', 'alertdialog', 'group', 'region', 'Section', 'menu', 'listbox']);

/**
 * Everything on the page that can be focused or stands for a picture and has no name with a letter
 * or a digit in it, as "role <start of its HTML>"; and what can be focused although it is hidden
 * from screen readers. Empty when all is well.
 */
export async function nameless(page) {
  const cdp = await page.createCDPSession();
  try {
    await cdp.send('Accessibility.enable');
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const bad = [];
    for (const n of nodes) {
      if (n.ignored) continue;
      const role = n.role?.value;
      const focusable = n.properties?.some((p) => p.name === 'focusable' && p.value.value);
      const name = String(n.name?.value ?? '');
      if (/[\p{L}\p{N}]/u.test(name) || CONTAINERS.has(role) || !(focusable || role === 'image' || role === 'heading')) continue;
      const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: n.backendDOMNodeId }).catch(() => ({}));
      if (!object) continue;
      const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function () { return (this.outerHTML ?? String(this.nodeName)).slice(0, 160); }', returnByValue: true });
      bad.push(`${role} "${name}" ${result.value}`);
    }
    const hidden = await page.evaluate(() =>
      [...document.querySelectorAll('[aria-hidden="true"]')].flatMap((h) =>
        [h, ...h.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')]
          .filter((e) => e.tabIndex >= 0 && !e.disabled && e.matches('a[href], button, input, select, textarea, [tabindex]') && e.checkVisibility({ visibilityProperty: true }))
          .map((e) => `hidden but focusable: ${e.outerHTML.slice(0, 160)}`),
      ),
    );
    return [...new Set([...bad, ...hidden])];
  } finally {
    await cdp.detach();
  }
}
