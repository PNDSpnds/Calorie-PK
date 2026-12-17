/**
 * 月历选日弹层（主页 / 房间日期栏共用，用户反馈 m04144-1）：
 * - 点日期标题打开；周一为每周第一天；
 * - 只能选「今天或过去」且不早于 min（如房间的 paired_date）；未来日期禁用；
 * - 选中当天即生效并关闭；底部「回到今天」；Esc/遮罩/返回键关闭（由 Sheet 负责）。
 */
import { useEffect, useMemo, useState } from 'react';
import { formatDateCN } from '@reliang-pk/shared';
import { IconChevronLeft, IconChevronRight } from './Icons';
import { Sheet } from './Sheet';

export interface CalendarSheetProps {
  open: boolean;
  /** 当前选中日期 YYYY-MM-DD。 */
  value: string;
  /** 服务端/展示用“今天” YYYY-MM-DD；晚于它的日期不可选。 */
  today: string;
  /** 可选最早日期（含）；未传时默认允许回看到 2020-01-01。 */
  min?: string;
  onSelect: (date: string) => void;
  onClose: () => void;
}

const FALLBACK_MIN = '2020-01-01';
const WEEK_HEAD = ['一', '二', '三', '四', '五', '六', '日'] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function monthStartOf(date: string): string {
  return `${date.slice(0, 4)}-${date.slice(5, 7)}-01`;
}

function metaOf(monthStart: string): { y: number; m: number } {
  return { y: Number(monthStart.slice(0, 4)), m: Number(monthStart.slice(5, 7)) };
}

function addMonths(monthStart: string, delta: number): string {
  const { y, m } = metaOf(monthStart);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-01`;
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** 周一=0 … 周日=6（与表头顺序一致）。 */
function mondayIndex(y: number, m: number, d: number): number {
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export function CalendarSheet({ open, value, today, min, onSelect, onClose }: CalendarSheetProps) {
  const [monthStart, setMonthStart] = useState<string>(() => monthStartOf(value));

  // 每次打开回到当前选中日期所在月份
  useEffect(() => {
    if (open) setMonthStart(monthStartOf(value));
  }, [open, value]);

  const floor = min && min < today ? min : FALLBACK_MIN;
  const floorMonth = monthStartOf(floor);
  const todayMonth = monthStartOf(today);
  const canPrev = monthStart > floorMonth;
  const canNext = monthStart < todayMonth;

  const { y, m } = metaOf(monthStart);

  const cells = useMemo(() => {
    const total = daysInMonth(y, m);
    const lead = mondayIndex(y, m, 1);
    const list: Array<{ kind: 'blank'; key: string } | { kind: 'day'; key: string; date: string; day: number }> = [];
    for (let i = 0; i < lead; i += 1) list.push({ kind: 'blank', key: `b${i}` });
    for (let d = 1; d <= total; d += 1) {
      const date = `${y}-${pad2(m)}-${pad2(d)}`;
      list.push({ kind: 'day', key: date, date, day: d });
    }
    return list;
  }, [y, m]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="选择日期"
      testId="calendar-sheet"
      bodyClassName="sheet-body calendar"
      ariaLabel="选择日期"
    >
      <div className="calendar__head">
        <button
          type="button"
          className="calendar__nav"
          aria-label="上个月"
          data-testid="calendar-prev"
          disabled={!canPrev}
          onClick={() => setMonthStart(addMonths(monthStart, -1))}
        >
          <IconChevronLeft />
        </button>
        <div className="calendar__title" data-testid="calendar-title" aria-live="polite">
          {y}年{m}月
        </div>
        <button
          type="button"
          className="calendar__nav"
          aria-label="下个月"
          data-testid="calendar-next"
          disabled={!canNext}
          onClick={() => setMonthStart(addMonths(monthStart, 1))}
        >
          <IconChevronRight />
        </button>
      </div>

      <div className="calendar__week" aria-hidden="true">
        {WEEK_HEAD.map((w) => (
          <span key={w} className="calendar__week-cell">
            {w}
          </span>
        ))}
      </div>

      <div className="calendar__grid" role="group" aria-label={`${y}年${m}月`}>
        {cells.map((c) => {
          if (c.kind === 'blank') {
            return <span key={c.key} className="calendar__cell calendar__cell--blank" aria-hidden="true" />;
          }
          const disabled = c.date > today || c.date < floor;
          const selected = c.date === value;
          const isToday = c.date === today;
          return (
            <button
              key={c.key}
              type="button"
              className={[
                'calendar__cell',
                'calendar__day',
                selected ? 'calendar__day--selected' : '',
                isToday ? 'calendar__day--today' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              data-testid={`calendar-day-${c.date}`}
              aria-label={formatDateCN(c.date)}
              aria-pressed={selected}
              aria-current={isToday ? 'date' : undefined}
              disabled={disabled}
              onClick={() => onSelect(c.date)}
            >
              {c.day}
            </button>
          );
        })}
      </div>

      <div className="calendar__foot">
        <button
          type="button"
          className="btn btn--soft btn--sm calendar__today"
          data-testid="calendar-today"
          disabled={value === today}
          onClick={() => onSelect(today)}
        >
          回到今天
        </button>
        <p className="calendar__hint">点选日期查看当天记录；未来日期不可选。</p>
      </div>
    </Sheet>
  );
}
