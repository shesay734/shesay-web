import { t } from '../i18n.js';

// AppBottomDialog: a sheet from the bottom with Cancel + Confirm.
export function Sheet({ title, children, onClose, onConfirm, confirmLabel, danger = false, black = false, confirmDisabled = false }) {
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        {title && <h3 class="sheet-title">{title}</h3>}
        <div class="sheet-body">{children}</div>
        <div class="sheet-actions">
          <button class="sheet-cancel" onClick={onClose}>{t('cancel')}</button>
          {onConfirm && <button class={`sheet-confirm${danger ? ' danger' : ''}${black ? ' black' : ''}`} disabled={confirmDisabled} onClick={onConfirm}>{confirmLabel || t('confirm')}</button>}
        </div>
      </div>
    </div>
  );
}
