/**
 * 底部 Tab 栏（仅 /home /room /me）：主页、房间、我的。
 * 我的 Tab 显示当前用户 28dp 头像（选中时绿环 + 文字高亮）；其余为线性图标（选中填充 --sage-400）。
 */
import { NavLink } from 'react-router-dom';
import { useSession } from '../state/SessionContext';
import { Avatar } from './Avatar';
import { TabHomeIcon, TabRoomIcon } from './Icons';

export function TabBar() {
  const { user } = useSession();
  return (
    <nav className="tabbar" aria-label="主导航" data-testid="tabbar">
      <NavLink to="/home" className="tabbar__item" data-testid="tab-home">
        <span className="tabbar__icon">
          <TabHomeIcon />
        </span>
        <span>主页</span>
      </NavLink>
      <NavLink to="/room" className="tabbar__item" data-testid="tab-room">
        <span className="tabbar__icon">
          <TabRoomIcon />
        </span>
        <span>房间</span>
      </NavLink>
      <NavLink to="/me" className="tabbar__item" data-testid="tab-me">
        <span className="tabbar__icon">
          <Avatar
            avatarKey={user?.avatar_key}
            alt={user?.nickname ?? '我的'}
            fallback={user?.nickname?.slice(0, 1) ?? '我'}
            size={28}
            className="tabbar__avatar"
          />
        </span>
        <span>我的</span>
      </NavLink>
    </nav>
  );
}
