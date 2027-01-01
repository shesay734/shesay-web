import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n.js';
import { toast } from '../ui.js';
import { pluginStore } from '../plugins.js';
import { sheet } from './dialogs.jsx';
import { PluginFrame } from './PluginFrame.jsx';

// plugin_screen.dart: the plugin store, itself a plugin's page over the whole
// screen. Answers the chosen plugin, or null.
function Store({ done }) {
  const [all, setAll] = useState(null);
  const failed = () => { toast(t('networkFailedTryLater')); done(null); };
  useEffect(() => { pluginStore().then(list => (list.some(p => p.id === 'store') ? setAll(list) : failed())).catch(failed); }, []);
  const store = all?.find(p => p.id === 'store');
  return (
    <div class="plugin-store">
      {store && <PluginFrame mode="store" block={{ plugin: store.id, version: store.version, id: store.id, texts: [], options: {} }} plugins={all.filter(p => p !== store)} onClose={done} onFailed={failed} />}
    </div>
  );
}
export const choosePlugin = () => sheet(done => <Store done={done} />);
