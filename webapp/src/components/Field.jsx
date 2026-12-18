import { useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { Icon } from '../icons.jsx';

// AppUnderlineTextField with an inline label: the label starts the line and
// the underline (black while focused) spans label and input. Password fields
// get the eye toggle; `trailing` sits beside the field on the same line.
// l10n: showPassword hidePassword
export function Field({ label, value, onInput, type = 'text', password, trailing, ...rest }) {
  const [shown, setShown] = useState(false);
  const line = (
    <label class="field-line">
      <span class="field-label">{label}</span>
      <input type={password ? (shown ? 'text' : 'password') : type} value={value}
        onInput={e => onInput(e.currentTarget.value)} {...rest} />
      {password && (
        <button type="button" class="field-eye" title={t(shown ? 'hidePassword' : 'showPassword')}
          aria-label={t(shown ? 'hidePassword' : 'showPassword')} onClick={e => { e.preventDefault(); setShown(!shown); }}>
          <Icon name={shown ? 'visibilityOutlined' : 'visibilityOffOutlined'} size={16} color="#9e9e9e" />
        </button>
      )}
    </label>
  );
  return trailing ? <div class="field-row">{line}{trailing}</div> : line;
}
