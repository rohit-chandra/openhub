import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { folderChecksum, readTarGz, skillFiles } from '../../src/core/skillArchive';
import { UsageLedger } from '../../src/core/usageLedger';
import type { CatalogEntry } from '../../src/shared/agentSetup';
import type { RepeatOffer } from '../../src/shared/skillOffers';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { MemoryStore, sleep } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
import { makeTarGz } from '../helpers/tarball';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Skill suggestions in whole chats with each engine's real CLI. What counts is what the model's
 * server received and which files are on disk. The catalog is one skill in a local archive.
 */
type SkillMock = Mock & { skills: { fits?: string; draft?: string; requests: { kind: string; text: string; model: string }[] } };
const SHA = 'd'.repeat(40);
const archive = makeTarGz([
  { name: `fx-${SHA}/LICENSE`, data: 'MIT License\n' },
  { name: `fx-${SHA}/skills/code-review/SKILL.md`, data: '---\nname: code-review\ndescription: REVIEW-LISTING reviews the changes\n---\n\nREVIEW-BODY read the diff first.\n' },
  { name: `fx-${SHA}/skills/fx-helper/SKILL.md`, data: '---\nname: fx-helper\ndescription: Helps\n---\n\nHelp.\n' },
]);
const checksum = folderChecksum(skillFiles(readTarGz(archive), { path: 'skills/code-review', licenceFiles: ['LICENSE'] }));
const helperSum = folderChecksum(skillFiles(readTarGz(archive), { path: 'skills/fx-helper', licenceFiles: ['LICENSE'] }));
const CATALOG: CatalogEntry[] = [{ id: 'mp-code-review', kind: 'skill', name: 'code-review', publisher: 'Test', publisherType: 'community', category: 'code-review', similar: 'code-review', description: 'Reviews changes against the standards', licence: 'MIT', source: { repo: 'openhub/fx', path: 'skills/code-review', commit: SHA, date: '2026-12-24', checksum, licenceFiles: ['LICENSE'] }, requires: ['fx-helper'], tokens: 20 }, { id: 'fx-helper', kind: 'skill', name: 'fx-helper', publisher: 'Test', publisherType: 'community', category: 'planning', description: 'Comes with it', licence: 'MIT', source: { repo: 'openhub/fx', path: 'skills/fx-helper', commit: SHA, date: '2026-12-24', checksum: helperSum, licenceFiles: ['LICENSE'] }, tokens: 20 }];
const ASK = 'review my changes before I push';
const RELEASE = ['bump the version, update the changelog and push', 'update the changelog, bump the version and push it', 'please bump version and changelog, then push'];

for (const e of EVERY_ENGINE) {
  describe.skipIf(!e.bin)(`skill suggestions: ${e.name}`, () => {
    let mock: SkillMock;
    let r: Awaited<ReturnType<(typeof e)['make']>> & Partial<Pick<Rig, 'shell'>>;
    let host: FakeHost;
    let chat: ChatController;
    const skills = () => host.view!.aids.skills;
    const replies = () => host.view!.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_')).length;
    const since = (from: number, text: string) => mock.log.slice(from).filter((l) => JSON.stringify(l.body).includes(text)).length;
    const act = (action: object) => chat.handleMessage({ type: 'aids', action } as never);
    const answered = async (go: () => Promise<unknown>) => {
      const before = replies();
      const from = mock.log.length;
      await go();
      await host.until((v) => v.activity === 'idle' && replies() > before, 90_000, 'the reply');
      return from;
    };
    const say = (text: string) => answered(() => chat.handleMessage({ type: 'send', text }));
    const fresh = () => chat.handleMessage({ type: 'newSession' });
    const file = (...p: string[]) => path.join(host.cwd()!, ...p);
    /** Nothing more is asked or offered once a reply is dealt with. */
    const settled = () => sleep(1500);

    /** Whether the engine's own list of skills, in a new chat, comes to have this. */
    const listedAs = async (text: string) => {
      for (let i = 0; i < 4; i++) {
        await sleep(i ? 4000 : 1000);
        await host.until((v) => !v.loading && r.engine.status().state === 'ready', 60_000, 'the engine');
        await fresh();
        const from = await say(`Which files are here, ${i}`);
        if (since(from, text)) return true;
      }
      return false;
    };

    beforeAll(async () => {
      mock = createMockLlm() as SkillMock;
      r = await e.make(mock, await mock.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id, 'sessions.autoName': false, suggestNext: false });
      host = new FakeHost(r.ctx);
      host.archives.set(`openhub/fx@${SHA}`, archive);
      host.agentSystem = { ...host.agentSystem, catalog: CATALOG };
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await chat.handleMessage({ type: 'setModel', model: r.model });
      await host.until((v) => !v.loading && !!v.model, 60_000, 'a model');
    }, 120_000);
    afterAll(async () => {
      chat?.dispose();
      await r?.close();
      await mock?.close();
    }, 60_000);

    it('asks a model only when a request sounds like a skill, and offers it only on a yes', async () => {
      await say('Rename getUser to fetchUser everywhere');
      await settled();
      expect(mock.skills.requests, 'an ordinary message costs nothing').toHaveLength(0);
      mock.skills.fits = '{"fits": false}';
      await say(ASK);
      await host.until(() => mock.skills.requests.length === 1, 30_000, 'the question');
      await settled();
      expect(mock.skills.requests[0].text).toContain('code-review: Reviews changes against the standards');
      expect(mock.skills.requests[0].text).toContain(ASK);
      expect(skills().offer).toBeUndefined();
      mock.skills.fits = '{"fits": true}';
      await say(`${ASK} please`);
      await host.until((v) => !!v.aids.skills.offer, 30_000, 'the offer');
      expect(skills().offer).toMatchObject({ kind: 'fits', id: 'mp-code-review', name: 'code-review', publisher: 'Test' });
      expect(existsSync(file('.agents', 'skills', 'code-review')), 'nothing is installed without a click').toBe(false);
    }, 240_000);

    it('installs on the click, and the chat that is already running gets the skill with "Use it now"', async () => {
      await act({ kind: 'skillInstall', id: 'mp-code-review', all: false });
      expect(readFileSync(file('.agents', 'skills', 'code-review', 'SKILL.md'), 'utf8')).toContain('REVIEW-BODY');
      expect(skills()).toMatchObject({ offer: undefined, done: { id: 'mp-code-review', name: 'code-review', all: false, own: false } });
      // Undo takes both away again; then installed for good.
      expect(existsSync(file('.agents', 'skills', 'fx-helper'))).toBe(true);
      await act({ kind: 'skillUndo' });
      for (const n of ['code-review', 'fx-helper']) expect(existsSync(file('.agents', 'skills', n)), n).toBe(false);
      await say(`${ASK} please`);
      await host.until((v) => !!v.aids.skills.offer, 30_000, 'the offer again');
      await act({ kind: 'skillInstall', id: 'mp-code-review', all: false });
      const session = host.view!.sessionId;
      const from = await answered(() => act({ kind: 'skillUse' }));
      expect(host.view!.sessionId, 'the same chat').toBe(session);
      expect(since(from, 'REVIEW-BODY read the diff first')).toBeGreaterThan(0);
      expect(since(from, `Use the code-review skill for this: ${ASK} please`)).toBeGreaterThan(0);
      // Installed: not offered again, and no model is asked about it.
      const asked = mock.skills.requests.length;
      await fresh();
      await say(ASK);
      await settled();
      expect(mock.skills.requests).toHaveLength(asked);
      expect(skills().offer).toBeUndefined();
    }, 240_000);

    // Direct BYOK gets its list from OpenHub itself (test/e2e/agentSetup.test.ts).
    it.skipIf(e.id === 'direct')('the engine lists the new skill itself, without a restart of VS Code', async () => {
      expect(await listedAs(e.id === 'codex' ? 'code-review/SKILL.md' : 'REVIEW-LISTING')).toBe(true);
    }, 300_000);

    it('offers a task as a skill the third time, from three chats, and writes a draft', async () => {
      for (const [i, t] of RELEASE.entries()) {
        await fresh();
        // The same words twice in one chat count once.
        if (i === 0) await say(t);
        await say(t);
        await settled();
        if (i < 2) expect(skills().offer, `after ${i + 1}`).toBeUndefined();
      }
      await host.until((v) => v.aids.skills.offer?.kind === 'repeat', 30_000, 'the offer');
      const offer = skills().offer as RepeatOffer;
      expect(offer.asks.map((a) => a.text), 'in the user’s own words, read from the chats').toEqual(RELEASE);
      expect(mock.skills.requests.filter((q) => q.kind === 'draft'), 'no model before the click').toHaveLength(0);
      await act({ kind: 'skillDraft', key: offer.key });
      const d = skills().draft!;
      expect(host.view!.panel.name).toBe('skillDraft');
      expect(d).toMatchObject({ name: 'release-version', from: 3, auto: false, all: false, steps: '1. Raise the version.\n2. Add a section to the changelog.\n3. Push the branch. Ask the user first.' });
      const q = mock.skills.requests.filter((x) => x.kind === 'draft');
      expect(q).toHaveLength(1);
      for (const t of RELEASE) expect(q[0].text).toContain(t);
      expect(existsSync(file('.agents', 'skills', 'release-version')), 'nothing is saved before Save').toBe(false);
    }, 300_000);

    it('saves it, and /name brings it into a chat on this engine', async () => {
      await act({ kind: 'skillSave', name: 'help', when: 'x', steps: 'y', auto: false, all: false });
      expect(skills().draft?.error).toMatch(/\/help is a command of OpenHub/);
      const d = skills().draft!;
      await act({ kind: 'skillSave', name: 'Release version', when: d.when || 'x', steps: 'OWN-BODY raise the version.\n2. Ask before you push.', auto: false, all: false });
      expect(skills()).toMatchObject({ draft: undefined, done: { name: 'release-version', own: true }, own: [{ name: 'release-version', all: false, used: 0 }] });
      expect(host.view!.panel.name).toBe('none');
      const md = readFileSync(file('.agents', 'skills', 'release-version', 'SKILL.md'), 'utf8');
      expect(md).toContain('disable-model-invocation: true');
      expect(readFileSync(file('.agents', 'skills', 'release-version', 'agents', 'openai.yaml'), 'utf8')).toContain('allow_implicit_invocation: false');
      expect(host.view!.commands.find((c) => c.name === 'release-version')).toMatchObject({ source: 'skill' });

      // In a chat that began before, and in a new one.
      for (const again of [false, true]) {
        if (again) await fresh();
        const from = await say('/release-version 1.8, a minor one');
        expect(since(from, 'OWN-BODY raise the version')).toBeGreaterThan(0);
        expect(since(from, 'Use the release-version skill: 1.8, a minor one')).toBeGreaterThan(0);
      }
      await act({ kind: 'cardOpen' });
      await host.until((v) => v.aids.skills.own[0]?.used === 2, 10_000, 'the count');
      // The task has its skill: asked for a fourth time, nothing is offered.
      await fresh();
      await say(RELEASE[1]);
      await settled();
      expect(skills().offer).toBeUndefined();
    }, 300_000);

    it.runIf(e.id === 'opencode')('loses no message that is sent while the server starts again for a skill', async () => {
      const started = () => (r.engine as unknown as { server?: { connection: { baseUrl: string } } }).server;
      let restarts = 0;
      // At once, while OpenHub asks whether something runs, while the old server goes, while the new one comes.
      for (const [i, wait] of [0, 2, 5, 10, 20, 40, 80, 200, 600, 1200].entries()) {
        await sleep(3200);
        await host.until((v) => !v.loading && r.engine.status().state === 'ready', 60_000, 'the engine');
        const was = started();
        const going = r.engine.skillsChanged!();
        await sleep(wait);
        const from = await say(i % 2 ? `Which files are here, number ${i}` : '/release-version now');
        expect(since(from, i % 2 ? `number ${i}` : 'OWN-BODY'), `sent ${wait} ms after`).toBeGreaterThan(0);
        await going;
        if (started() !== was) restarts++;
      }
      if (e.name === 'OpenCode 1') expect(restarts, 'it did start again each time').toBe(10);
    }, 300_000);

    it('changes its name and removes it, on disk too', async () => {
      const id = skills().own[0].id;
      writeFileSync(file('.agents', 'skills', 'release-version', 'check.sh'), 'npm test\n');
      await act({ kind: 'skillEdit', id });
      expect(skills().draft).toMatchObject({ name: 'release-version', was: id, auto: false, steps: expect.stringContaining('OWN-BODY') });
      await act({ kind: 'skillSave', name: 'ship it', when: 'When shipping', steps: 'SHIP-BODY', auto: true, all: false });
      expect(existsSync(file('.agents', 'skills', 'release-version'))).toBe(false);
      expect(readFileSync(file('.agents', 'skills', 'ship-it', 'SKILL.md'), 'utf8')).toBe('---\nname: ship-it\ndescription: "When shipping"\n---\n\nSHIP-BODY\n');
      expect(existsSync(file('.agents', 'skills', 'ship-it', 'agents'))).toBe(false);
      expect(readFileSync(file('.agents', 'skills', 'ship-it', 'check.sh'), 'utf8'), 'a file the user put there').toBe('npm test\n');
      expect(host.view!.commands.some((c) => c.name === 'ship-it')).toBe(true);
      expect(host.view!.commands.some((c) => c.name === 'release-version' && c.source === 'skill')).toBe(false);
      // "When it fits": the engine's own list has it, though the folder and another skill were there before.
      if (e.id !== 'direct') expect(await listedAs(e.id === 'codex' ? 'ship-it/SKILL.md' : 'When shipping')).toBe(true);
      // A skill the user already has is never written over.
      await act({ kind: 'skillDraft' });
      await act({ kind: 'skillSave', name: 'code-review', when: 'x', steps: 'mine', auto: false, all: false });
      expect(skills().draft?.error).toMatch(/already a skill called code-review/);
      expect(readFileSync(file('.agents', 'skills', 'code-review', 'SKILL.md'), 'utf8')).toContain('REVIEW-BODY');
      await act({ kind: 'skillCancel' });
      host.confirms = [false, true];
      await act({ kind: 'skillRemove', id: skills().own[0].id });
      expect(existsSync(file('.agents', 'skills', 'ship-it'))).toBe(true);
      await act({ kind: 'skillRemove', id: skills().own[0].id });
      expect(existsSync(file('.agents', 'skills', 'ship-it'))).toBe(false);
      expect(skills().own).toEqual([]);
    }, 240_000);

    it('does nothing at all when it is switched off', async () => {
      await chat.handleMessage({ type: 'aids', action: { kind: 'switch', name: 'skills', on: false } });
      const asked = mock.skills.requests.length;
      const kept = JSON.stringify(host.state.get('skills.asked'));
      writeFileSync(file('note.txt'), 'x');
      await fresh();
      await say('write unit tests for the refund module please');
      await settled();
      expect(mock.skills.requests).toHaveLength(asked);
      expect(JSON.stringify(host.state.get('skills.asked'))).toBe(kept);
    }, 120_000);
  });
}
