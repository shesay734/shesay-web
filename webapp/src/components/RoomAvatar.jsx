import { Icon } from '../icons.jsx';
import { currentUrl } from '../media.js';

// _RoomAvatar: the group's picture, or the cup on grey.
export function RoomAvatar({ room, size = 44 }) {
  const url = room?.avatar_url;
  return (
    <span class="room-avatar" style={{ width: `${size}px`, height: `${size}px` }}>
      {url ? <img src={currentUrl(url)} alt="" loading="lazy" /> : <Icon name="cafeOutline" size={size * 30 / 44} color="#000" />}
    </span>
  );
}
