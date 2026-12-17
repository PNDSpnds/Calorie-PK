/**
 * 日期栏（主页面 / 房间共用）：
 * - 主页：圆底箭头 + 日期标题 + 今天角标 / “回到今天”按钮；
 * - 房间：衬线标题 + 裸箭头；
 * - 日期标题可点击，打开月历弹层（CalendarSheet）直接选日（用户反馈 m04144-1）。
 * 规则：过去日期可查看不可写（写由服务端强制）；不能翻到未来（后一天按钮在 today 时禁用）。
 */
import { useState } from 'react';
import { addDays, formatDateCN } from '@reliang-pk/shared';
import { CalendarSheet } from './CalendarSheet';
import { IconChevronLeft, IconChevronRight } from './Icons';

export interface DateBarProps {
  date: string;
  today: string;
  onChange: (date: string) => void;
  variant?: 'home' | 'room';
  /** 是否在“今天”时显示角标（默认 home 显示、room 不显示）。 */
  showTodayMark?: boolean;
  /** 可翻到的最早日期（含）；如房间的 paired_date。到达该日期后“前一天”禁用。 */
  min?: string;
  disabled?: boolean;
  className?: string;
}

export function DateBar({
  date,
  today,
  onChange,
  variant = 'home',
  showTodayMark,
  min,
  disabled = false,
  className,
}: DateBarProps) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const isToday = date >= today;
  const markToday = showTodayMark ?? variant === 'home';
  const canNext = date < today && !disabled;
  const canPrev = !disabled && (!min || date > min);
  const prev = addDays(date, -1);
  const next = addDays(date, 1);

  return (
    <>
      <div className={['date-bar', variant === 'room' ? 'date-bar--serif' : '', className ?? ''].filter(Boolean).join(' ')}>
        <button
          type="button"
          className="date-bar__btn"
          aria-label="前一天"
          disabled={!canPrev}
          onClick={() => onChange(prev)}
          data-testid="date-prev"
        >
          <IconChevronLeft />
        </button>
        <div className="date-bar__center">
          <button
            type="button"
            className="date-bar__title date-bar__title--btn"
            data-testid="date-title"
            aria-haspopup="dialog"
            aria-label={`${formatDateCN(date)}，点按选择日期`}
            onClick={() => setCalendarOpen(true)}
          >
            <span aria-live="polite">{formatDateCN(date)}</span>
          </button>
          {isToday ? (
            markToday ? (
              <span className="date-bar__today" data-testid="date-today-badge">
                今天
              </span>
            ) : null
          ) : (
            <button
              type="button"
              className="date-bar__back"
              onClick={() => onChange(today)}
              disabled={disabled}
              data-testid="date-today"
            >
              回到今天
            </button>
          )}
        </div>
        <button
          type="button"
          className="date-bar__btn"
          aria-label="后一天"
          disabled={!canNext}
          onClick={() => onChange(next)}
          data-testid="date-next"
        >
          <IconChevronRight />
        </button>
      </div>
      <CalendarSheet
        open={calendarOpen}
        value={date}
        today={today}
        min={min}
        onClose={() => setCalendarOpen(false)}
        onSelect={(d) => {
          setCalendarOpen(false);
          if (d !== date) onChange(d);
        }}
      />
    </>
  );
}
