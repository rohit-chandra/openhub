import type { ViewState } from '../../../src/shared/protocol';
import '../styles/waiting.css';

/** Who goes on when the wait is over: "Claude" for Claude Code, "The agent" for every other engine. */
export const agentName = (engine: ViewState['engine']): string => (engine === 'claude-code' ? 'Claude' : 'The agent');
