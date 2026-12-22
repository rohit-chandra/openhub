import type { HostToWebview, ViewState } from '../shared/protocol';

interface Surface {
  kind: 'chat' | 'plan';
  visible: boolean;
  /** Something of the conversation was left out while it was hidden. */
  behind: boolean;
}

const withoutMessages = (state: ViewState): ViewState => ({ ...state, messages: [] });

/**
 * What each place that shows the chat is sent. A reply's words, and the whole conversation when it
 * is sent again, go only where somebody can see them: a hidden chat gets the state as it is when it
 * is shown again, and the plan's tab, which shows no conversation, never gets it.
 */
export class SurfaceFeed<S extends object> {
  private surfaces = new Map<S, Surface>();

  add(surface: S, kind: 'chat' | 'plan'): void {
    this.surfaces.set(surface, { kind, visible: true, behind: false });
  }

  remove(surface: S): void {
    this.surfaces.delete(surface);
  }

  /** The message for one surface, or undefined when it is not for it. */
  route(surface: S, message: HostToWebview): HostToWebview | undefined {
    const s = this.surfaces.get(surface);
    if (!s || (s.kind === 'chat' && s.visible)) return message;
    switch (message.type) {
      case 'event':
      case 'events':
        s.behind = true;
        return undefined;
      case 'patch': {
        if (!('messages' in message.patch)) return message;
        s.behind = true;
        const { messages: _left, ...patch } = message.patch;
        return Object.keys(patch).length ? { ...message, patch } : undefined;
      }
      case 'state':
        // A chat that loads while it is hidden needs it whole, once.
        if (s.kind === 'plan') return { ...message, state: withoutMessages(message.state) };
        s.behind = false;
        return message;
      default:
        return message;
    }
  }

  /** The surface was shown or hidden. True when it has to be sent the whole state now. */
  setVisible(surface: S, visible: boolean): boolean {
    const s = this.surfaces.get(surface);
    if (!s || s.kind === 'plan') return false;
    const due = visible && !s.visible && s.behind;
    s.visible = visible;
    if (due) s.behind = false;
    return due;
  }
}
