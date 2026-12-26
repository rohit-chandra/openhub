import { render } from 'preact';
import { App } from './App';
import { CompareTabView } from './components/Compare';
import { AgentsLarge } from './agents/Large';
import { DesignCanvas } from './design/Canvas';
import { PlanDocument } from './components/Plan';
import { startAnnouncer } from './announcer';
import { send } from './store';
import './styles.css';

window.addEventListener('error', (e) => send({ type: 'log', level: 'error', message: `${e.message} (${e.filename}:${e.lineno})` }));
window.addEventListener('unhandledrejection', (e) => send({ type: 'log', level: 'error', message: `Unhandled rejection: ${String(e.reason)}` }));

const root = document.getElementById('root')!;
startAnnouncer();
// The same bundle draws the chat, the side-by-side tab of a comparison, or (in the plan's own editor tab) only the plan.
render(root.dataset.view === 'agents' ? <AgentsLarge /> : root.dataset.view === 'design' ? <DesignCanvas /> : root.dataset.view === 'compare' ? <CompareTabView /> : root.dataset.surface === 'plan' ? <PlanDocument /> : <App />, root);
send({ type: 'ready' });
