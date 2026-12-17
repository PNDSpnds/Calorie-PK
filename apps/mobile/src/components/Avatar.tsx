/**
 * 头像：8 个本地 SVG 预设（§11.6，不运行时加载网络图片；缺失时回退为昵称/用户名首字符圆）。
 */
import { AVATAR_LABELS, isAvatarKey } from '@reliang-pk/shared';
import type { AvatarKey } from '@reliang-pk/shared';
import berry from '../assets/avatars/berry.svg';
import cloud from '../assets/avatars/cloud.svg';
import leaf from '../assets/avatars/leaf.svg';
import moon from '../assets/avatars/moon.svg';
import peach from '../assets/avatars/peach.svg';
import sprout from '../assets/avatars/sprout.svg';
import star from '../assets/avatars/star.svg';
import sun from '../assets/avatars/sun.svg';

const AVATAR_SRC: Record<AvatarKey, string> = { berry, cloud, leaf, moon, peach, sprout, star, sun };

export function avatarSrc(key: string | null | undefined): string | null {
  return isAvatarKey(key) ? AVATAR_SRC[key] : null;
}

export interface AvatarProps {
  avatarKey?: string | null;
  size?: number;
  /** 光环：a=用户A（鼠尾草绿光晕），b=用户B（蜜桃光晕），selected=选中环。 */
  ring?: 'a' | 'b' | 'selected' | 'none';
  className?: string;
  /** 无障碍名称（默认用预设名）。 */
  alt?: string;
  /** 无合法预设时的回退字符（昵称/用户名首字符）。 */
  fallback?: string;
}

export function Avatar({ avatarKey, size = 40, ring = 'none', className, alt, fallback }: AvatarProps) {
  const src = avatarSrc(avatarKey);
  const label = alt ?? (isAvatarKey(avatarKey) ? AVATAR_LABELS[avatarKey] : '头像');
  const cls = ['avatar', ring !== 'none' ? `avatar--${ring}` : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <span
      className={cls}
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.42)) }}
      role="img"
      aria-label={label}
    >
      {src ? <img src={src} alt="" draggable={false} /> : <span aria-hidden="true">{fallback || label.slice(0, 1)}</span>}
    </span>
  );
}
