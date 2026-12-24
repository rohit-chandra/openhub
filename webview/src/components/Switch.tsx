export function Switch({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="switch" class={`switch ${on ? 'on' : ''}`} aria-checked={on} aria-label={label} onClick={onClick}>
      <span class="knob" />
    </button>
  );
}
