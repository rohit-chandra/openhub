import { Component, h } from 'preact';
import type { ComponentChildren, FunctionComponent } from 'preact';
import type { ViewState } from '../../src/shared/protocol';
import { store } from './store';

/**
 * Draw a part of the chat again only when something it shows has changed.
 *
 * The view state is one object, and a reply being written replaces it many times a second. A
 * part that takes the whole state (`s`) would be drawn again each time, although the message
 * box, say, shows nothing of the reply. `sliced` hands the part a view of the state that
 * notes which fields it reads, so there is no list of fields to keep up to date by hand: a
 * field that is read counts, and one that is not does not.
 *
 *  - The view always reads the latest state, so a click handler made in an earlier drawing
 *    never acts on an old one.
 *  - Functions given as props are always the latest ones too, and a new one alone is no reason
 *    to draw again.
 *  - `also`: what else the part reads that is not in the view state (a field of the store).
 */
export function sliced<P extends { s: ViewState }>(part: FunctionComponent<P>, also: () => unknown[] = () => []): FunctionComponent<P> {
  class Sliced extends Component<P> {
    /** The fields read since the last drawing, with the value each had at the time. */
    private read = new Map<PropertyKey, unknown>();
    private also: unknown[] = [];
    private calls = new Map<string, (...args: unknown[]) => unknown>();

    override shouldComponentUpdate(next: P): boolean {
      for (const [key, value] of this.read) if (field(key) !== value) return true;
      if (also().some((v, i) => v !== this.also[i])) return true;
      const prev = this.props as Record<string, unknown>;
      for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
        if (key === 's') continue;
        const a = prev[key];
        const b = (next as Record<string, unknown>)[key];
        if (a !== b && !(typeof a === 'function' && typeof b === 'function')) return true;
      }
      return false;
    }

    render(): ComponentChildren {
      const read = new Map<PropertyKey, unknown>();
      this.read = read;
      this.also = also();
      const props: Record<string, unknown> = { ...this.props, s: watch(read) };
      for (const key of Object.keys(props)) if (typeof props[key] === 'function') props[key] = this.call(key);
      return h(part as FunctionComponent<object>, props);
    }

    /** One function per prop for the life of the part, that calls whatever the prop is now. */
    private call(key: string): (...args: unknown[]) => unknown {
      let f = this.calls.get(key);
      if (!f) this.calls.set(key, (f = (...args) => ((this.props as Record<string, unknown>)[key] as ((...a: unknown[]) => unknown) | undefined)?.(...args)));
      return f;
    }
  }
  return Sliced as unknown as FunctionComponent<P>;
}

const field = (key: PropertyKey): unknown => (store.state as unknown as Record<PropertyKey, unknown>)[key];

/** The latest view state; the first value read of each field goes into `read`. */
function watch(read: Map<PropertyKey, unknown>): ViewState {
  const get = (key: PropertyKey): unknown => {
    const value = field(key);
    if (!read.has(key)) read.set(key, value);
    return value;
  };
  return new Proxy({} as ViewState, {
    get: (_, key) => get(key),
    has: (_, key) => (get(key), key in store.state),
    ownKeys: () => Reflect.ownKeys(store.state),
    getOwnPropertyDescriptor: (_, key) => (key in store.state ? { configurable: true, enumerable: true, value: get(key) } : undefined),
  });
}
