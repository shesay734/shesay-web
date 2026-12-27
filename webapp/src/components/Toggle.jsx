// AppToggleTile: a round check before the label; one choice of a group stays on.
export const ToggleTile = ({ label, on, onChange, disabled }) => (
  <label class={`round-check${disabled ? ' disabled' : ''}`}>
    <input type="checkbox" checked={on} disabled={disabled} onChange={e => onChange(e.currentTarget.checked)} />
    <span class="round-box" />{label}
  </label>
);

// The app's switch, right after its words.
export const SwitchTile = ({ label, on, onChange }) => (
  <label class="switch-tile">
    {label}<input type="checkbox" role="switch" checked={on} onChange={e => onChange(e.currentTarget.checked)} /><span class="switch" />
  </label>
);
