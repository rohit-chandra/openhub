/** A picture of what is on screen as a 440 px side bar shows it; the window is put back after it. */
export async function narrow(t, height, name) {
  const before = t.page.viewport();
  await t.page.setViewport({ ...before, width: 440, height });
  await new Promise((r) => setTimeout(r, 500));
  await t.shot(name);
  await t.page.setViewport(before);
  await new Promise((r) => setTimeout(r, 200));
}
