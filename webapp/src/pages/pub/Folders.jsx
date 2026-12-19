import { useState } from 'preact/hooks';
import { t } from '../../i18n.js';
import { credits } from '../../ui.js';
import { Icon } from '../../icons.jsx';

// ReaderFolderDirectory / ReaderFolderPreview / ReaderOpenFolderHeader: the
// folder tree (nested folders indented 16px), report collections also show
// each folder's three latest titles. Capped at half the window with Expand.
const label = post => String(post.title || '').trim() || String(post.content || '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/<!--[^>]*-->/g, ' ').replace(/\s+/g, ' ').trim();

export function FolderDirectory({ folders, all, latestOf, timeOf, onOpen, onOpenPost, reportReader }) {
  const [expanded, setExpanded] = useState(false);
  const entries = [];
  const add = (folder, depth) => { entries.push([folder, depth]); if (depth < 63) all.filter(f => f.parentId === folder.id).forEach(c => add(c, depth + 1)); };
  folders.forEach(f => add(f, 0));
  let visible = entries.length;
  if (!expanded) {
    const limit = window.innerHeight / 2;
    let used = 0;
    for (let i = 0; i < entries.length; i++) {
      const posts = latestOf ? latestOf(entries[i][0]).slice(0, 3) : [];
      used += 46 + (posts.length ? 8 + 16 * (posts.length - 1) + posts.length * 20 : 0);
      if (used > limit) { visible = i === 0 ? 1 : i; break; }
    }
  }
  return (
    <div class="folder-dir">
      {entries.slice(0, visible).map(([folder, depth]) => (
        <div key={folder.id} style={{ paddingLeft: `${16 * depth}px` }}>
          <button class={`folder-bar${reportReader ? ' white' : ''}`} onClick={() => onOpen(folder)}>
            <Icon name="folder" size={22} color="#000" />
            <span class="folder-name">{folder.name}</span>
            <Icon name="chevronRight" size={20} color="rgba(0,0,0,.54)" />
          </button>
          {latestOf && latestOf(folder).slice(0, 3).map(post => (
            <a key={post.id} class="folder-post" href={`#/post/${post.id}`} onClick={e => { if (onOpenPost) { e.preventDefault(); onOpenPost(post); } }}>
              <span class="folder-post-title">{label(post)}</span>
              <span class="folder-post-time">{timeOf(post)}</span>
            </a>
          ))}
        </div>
      ))}
      {visible < entries.length && (
        <button class="folders-expand" onClick={() => setExpanded(true)}><span aria-hidden="true">↓</span>{t('expand')}</button>
      )}
    </div>
  );
}

export function OpenFolderHeader({ folder, onBack, reportReader }) {
  return (
    <button class={`folder-bar open${reportReader ? ' white' : ''}`} onClick={onBack}>
      <Icon name="folder" size={22} color="#000" />
      <span class="folder-name">{folder.name}</span>
      {folder.price > 0 && <span class="folder-price">{credits(folder.price)}</span>}
      <span class="folder-info">{t('folderItemsPosts', { count: folder.itemIds.size })}</span>
    </button>
  );
}
