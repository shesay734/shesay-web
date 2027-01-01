import { useState } from 'preact/hooks';
import { hexColor } from '../accent.js';
import { Sheet } from './Sheet.jsx';

// #RRGGBB, or null for a text that is no colour.
export const colorValue = text => (hexColor(text) ? `#${text.trim().replace(/^#/, '').toUpperCase()}` : null);
export const ColorDot = ({ value }) => (colorValue(value) ? <span class="color-dot" style={{ background: colorValue(value) }} /> : null);

// Item 358: the colour a page's background fades into. Empty goes back to
// the colour read from the picture. `onSave` gets #RRGGBB or null.
export function ColorSheet({ title, current, onClose, onSave }) {
  const [text, setText] = useState(current || '');
  const value = colorValue(text), empty = !text.trim();
  return (
    <Sheet title={title} onClose={onClose} onConfirm={() => { onClose(); onSave(value); }} black confirmDisabled={!empty && !value}>
      <div class="underline-with-end">
        <input class="underline-input" autoFocus maxLength={7} value={text} placeholder="#RRGGBB"
          onInput={e => { const v = e.currentTarget.value.replace(/[^#0-9a-fA-F]/g, ''); e.currentTarget.value = v; setText(v); }} />
        <span class="color-dot" style={{ background: value || 'transparent' }} />
      </div>
    </Sheet>
  );
}
