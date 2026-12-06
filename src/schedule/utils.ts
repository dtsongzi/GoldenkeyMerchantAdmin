// 排课管理：常量、时间工具、布局与配色
import type { AnyRecord, Lesson, ScheduleSettings } from '../types.ts';

export type Lane = { key: string; value: number | string | null; label: string; kind?: string };
type TimeRange = { start_time: unknown; end_time: unknown };
type Color = { bg: string; border: string; text: string };

export const HOUR_PX = 72;              // 每小时高度，半小时刻度 36px；拉大纵向间距给课程信息留空间
export const SNAP_HOUR = 0.5;           // 30 分钟网格
export const TIME_W = 62;
export const LANE_W = 108;
export const WEEK_COL_W = 176;

// 时间轴固定 7:00–23:00，不再提供每日起止时间设置
export const DEFAULT_SETTINGS: ScheduleSettings = {
  startHour: 7,
  endHour: 23,
  snap: true,
  showStudents: true,
  // 布局类
  splitByTeacher: true,   // 周/日视图：同一天多个教师时按教师拆分独立时间线
  showRuler: true,        // 右侧第二条时间刻度
  dense: false,           // 紧凑课块：隐藏学生名单与底部时间行
  // 显示类
  showBadges: true,       // 循环系列 / 课程状态标记
};

export const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];

export const LESSON_STATUS = [
  { value: 'normal', label: '正常', color: '#6f8f7d' },
  { value: 'leave', label: '请假', color: '#c99a5b' },
  { value: 'suspended', label: '停课', color: '#b06a66' },
];

// 课程重复规则：创建后按当前学期范围向后顺延（往前的日期不碰）
export const REPEAT_OPTIONS = [
  { value: 'none', label: '不重复' },
  { value: 'daily', label: '每天重复' },
  { value: 'weekly', label: '每周重复' },
  { value: 'monthly', label: '每月重复' },
];
export const repeatLabel = (v: unknown): string => REPEAT_OPTIONS.find((o) => o.value === v)?.label || '不重复';

// 柔和低饱和莫兰迪色系，按教师稳定分配
export const PALETTE: Color[] = [
  { bg: '#e9e3d7', border: '#cbbfa5', text: '#5b5240' },
  { bg: '#dfe8e3', border: '#aec6bb', text: '#3f5c51' },
  { bg: '#e7e0e9', border: '#c4b4cc', text: '#5b4d64' },
  { bg: '#ece1dc', border: '#d0b5ab', text: '#6b5047' },
  { bg: '#dfe6ee', border: '#b1c2d3', text: '#465970' },
  { bg: '#e8e7d9', border: '#c6c3a1', text: '#59583b' },
  { bg: '#e6e2dc', border: '#c5bbab', text: '#594f43' },
  { bg: '#dfe9e9', border: '#aec7c7', text: '#3f5c5c' },
];
export const colorOf = (teacherId: unknown): Color =>
  PALETTE[Math.abs(Number(teacherId) || 0) % PALETTE.length] ?? PALETTE[0]!;

// ---------- 日期 ----------
export function fmt(d: Date): string {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function parseLocal(s: string): Date { return new Date(`${s}T00:00:00`); }
export function addDays(d: Date, n: number): Date { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export function weekOf(dateStr: string): string { return `周${WEEK_CN[parseLocal(dateStr).getDay()]}`; }

// ---------- 时间 ----------
export function parseTime(t: unknown): number {
  if (typeof t === 'number') return t;
  const [h, m] = String(t || '0:0').split(':').map(Number);
  return (h || 0) + (m || 0) / 60;
}
export function toTimeStr(v: number): string {
  const h = Math.floor(v), m = Math.round((v - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
}
export function hhmm(v: number): string { return toTimeStr(v).slice(0, 5); }
export function timesOf(l: TimeRange): [number, number] { return [parseTime(l.start_time), parseTime(l.end_time)]; }
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export function snapHour(v: number, settings?: Partial<ScheduleSettings> | null): number {
  const raw = settings?.snap === false ? Math.round(v * 4) / 4 : Math.round(v / SNAP_HOUR) * SNAP_HOUR;
  return clamp(raw, settings?.startHour ?? 7, settings?.endHour ?? 23);
}
// 时段是否重叠（用于「最新改动覆盖同教师旧课」）
export function timeOverlap(a: TimeRange, b: TimeRange): boolean {
  const [as, ae] = timesOf(a), [bs, be] = timesOf(b);
  return as < be && bs < ae;
}

// ---------- 布局 ----------
// 同一泳道内重叠的课块左右并排：按区间分配列，列数 = 最大同时重叠数。
// 不重叠的课块独占整列宽度，避免文字被无谓挤压。
export function layoutLane(blocks: Lesson[]): Map<number, { left: number; width: number; n: number }> {
  const sorted = [...blocks].sort((a, b) => timesOf(a)[0] - timesOf(b)[0] || a.id - b.id);
  const colEnds: number[] = [];
  const assigned = new Map<number, number>();
  sorted.forEach((b) => {
    const [s, e] = timesOf(b);
    let col = colEnds.findIndex((end) => end <= s);
    if (col === -1) { col = colEnds.length; colEnds.push(e); }
    else colEnds[col] = e;
    assigned.set(b.id, col);
  });
  const n = Math.max(1, colEnds.length);
  const out = new Map<number, { left: number; width: number; n: number }>();
  assigned.forEach((col, id) => out.set(id, { left: (col / n) * 100, width: 100 / n, n }));
  return out;
}

export function laneOf(lesson: AnyRecord, viewMode: string): Lane {
  if (viewMode === 'teacher') return { key: `T${lesson.teacher_id ?? 0}`, value: lesson.teacher_id, label: lesson.teacher_name || '未指定教师' };
  if (viewMode === 'room') return { key: `R${lesson.classroom_id ?? 0}`, value: lesson.classroom_id, label: lesson.classroom_name || '未指定教室' };
  return { key: 'ALL', value: null, label: '' };
}

// 周 / 日视图：同一天有多位教师时，按教师拆成互不共用的纵向时间线。
// 这样每位教师的课只落在自己的竖条里，任何时候都不会和别人的课左右挤在一起。
// 教师 / 教室视图返回 null，表示沿用全天统一的资源泳道（groupLanes）。
export function lanesOfDay(dayLessons: AnyRecord[], viewMode: string, teachers: AnyRecord[] = []): Lane[] | null {
  if (viewMode === 'teacher' || viewMode === 'room') return null;
  const ids = [...new Set(dayLessons.map((l) => l.teacher_id ?? 0))];
  if (!ids.length) return [{ key: 'ALL', value: null, label: '', kind: 'all' }];
  const order = new Map<unknown, number>(teachers.map((t, i) => [t.id, i]));
  return ids
    .map((id) => ({
      key: `T${id}`, value: id || null, kind: 'teacher',
      label: teachers.find((t) => t.id === id)?.name || '未指定教师',
    }))
    .sort((a, b) => ((order.get(a.value) ?? 999) - (order.get(b.value) ?? 999))
      || String(a.label).localeCompare(String(b.label), 'zh-CN'));
}

// 某节课程应落到的泳道 key（周/日视图按教师，教师/教室视图按资源）
export function laneKeyOf(lesson: AnyRecord, viewMode: string): string {
  if (viewMode === 'room') return `R${lesson.classroom_id ?? 0}`;
  return `T${lesson.teacher_id ?? 0}`;
}

export function groupLanes(lessons: AnyRecord[], viewMode: string, teachers: AnyRecord[], classrooms: AnyRecord[]): Lane[] {
  if (viewMode === 'week' || viewMode === 'day') {
    return [{ key: 'ALL', value: null, label: '', kind: 'all' }];
  }
  const map = new Map<string, Lane>();
  const list = viewMode === 'teacher' ? teachers : classrooms;
  list.forEach((r) => map.set(viewMode === 'teacher' ? `T${r.id}` : `R${r.id}`, {
    key: viewMode === 'teacher' ? `T${r.id}` : `R${r.id}`, value: r.id, label: r.name,
    kind: viewMode === 'teacher' ? 'teacher' : 'room',
  }));
  lessons.forEach((l) => {
    const { key, value, label } = laneOf(l, viewMode);
    if (!map.has(key)) {
      map.set(key, { key, value, label: label || '未指定', kind: viewMode === 'teacher' ? 'teacher' : 'room' });
    }
  });
  return [...map.values()].sort((a, b) => String(a.key).localeCompare(String(b.key)));
}
