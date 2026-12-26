import { render } from 'preact';
import { useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { Sheet } from './Sheet.jsx';
import { ActionSheet } from './ActionSheet.jsx';
import { Field } from './Field.jsx';

// The app's awaited bottom dialogs (showAppBottomDialog / showAppBottomMenu)
// as promises, so its step-by-step flows read the same on the web.
function show(make) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  return new Promise(resolve => {
    let settled = false;
    const done = value => { if (settled) return; settled = true; render(null, host); host.remove(); resolve(value); };
    render(make(done), host);
  });
}

// Title + text, Cancel + Confirm → true / false.
export const ask = ({ title, message, confirmLabel, danger = false }) => show(done => (
  <Sheet title={title} danger={danger} confirmLabel={confirmLabel} onClose={() => done(false)} onConfirm={() => done(true)}>
    {message && <p class="sheet-text">{message}</p>}
  </Sheet>
));

// A menu of choices → the chosen value, or undefined.
export const choose = options => show(done => (
  // ActionSheet closes before it runs the option, so closing waits a tick.
  <ActionSheet onClose={() => setTimeout(() => done(undefined))} options={options.map(o => o && { ...o, onClick: () => done(o.value) })} />
));

// Underlined fields → their values (trimmed), or null. A field with options
// is a row of choices: [{ value, label }].
function Form({ title, fields, confirmLabel, done }) {
  const [values, setValues] = useState(fields.map(f => f.value || ''));
  return (
    <Sheet title={title} confirmLabel={confirmLabel} onClose={() => done(null)} onConfirm={() => done(values.map(v => v.trim()))}>
      <div class="dialog-fields">
        {fields.map((f, i) => f.options ? (
          <div key={i} class="option-line">
            {f.options.map(o => (
              <button key={o.value} type="button" class={`option-row${values[i] === o.value ? ' on' : ''}`} onClick={() => setValues(list => list.map((x, j) => (j === i ? o.value : x)))}>
                <span class="round-box" /><span>{o.label}</span>
              </button>
            ))}
          </div>
        ) : (
          <Field key={i} label={f.label || ''} value={values[i]} placeholder={f.hint || ''} maxLength={f.max} inputMode={f.numeric ? 'numeric' : undefined}
            trailing={f.suffix ? <span class="field-suffix">{f.suffix}</span> : undefined} autoFocus={i === 0} onInput={v => setValues(list => list.map((x, j) => (j === i ? (f.numeric ? v.replace(/\D/g, '') : v) : x)))} />
        ))}
      </div>
    </Sheet>
  );
}
export const form = ({ title, fields, confirmLabel }) => show(done => <Form title={title} fields={fields} confirmLabel={confirmLabel} done={done} />);

// Any sheet: make(done) returns its markup.
export const sheet = make => show(make);
