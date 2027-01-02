import { useState } from 'preact/hooks';
import { NAME_MAX } from '../../../src/shared/yourName';
import { announce } from '../announcer';
import { IconClose } from '../icons';
import { send } from '../store';
import '../styles/callYou.css';

/**
 * Asked once, on the start screen: what the greeting calls the user. It does not take the keyboard;
 * the message box keeps it. @param found the name OpenHub would use without an answer
 */
export function CallYou({ found }: { found: string | undefined }) {
  const [typed, setTyped] = useState<string>();
  const name = typed ?? found ?? '';
  const close = () => send({ type: 'yourName', skip: true });
  const save = () => {
    // Nothing was known and nothing typed: the same as closing it.
    if (!name.trim() && !found) return close();
    send({ type: 'yourName', name });
    announce(name.trim() ? `Saved. OpenHub calls you ${name.trim()}.` : 'Saved. The greeting has no name.');
  };
  return (
    <form
      class="call-you"
      aria-label="Your name"
      onSubmit={(e) => (e.preventDefault(), save())}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        close();
      }}
    >
      <label for="call-you">What should OpenHub call you?</label>
      <span class="call-you-row">
        <input id="call-you" type="text" value={name} placeholder="Your name" maxLength={NAME_MAX} autocomplete="off" spellcheck={false} title="Only for the greeting. It stays on this computer." onInput={(e) => setTyped((e.target as HTMLInputElement).value)} />
        <button type="submit" class="btn small primary">
          Save
        </button>
        <button type="button" class="icon-btn small-close" aria-label="Dismiss" title="Don’t ask again. It is in the / menu under Personalize" onClick={close}>
          <IconClose size={11} />
        </button>
      </span>
    </form>
  );
}
