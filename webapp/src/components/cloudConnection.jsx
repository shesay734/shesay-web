import { useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { toast } from '../ui.js';
import { MEDIA, cloudError, deleteConnection, getConnection, saveConnection } from '../cloud.js';
import { Sheet } from './Sheet.jsx';
import { SwitchTile } from './Toggle.jsx';
import { ask, sheet } from './dialogs.jsx';

// cloud_connection_sheet.dart: the address and key with which note apps
// (Obsidian and others) sync one Cloud Service folder over WebDAV.
const USERNAME = 'shesay'; // any works; note apps skip the password when it is empty

function Line({ label, value, onNewKey }) {
  const copy = () => navigator.clipboard?.writeText(value).then(() => toast(t('copied'))).catch(() => {});
  return (
    <div class="connect-line">
      <div class="share-valid"><span>{label}</span><button class="share-edit" onClick={onNewKey || copy}>{onNewKey ? t('cloudConnectNewKey') : t('copy')}</button></div>
      <p class="share-url">{value}</p>
    </div>
  );
}

function ConnectionSheet({ connection, done }) {
  const [choice, setChoice] = useState(connection.can_write === false ? 'readOnly' : 'readWrite');
  const option = (value, label) => <SwitchTile label={label} on={choice === value} onChange={() => setChoice(value)} />;
  return (
    <Sheet title={t('cloudConnectApps')} onClose={() => done()} onConfirm={() => done(choice)}>
      <Line label={t('cloudConnectAddress')} value={`${MEDIA}/dav/${connection.id}/`} />
      <Line label={t('cloudConnectUsername')} value={connection.username || USERNAME} />
      {connection.key
        ? <Line label={t('cloudConnectKeyOnce')} value={connection.key} />
        : <Line label={t('cloudConnectKey')} value="••••••••" onNewKey={() => done('newKey')} />}
      <div class="connect-access">
        {option('readWrite', t('cloudConnectReadWrite'))}
        {option('readOnly', t('cloudConnectReadOnly'))}
        {option('off', t('cloudConnectOff'))}
      </div>
    </Sheet>
  );
}

export async function connectFolder(folderId) {
  try {
    // Not connected yet: connected at once, read and write.
    let connection = await getConnection(folderId) || await saveConnection(folderId, true);
    for (;;) {
      const shown = connection;
      const choice = await sheet(close => <ConnectionSheet connection={shown} done={close} />);
      if (!choice) return;
      const canWrite = shown.can_write !== false;
      if (choice === 'off') { await deleteConnection(folderId); return; }
      if (choice === 'newKey') {
        if (!(await ask({ title: t('cloudConnectNewKey'), message: t('cloudConnectNewKeyConfirm') }))) continue;
        connection = await saveConnection(folderId, canWrite, true);
        continue;
      }
      const write = choice === 'readWrite';
      if (write !== canWrite) await saveConnection(folderId, write);
      return;
    }
  } catch (error) { toast(t(cloudError(error))); }
}
