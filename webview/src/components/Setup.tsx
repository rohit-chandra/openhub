import { useState } from 'preact/hooks';
import { ENGINE_SHORT } from '../../../src/shared/modelSource';
import type { ViewState } from '../../../src/shared/protocol';
import { setupNeed } from '../../../src/shared/setup';
import type { SetupNeed } from '../../../src/shared/setup';
import { send, vscode } from '../store';
import { SmallCard, SmallLine } from './SmallCard';

export const needOf = (s: ViewState): SetupNeed | undefined => setupNeed({ engine: s.engine, status: s.engines.find((e) => e.engine === s.engine), auth: s.auth, providers: s.providers, modelList: s.modelList, setup: s.setup });

const PLAN: Partial<Record<ViewState['engine'], { name: string; vendor: string }>> = { 'claude-code': { name: 'Claude', vendor: 'Anthropic' }, codex: { name: 'ChatGPT', vendor: 'OpenAI' }, grok: { name: 'SuperGrok', vendor: 'xAI' } };

/** An engine's own message can be a page long: its beginning, with all of it behind the arrow. */
const BRIEF = 100;
const brief = (text: string) => (text.length <= BRIEF ? text : `${text.slice(0, BRIEF).replace(/\s+\S*$/, '')}…`);

const again = { label: 'Check again', title: 'Look for it again', on: () => send({ type: 'restartEngine' }) };
const others = { label: 'Other engines', on: () => send({ type: 'send', text: '/engine' }) };
const apiKey = { label: 'Use an API key', title: 'Billed per token, not to your plan', on: () => send({ type: 'useApiKey' }) };
const signIn = () => send({ type: 'signIn' });

/** What is missing before the first message, the same small card for every engine: its command, Copy, and the button that runs it. */
export function SetupCard({ s, need, inChat }: { s: ViewState; need: SetupNeed; /** Over the message box of a chat, not on the start screen. */ inChat?: boolean }) {
  const name = ENGINE_SHORT[s.engine];
  const plan = PLAN[s.engine];
  const device = (s.engine === 'codex' || s.engine === 'grok') && { label: 'Device code', title: 'For remote, SSH, WSL or container setups', on: () => send({ type: 'signIn', deviceCode: true }) };
  const card = { label: 'Setup', cls: 'setup-card', data: { 'data-setup': need.kind }, ...(inChat ? { notice: 'broke' as const, keep: true } : {}) };
  switch (need.kind) {
    case 'install':
      return <SmallCard {...card} title={`${name} is not installed`} command={need.command} primary={{ label: 'Install', title: 'Runs this command in a terminal', on: () => send({ type: 'installEngine' }) }} links={[again, others]} />;
    case 'installing':
      return <SmallCard {...card} pending title={`Installing ${name} in the terminal…`} primary={{ ...again, soft: true }} />;
    case 'path':
      return <SmallCard {...card} tone="warn" title={`${name} is not where the setting says`} code={need.setting} primary={{ label: 'Open setting', on: () => send({ type: 'guard', guard: { action: 'openSettings', query: need.setting } }) }} links={[again, others]} />;
    case 'failed':
      return <SmallCard {...card} tone="warn" title={`${name} is not available`} id="setup-failed" note={brief(need.detail)} detail={need.detail.length > BRIEF ? need.detail : undefined} primary={{ label: 'Try again', on: again.on }} links={[others]} />;
    case 'signIn':
      return <SmallCard {...card} title={`Sign in to ${name}`} command={need.command} primary={{ label: 'Sign in', title: `Runs this command in a terminal and opens your browser. Uses your ${plan?.name} plan: no per-token charges.`, on: signIn }} links={[device, apiKey]} />;
    case 'pending':
      return <SmallCard {...card} pending title="Finish in your browser" primary={{ label: 'Open again', title: 'The terminal shows the link too', soft: true, on: signIn }} />;
    case 'key':
      return <SmallCard {...card} title={`Add an API key for ${name}`} note={`Billed per token by ${plan?.vendor}.`} primary={{ label: 'Add API key', on: () => send({ type: 'useApiKey' }) }} links={[{ label: `Use my ${plan?.name} plan`, on: signIn }]} />;
    case 'billing':
      return <SmallCard {...card} tone="warn" title={`${name} is using an API key`} note="Billed per token." primary={{ label: 'Sign in', title: `Use your ${plan?.name} plan instead`, on: signIn }} links={[device, { ...apiKey, label: 'Use my own key' }]} />;
    case 'copilot':
      return <SmallCard {...card} title="Sign in to GitHub Copilot" note="Opens VS Code’s own sign-in. No command needed." primary={{ label: 'Sign in', on: () => send({ type: 'hostPage', page: 'copilot' }) }} links={[again]} />;
    case 'provider':
      return <SmallCard {...card} title="Add a model provider" note="An API key, or Ollama and LM Studio without one." primary={{ label: 'Add provider', on: () => send({ type: 'manageProviders' }) }} links={[others]} />;
    case 'opencode':
      return <SmallCard {...card} title="Sign in to opencode" command={need.command} primary={{ label: 'Choose provider', title: 'A subscription such as ChatGPT or GitHub Copilot, or an API key', on: () => send({ type: 'manageProviders' }) }} links={[again]} />;
    case 'free':
      return <FreeLine />;
  }
}

/** opencode works without a sign-in, with its free models only: said in one line, until it is closed. */
function FreeLine() {
  const saved = () => (vscode.getState() ?? {}) as { freeLine?: boolean };
  const [hidden, setHidden] = useState(saved().freeLine === true);
  if (hidden) return null;
  const close = () => (vscode.setState({ ...saved(), freeLine: true }), setHidden(true));
  return <SmallLine label="Setup" data={{ 'data-setup': 'free' }} text="Using opencode’s free models." main={{ label: 'Sign in for more', on: () => send({ type: 'manageProviders' }) }} close={{ on: close, title: 'Hide this line. /providers signs in at any time' }} />;
}
