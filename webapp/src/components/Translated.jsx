import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { needsTranslation, translationByDefault, translate } from '../translate.js';

// ui_common.dart AppTranslatedText: a short text (title, introduction) in the
// reader's language when translations show by default.
export function useTranslated(text) {
  const wanted = !!text && translationByDefault() && needsTranslation(text);
  const [made, setMade] = useState(null);
  useEffect(() => {
    setMade(null);
    if (!wanted) return undefined;
    let live = true;
    translate(text).then(v => live && setMade(v), () => {});
    return () => { live = false; };
  }, [text, wanted]);
  return (wanted && made) || text;
}

// Original / Translation above a text in another language than the reader's;
// which one shows first follows Language and Translation.
export function TranslatedBody({ content, title = '', Body, Title, between, onHeadings }) {
  const foreign = needsTranslation(`${title}\n${content || ''}`);
  const [translated, setTranslated] = useState(foreign && translationByDefault());
  const [text, setText] = useState(null);
  const [head, setHead] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!foreign || !translated || text !== null) return;
    let live = true;
    setBusy(true);
    Promise.all([content ? translate(content) : '', title ? translate(title) : ''])
      .then(([v, h]) => { if (live) { setText(v); setHead(h); } })
      .catch(() => live && setTranslated(false)).finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [foreign, translated, content]);
  return (
    <>
      {Title && <Title text={translated && head !== null ? head : title} />}
      {between}
      {foreign && (
        <div class="translate-toggle">
          <button class={!translated ? 'on' : ''} onClick={() => setTranslated(false)}>{t('showOriginal')}</button>
          <button class={translated ? 'on' : ''} onClick={() => setTranslated(true)}>{t('showTranslation')}</button>
          {busy && <span class="spinner small" />}
        </div>
      )}
      <Body content={translated && text !== null ? text : content} original={content} onHeadings={onHeadings} />
    </>
  );
}
