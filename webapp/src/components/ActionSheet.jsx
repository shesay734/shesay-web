// A bottom sheet of choices (the app's long-press and ⋯ sheets): tap one,
// or outside to close. Options that cannot be used are greyed out.
export function ActionSheet({ options, onClose }) {
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet action-sheet" role="menu" onClick={e => e.stopPropagation()}>
        {options.filter(Boolean).map(o => (
          <button key={o.label} role="menuitem" class={o.danger ? 'danger' : ''} disabled={o.disabled} onClick={() => { onClose(); o.onClick?.(); }}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}
