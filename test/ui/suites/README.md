# UI test suites

`test/ui/run.mjs` imports every `*.mjs` file here, in name order, after its own tests. Each file exports a default async function that receives the runner's helpers:

```js
export default async function ({ test, open, sleep, slashMenu, menuRow, modelPopup, assert, fixtures }) {
  await test('my feature does the thing', async () => {
    const t = await open();
    await t.host({ type: 'state', state: { ...fixtures.base } });
    // …
    await t.shot('90-my-feature');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
```

The helpers are `test`, `open`, `sleep`, `slashMenu`, `menuRow`, `nextMessage` (the list behind the message box's options button), `nextMessageValue`, `modelPopup`, `assert`, `fixtures`, `outDir`, `origin` and `browser` (for a page of its own, such as `test/ui/gallery.html` or `test/ui/moves.html`).

`nameless(page)` from `../a11y.mjs` lists what can be focused and has no name for a screen reader. Add a new sheet, menu or popup to the walk in `screenReader.mjs`; `UI_A11Y=1` prints the list for every screenshot.

Put a new feature's tests in a file of its own (`secrets.mjs`, `goal.mjs`…) rather than adding to `run.mjs`, so branches don't edit the same lines.
