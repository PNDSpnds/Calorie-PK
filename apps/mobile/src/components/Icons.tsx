/**
 * 内联 SVG 图标（线性 1.7px、圆头；不依赖图标库，离线可用）。
 * Tab 图标带 `.tab-fill` / `.tab-stroke` 两个类：选中时由 theme.css 填充 --sage-400 并把描边加粗到 2。
 */
import type { ReactNode, SVGProps } from 'react';

type IconProps = {
  size?: number;
  className?: string;
} & Omit<SVGProps<SVGSVGElement>, 'width' | 'height' | 'viewBox' | 'children' | 'fill' | 'stroke'>;

function Svg({ size = 22, className, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      {children}
    </svg>
  );
}

/* -------------------------------- 导航 / 通用 -------------------------------- */

export function IconBack(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M15 5l-7 7 7 7" />
    </Svg>
  );
}

export function IconChevronLeft(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14.5 5.5 8 12l6.5 6.5" />
    </Svg>
  );
}

export function IconChevronRight(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9.5 5.5 16 12l-6.5 6.5" />
    </Svg>
  );
}

export function IconChevronDown(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 9.5l6 6 6-6" />
    </Svg>
  );
}

export function IconClose(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  );
}

export function IconPlus(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 12.6l4.3 4.2L19 7" />
    </Svg>
  );
}

export function IconMinus(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 12h14" />
    </Svg>
  );
}

/* -------------------------------- 食物 / 拍照 -------------------------------- */

export function IconCamera(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 8.6A2.6 2.6 0 0 1 6.6 6h1.8l1.2-2h4.8l1.2 2h1.8A2.6 2.6 0 0 1 20 8.6v7.8A2.6 2.6 0 0 1 17.4 19H6.6A2.6 2.6 0 0 1 4 16.4z" />
      <circle cx="12" cy="12.4" r="3.2" />
    </Svg>
  );
}

export function IconEdit(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 20l4.2-1 10-10a2.1 2.1 0 0 0-3-3l-10 10z" />
      <path d="M14 7l3 3" />
    </Svg>
  );
}

export function IconTrash(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 12.2h9.4L17.5 7M10 11v5M14 11v5" />
    </Svg>
  );
}

export function IconCopy(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="8" y="8" width="11" height="11" rx="2.2" />
      <path d="M16 8V6.2A2.2 2.2 0 0 0 13.8 4H6.2A2.2 2.2 0 0 0 4 6.2v7.6A2.2 2.2 0 0 0 6.2 16H8" />
    </Svg>
  );
}

export function IconRefresh(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M19.5 12a7.5 7.5 0 0 1-13 5.2M4.5 12a7.5 7.5 0 0 1 13-5.2" />
      <path d="M17.5 3v4h-4M6.5 21v-4h4" />
    </Svg>
  );
}

export function IconShare(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 15V4M8 8l4-4 4 4" />
      <path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12" />
    </Svg>
  );
}

export function IconLock(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2.4" />
      <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" />
    </Svg>
  );
}

export function IconUser(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8" r="3.8" />
      <path d="M4.5 20c.6-3.7 3.6-5.8 7.5-5.8s6.9 2.1 7.5 5.8" />
    </Svg>
  );
}

export function IconScale(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3.2" />
      <path d="M7.6 10.2a5.2 5.2 0 0 1 8.8 0" />
      <path d="M12 10.6l2.3 2.7" />
      <circle cx="12" cy="10.4" r="0.9" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconSettings(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M12 3v2.3M12 18.7V21M4.6 6.3l1.7 1.6M17.7 16.1l1.7 1.6M3 12h2.3M18.7 12H21M4.6 17.7l1.7-1.6M17.7 7.9l1.7-1.6" />
    </Svg>
  );
}

export function IconInfo(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 11v5" />
      <path d="M12 7.7v.2" />
    </Svg>
  );
}

export function IconShield(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3.2l7 2.6v5.4c0 4.3-2.9 7.5-7 9.4-4.1-1.9-7-5.1-7-9.4V5.8z" />
      <path d="M9 12l2.2 2.2 3.9-4.1" />
    </Svg>
  );
}

export function IconServer(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="4.5" width="16" height="6.5" rx="2" />
      <rect x="4" y="13" width="16" height="6.5" rx="2" />
      <path d="M7.5 7.7h.01M7.5 16.2h.01" />
    </Svg>
  );
}

export function IconLogout(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14 4.5h3.5A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5H14" />
      <path d="M10 8l-4 4 4 4M6 12h9" />
    </Svg>
  );
}

export function IconCalendar(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2.6" />
      <path d="M4 10h16M8.2 3.5v3.6M15.8 3.5v3.6" />
    </Svg>
  );
}

/* -------------------------------- Tab 图标（填充 + 描边） -------------------------------- */

export function TabHomeIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path
        className="tab-fill"
        d="M3.4 10.7 12 3.6l8.6 7.1v8.9c0 .8-.6 1.4-1.4 1.4H4.8c-.8 0-1.4-.6-1.4-1.4z"
      />
      <path
        className="tab-stroke"
        d="M3.4 10.7 12 3.6l8.6 7.1v8.9c0 .8-.6 1.4-1.4 1.4H4.8c-.8 0-1.4-.6-1.4-1.4z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        className="tab-stroke"
        d="M9.5 20.8v-5.3a2.5 2.5 0 0 1 5 0v5.3"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function TabRoomIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <circle className="tab-fill" cx="9" cy="8" r="3.2" />
      <circle className="tab-stroke" cx="9" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.7" />
      <path
        className="tab-fill"
        d="M2.9 20.2c.3-3.6 2.9-5.6 6.1-5.6s5.8 2 6.1 5.6c.05.4-.27.8-.68.8H3.58c-.41 0-.73-.4-.68-.8z"
      />
      <path
        className="tab-stroke"
        d="M2.9 20.2c.3-3.6 2.9-5.6 6.1-5.6s5.8 2 6.1 5.6c.05.4-.27.8-.68.8H3.58c-.41 0-.73-.4-.68-.8z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle className="tab-fill" cx="17.2" cy="9.3" r="2.5" />
      <circle className="tab-stroke" cx="17.2" cy="9.3" r="2.5" stroke="currentColor" strokeWidth="1.7" />
      <path
        className="tab-stroke"
        d="M16.4 14.9c2.8.1 4.5 2 4.9 5.2.05.4-.27.8-.68.8h-2.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function IconHeart(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 20.2s-7.2-4.3-7.2-9.6A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.2 3c0 5.3-7.2 9.6-7.2 9.6z" />
    </Svg>
  );
}

export function IconLeaf(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 19c0-8 4.5-13 14-13 0 9.5-5 14-13 14" />
      <path d="M5.5 18.5C8 14.5 11 11.8 15 10" />
    </Svg>
  );
}
