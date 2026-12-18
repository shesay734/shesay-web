import { Icon } from '../icons.jsx';
import { currentUrl } from '../media.js';

export function Avatar({ url, size = 38, admin = false, onClick, border = false }) {
  return (
    <span class={`avatar${border ? ' avatar-border' : ''}`} style={{ width: `${size}px`, height: `${size}px` }} onClick={onClick} role={onClick ? 'link' : undefined}>
      {url ? <img src={currentUrl(url)} alt="" loading="lazy" decoding="async" /> : <Icon name="person" size={size * 20 / 38} color="#9E9E9E" />}
      {admin && <span class="avatar-admin"><Icon name="check" size={11} color="#fff" /></span>}
    </span>
  );
}
