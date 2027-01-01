/** The files an edit step changed: Codex and `apply_patch` name several in one. */
export function editedFiles(input: unknown, target: string): string[] {
  const out = new Set<string>();
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  if (Array.isArray(i.changes)) for (const c of i.changes as { path?: unknown }[]) if (typeof c?.path === 'string') out.add(c.path);
  const patch = [i.patch, i.patchText, i.input].find((x) => typeof x === 'string' && x.includes('*** ')) as string | undefined;
  if (patch) for (const m of patch.matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) out.add(m[1].trim());
  if (!out.size && target) for (const f of target.split(/,\s+/)) out.add(f);
  return [...out];
}
