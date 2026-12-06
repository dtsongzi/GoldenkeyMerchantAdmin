import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  HOUR_PX, TIME_W, LANE_W, WEEK_COL_W, WEEK_CN,
  fmt, weekOf, timesOf, toTimeStr, hhmm, snapHour, clamp,
  colorOf, layoutLane, groupLanes, laneOf, laneKeyOf, lanesOfDay,
  timeOverlap, LESSON_STATUS,
} from './utils.ts';

// 课块用 memo 包裹；所有交互走画布层事件委托 + DOM 直接操作，拖拽时零 React 重渲染
const LessonBlock = memo(function LessonBlock({
  lesson, top, height, left, width, color, editable, showStudents, compact, replaced,
  dense, showBadges, checked,
}: any) {
  const [st, en] = timesOf(lesson);
  const students = lesson.students || [];
  const status = LESSON_STATUS.find((s: any) => s.value === lesson.lesson_status);
  // 已打卡课次整体锁定：灰色边框/背景，且不渲染删除按钮与拖拽手柄（内联样式优先于 CSS 类）
  const style = {
    top, height, left: `calc(${left}% + 2px)`, width: `calc(${width}% - 4px)`,
    background: checked ? '#ececec' : color.bg,
    borderColor: checked ? '#a8a8a8' : color.border,
    color: checked ? '#7a7a7a' : color.text,
  };
  return (
    <div
      className={`sc-block${editable && !checked ? ' editable' : ''}${compact ? ' compact' : ''}${dense ? ' dense' : ''}${replaced ? ' sc-replaced' : ''}${checked ? ' sc-checked' : ''}`}
      style={style}
      data-id={lesson.id}
      data-checked={checked ? '1' : undefined}
      title={checked ? `${hhmm(st)}-${hhmm(en)} ${lesson.title || ''}（已打卡，不可修改）` : `${hhmm(st)}-${hhmm(en)} ${lesson.title || ''}`}
    >
      {compact ? (
        <div className="sc-block-compact">
          <b>{hhmm(st)}–{hhmm(en)}</b> {lesson.title || '未命名课程'}
        </div>
      ) : (
        <>
          <div className="sc-block-title">{lesson.title || '未命名课程'}</div>
          <div className="sc-block-line">{lesson.teacher_name || '未指定教师'}{lesson.classroom_name ? ` · ${lesson.classroom_name}` : ''}</div>
          {showStudents && !dense && students.length > 0 && (
            <div className="sc-block-line sc-students">{students.map((s: any) => s.name).join('、')}</div>
          )}
          {!dense && (
            <div className="sc-block-foot">
              <span>{hhmm(st)}–{hhmm(en)}</span>
              <span className="sc-badges">
                {showBadges && lesson.series_id && <i className="sc-badge series" title="循环系列课程">↻</i>}
                {showBadges && status && status.value !== 'normal' && (
                  <i className="sc-badge" style={{ color: status.color }} title={`课程状态：${status.label}`}>{status.label}</i>
                )}
              </span>
            </div>
          )}
        </>
      )}
      {editable && !checked && <i className="sc-block-del" data-action="delete" title="删除本节课程（本次编辑内可用「取消编辑」回滚）">×</i>}
      {editable && !checked && <div className="sc-handle top" data-edge="top" title="拖动调整开始时间" />}
      {editable && !checked && <div className="sc-handle bottom" data-edge="bottom" title="拖动调整结束时间" />}
    </div>
  );
});

export default function ScheduleCanvas({
  days, lessons, allLessons, settings, viewMode, editable, selectedDate, focusTick,
  teachers, classrooms, onBlank, onEdit, onMove, onResize,
  onContext, onSelectDate, scrollRef, onDelete,
  onPreview, onPreviewResize, onPreviewCancel,
  pendingNew, replacedIds, draftDefaults, defaultDurationMin,
}: any) {
  const hourStart = settings.startHour ?? 7;
  const hourEnd = settings.endHour ?? 23;
  // 单击空白新建时的时长来自课程模板预设（默认取课程的单次时长）
  const defaultDurH = Math.max(0.25, Math.min(4, Number(defaultDurationMin) / 60 || 1));
  const gridH = (hourEnd - hourStart) * HOUR_PX;
  const [hover, setHover] = useState<any>(null);
  const hoverRef = useRef<any>(null);
  const dragRef = useRef<any>(null);
  const selRef = useRef<any>(null);
  const suppressClick = useRef(false);
  const panRef = useRef<any>(null);   // 横向拖拽平移：与纵向框选/课块拖动按位移方向互斥

  const lessonsById = useMemo(() => new Map<any, any>(lessons.map((l: any) => [l.id, l])), [lessons]);
  // 教师 / 教室视图：全天统一的资源泳道（每位教师/教室一条，横向并排）
  const globalLanes = useMemo(
    () => groupLanes(lessons, viewMode, teachers, classrooms),
    [lessons, viewMode, teachers, classrooms]
  );
  // 周 / 日视图：同一天有多位教师时按教师拆栏，每位教师一条互不共用的纵向时间线（可在设置里关闭）
  const splitByDay = (viewMode === 'week' || viewMode === 'day') && settings.splitByTeacher !== false;

  // 监听课表可视区宽度，日期列按剩余空间自适应，保证画布横向填满整个区域
  const [viewportW, setViewportW] = useState(0);
  useEffect(() => {
    const sc = scrollRef?.current;
    if (!sc) return;
    const update = () => setViewportW(sc.clientWidth || 0);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(sc);
    return () => ro.disconnect();
  }, [scrollRef]);

  // 横向手势：按住画布左右拖动即平移 scrollLeft；与小程序一致，横滑优先于纵向操作。
  useEffect(() => {
    const move = (ev: any) => {
      const sc = scrollRef?.current;
      const p = panRef.current;
      if (!sc || !p || p.done) return;
      const dx = ev.clientX - p.x, dy = ev.clientY - p.y;
      if (!p.panning) {
        if (Math.abs(dx) <= 12 || Math.abs(dx) <= Math.abs(dy) * 1.2) return;
        p.panning = true;
        suppressClick.current = true;
      }
      sc.scrollLeft = p.scrollLeft - dx;
    };
    const up = () => {
      const p = panRef.current;
      if (!p) return;
      p.done = true;
      if (p.panning) setTimeout(() => { suppressClick.current = false; }, 0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [scrollRef]);

  // 按天组织：每天的泳道（周/日视图按教师拆分，每位教师一条独立时间线）+ 泳道内课块索引
  const dayData = useMemo(() => {
    const m = new Map<string, any>();
    days.forEach((d: any) => {
      const key = fmt(d);
      const rows = lessons.filter((l: any) => l.slot_date === key);
      let lanes: any[] = (splitByDay ? lanesOfDay(rows, viewMode, teachers) : globalLanes) || [];
      // 新建弹窗的草稿若归属当天尚未排课的教师，临时补一条时间线，保证轮廓有落位
      if (splitByDay && pendingNew && pendingNew.date === key) {
        const want = `T${pendingNew.teacher_id ?? 0}`;
        if (!lanes.some((l: any) => l.key === want)) {
          lanes = [
            ...lanes.filter((l: any) => l.key !== 'ALL'),
            {
              key: want, value: pendingNew.teacher_id ?? null, kind: 'teacher',
              label: teachers.find((t: any) => t.id === pendingNew.teacher_id)?.name || '未指定教师',
            },
          ];
        }
      }
      const perLane = new Map<any, any[]>(lanes.map((l: any) => [l.key, []]));
      rows.forEach((l: any) => {
        const lk = splitByDay ? laneKeyOf(l, viewMode) : laneOf(l, viewMode).key;
        if (!perLane.has(lk)) perLane.set(lk, []);
        perLane.get(lk)!.push(l);
      });
      m.set(key, { lanes, perLane });
    });
    return m;
  }, [days, lessons, viewMode, splitByDay, globalLanes, teachers, pendingNew]);

  // 一天最多要拆成几条时间线，决定日期列的最小宽度
  const maxLanes = useMemo(
    () => Math.max(1, ...days.map((d: any) => dayData.get(fmt(d))?.lanes.length || 1)),
    [days, dayData]
  );
  // 连续日期列使用固定宽度，左右滑动量与手指/滚轮位移一一对应，不再按可视列数拉伸
  const baseColW = Math.max(WEEK_COL_W, maxLanes * LANE_W);
  // 左右各一条时间刻度列（右侧可在设置里关掉）；只有日期不足一屏时才均分撑满
  const showRightRuler = settings.showRuler !== false;
  const timeColsW = TIME_W * (showRightRuler ? 2 : 1);
  const fitColW = viewportW > timeColsW && days.length <= 7
    ? Math.floor((viewportW - timeColsW) / Math.max(1, days.length)) : 0;
  const colW = Math.max(baseColW, fitColW);
  const innerW = Math.max(viewportW, timeColsW + days.length * colW);
  const lanesOf = (key: any) => dayData.get(key)?.lanes || [];
  const laneWOf = (key: any) => colW / Math.max(1, lanesOf(key).length);
  // 新建草稿应落到的泳道：周/日视图按教师，教室视图按教室；不拆栏时退回唯一泳道
  const draftLaneKey = pendingNew
    ? (splitByDay || viewMode === 'teacher'
      ? `T${pendingNew.teacher_id ?? 0}` : `R${pendingNew.classroom_id ?? 0}`)
    : null;
  const draftLaneIn = (dayLanes: any) => {
    if (!draftLaneKey) return null;
    if (dayLanes.some((l: any) => l.key === draftLaneKey)) return draftLaneKey;
    return dayLanes.length === 1 ? dayLanes[0].key : null;
  };

  const hourMarks = useMemo(
    () => Array.from({ length: (hourEnd - hourStart) * 2 }, (_: any, i: any) => {
      const h = hourStart + Math.floor(i / 2);
      return { key: i, label: i % 2 ? '30' : `${String(h).padStart(2, '0')}:00`, half: i % 2 === 1, top: i * HOUR_PX / 2 };
    }),
    [hourStart, hourEnd]
  );
  const hourLines = useMemo(
    () => Array.from({ length: hourEnd - hourStart }, (_: any, i: any) => i),
    [hourStart, hourEnd]
  );

  // ---------- hover 浮窗（事件委托，单个浮层） ----------
  const onMouseOver = useCallback((e: any) => {
    const el = e.target.closest?.('.sc-block') as HTMLElement | null;
    if (!el) return;
    if (!el) return;
    const id = Number(el.dataset.id);
    if (hoverRef.current === id) return;
    hoverRef.current = id;
    setHover({ id, x: Math.min(e.clientX + 16, window.innerWidth - 300), y: Math.min(e.clientY + 14, window.innerHeight - 230) });
  }, []);
  const onMouseOut = useCallback((e: any) => {
    const next = e.relatedTarget?.closest?.('.sc-block');
    if (next && Number(next.dataset.id) === hoverRef.current) return;
    hoverRef.current = null;
    setHover(null);
  }, []);

  // ---------- 空白网格：点击 / 拖拽拉区间 ----------
  // 最新改动为准：同教师同时段重叠的旧课在预览期直接从课表移除，取消预览后恢复
  const markPending = (idSet: any) => {
    document.querySelectorAll('.sc-block[data-id]').forEach((el: any) => {
      // 类名需与 LessonBlock 渲染的 sc-replaced 保持一致，拖拽期与弹窗期无缝衔接
      el.classList.toggle('sc-replaced', idSet.has(Number(el.dataset.id)));
    });
  };
  const startBlank = (e: any, date: any, lane: any) => {
    if (!editable || e.button !== 0 || dragRef.current || selRef.current) return;
    if (e.target.closest?.('.sc-block') || e.target.closest?.('.sc-draft-preview')) return;
    e.stopPropagation();
    const laneEl = e.currentTarget;
    const rect = laneEl.getBoundingClientRect();
    const anchor = snapHour(hourStart + (e.clientY - rect.top) / HOUR_PX, settings);
    // 新建课的默认资源：教师 / 教室泳道（周/日视图按教师拆栏）以当前泳道为准，其余取顶部表单默认值
    const teacherLane = lane.kind === 'teacher' || viewMode === 'teacher';
    const resources = {
      teacherId: teacherLane && lane.value != null ? Number(lane.value)
        : (draftDefaults?.teacherId ?? null),
      classroomId: (lane.kind === 'room' || viewMode === 'room') && lane.value != null ? Number(lane.value)
        : (draftDefaults?.classroomId ?? null),
    };
    const pendingInfoFor = (a: any, b: any) => {
      const cand = {
        slot_date: date, start_time: toTimeStr(a), end_time: toTimeStr(b),
        teacher_id: resources.teacherId,
      };
      const pool = allLessons || lessons;
      if (!Array.isArray(pool)) return new Set<any>();
      // 只看同教师且时段重叠的旧课：它们是本次改动要覆盖的对象
      return new Set(pool
        .filter((l: any) => l.slot_date === date
          && String(l.teacher_id) === String(resources.teacherId)
          && timeOverlap(cand, l))
        .map((l: any) => l.id));
    };
    const session = {
      date, lane, laneEl, anchor,
      startX: e.clientX, startY: e.clientY, moved: false, cur: anchor, resources,
    };
    selRef.current = session;
    document.body.style.userSelect = 'none';
    const selEl = laneEl.querySelector('.sc-sel');
    let lastKey = '';
    const show = (a: any, b: any) => {
      selEl.style.display = 'block';
      selEl.style.top = `${(a - hourStart) * HOUR_PX}px`;
      selEl.style.height = `${Math.max(12, (b - a) * HOUR_PX)}px`;
      const key = `${a}-${b}`;
      if (key === lastKey) return;
      lastKey = key;
      const ids = pendingInfoFor(a, b);
      selEl.textContent = `${hhmm(a)} – ${hhmm(b)}${ids.size ? ` · 覆盖 ${ids.size} 节` : ''}`;
      markPending(ids);
    };
    // 初始预览与「单击空白使用模板时长」保持一致，避免预览与最终草稿时长不符
    show(anchor, Math.min(hourEnd, anchor + defaultDurH));

    const move = (ev: any) => {
      const s = selRef.current;
      if (!s) return;
      // 横滑交给画布平移：取消已开始的框选预览，松手也不创建课程
      if (panRef.current?.panning) {
        s.panCancelled = true;
        if (s.moved) {
          s.moved = false;
          const box = s.laneEl.querySelector('.sc-sel');
          if (box) box.style.display = 'none';
          markPending(new Set<any>());
        }
        return;
      }
      const dx = Math.abs(ev.clientX - s.startX), dy = Math.abs(ev.clientY - s.startY);
      if (!s.moved && dx < 4 && dy < 4) return;
      s.moved = true;
      // 每次都取「当前」泳道矩形换算：拖拽期间页面/容器滚动时，缓存下来的 rect.top 会过期，
      // 一旦指针跑到过期的上边界之外，选区顶部就会瞬间跳到课表最上方。
      const r = s.laneEl.getBoundingClientRect();
      const t = snapHour(hourStart + (ev.clientY - r.top) / HOUR_PX, settings);
      s.cur = t;
      show(Math.min(s.anchor, t), Math.max(s.anchor, t, Math.min(s.anchor, t) + 0.5));
    };
    // commit=false（pointercancel）：只清预览，不新建课程
    const finish = (commit: any) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      document.body.style.userSelect = '';
      const s = selRef.current;
      selRef.current = null;
      if (s) s.laneEl.querySelector('.sc-sel').style.display = 'none';
      // 拖拽期的 DOM 标记先清空，随后由主页面的 replacedIds 通过 React 接管隐藏
      markPending(new Set<any>());
      if (!s || !commit || s.panCancelled || panRef.current?.panning) return;
      const v = {
        laneValue: s.lane.value,
        teacherId: resources.teacherId, classroomId: resources.classroomId,
      };
      if (!s.moved) {
        const st = s.anchor;
        onPreview?.({ date: s.date, start: st, end: Math.min(hourEnd, st + defaultDurH), ...v });
      } else {
        const a = Math.min(s.anchor, s.cur), b = Math.max(s.anchor, s.cur, a + 0.5);
        onPreview?.({ date: s.date, start: a, end: Math.min(hourEnd, b), ...v });
      }
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  // ---------- 新建草稿区域：拖上下边缘调整时长，再点一次才弹创建弹窗 ----------
  const startDraftResize = (e: any, edge: any) => {
    if (!editable || !pendingNew || pendingNew.stage !== 'preview') return;
    e.stopPropagation();
    e.preventDefault();
    const laneEl = e.currentTarget.closest('.sc-lane');
    if (!laneEl) return;
    const orig = { start: pendingNew.start, end: pendingNew.end };
    const startY = e.clientY;
    let raf = 0, lastY = startY;
    const move = (ev: any) => {
      lastY = ev.clientY;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const raw = (lastY - startY) / HOUR_PX;
        const d = settings.snap === false ? Math.round(raw * 4) / 4 : Math.round(raw * 2) / 2;
        let st = orig.start, en = orig.end;
        if (edge === 'top') st = clamp(orig.start + d, hourStart, orig.end - 0.5);
        else en = clamp(orig.end + d, orig.start + 0.5, hourEnd);
        onPreviewResize?.({ start: st, end: en });
      });
    };
    const finish = (commit: any) => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      document.body.style.userSelect = '';
      // 拖动结束的 click 不应立刻弹出创建弹窗
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 0);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  // ---------- 拉伸上下边缘 ----------
  const startResize = (e: any, edge: any, lesson: any) => {
    if (!editable || lesson.checked) return; // 已打卡课次禁止改时长
    e.stopPropagation();
    e.preventDefault();
    const el = e.target.closest('.sc-block') as HTMLElement | null;
    if (!el) return;
    const [origStart, origEnd] = timesOf(lesson);
    const s: any = { edge, el, startY: e.clientY, origStart, origEnd };
    dragRef.current = { type: 'resize' };
    document.body.style.userSelect = 'none';
    el.classList.add('sc-resizing');
    // top / height 是 React 渲染出来的内联样式，拖动期间由我们临时改写，
    // 结束时必须还原成「原值」而不是 '' —— 清成 '' 会让块回落到 top:auto，
    // 也就是泳道最上方（用户看到的就是「单元格顶部突然跳到课程表最上方」）。
    const prevTop = el.style.top;
    const prevHeight = el.style.height;
    // 与拖动课块一致：捕获指针，指针移出窗口时不会丢事件、也不会半途卡住
    try { el.setPointerCapture?.(e.pointerId); } catch { /* 部分浏览器不支持 */ }

    let raf = 0, lastY = e.clientY;
    const move = (ev: any) => {
      lastY = ev.clientY;
      if (!Number.isFinite(lastY)) return;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const raw = (lastY - s.startY) / HOUR_PX;
        const d = settings.snap === false ? Math.round(raw * 4) / 4 : Math.round(raw * 2) / 2;
        let st = s.origStart, en = s.origEnd;
        if (s.edge === 'top') st = clamp(s.origStart + d, hourStart, s.origEnd - 0.5);
        else en = clamp(s.origEnd + d, s.origStart + 0.5, hourEnd);
        el.style.top = `${(st - hourStart) * HOUR_PX}px`;
        el.style.height = `${Math.max(12, (en - st) * HOUR_PX)}px`;
        s.nextStart = st; s.nextEnd = en;
      });
    };
    // commit=false（pointercancel）：只回滚样式，不提交时长变更
    const finish = (commit: any) => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      document.body.style.userSelect = '';
      dragRef.current = null;
      el.classList.remove('sc-resizing');
      try { el.releasePointerCapture?.(e.pointerId); } catch { /* 未捕获时忽略 */ }
      const changed = s.nextStart != null && (s.nextStart !== s.origStart || s.nextEnd !== s.origEnd);
      if (!(commit && changed)) {
        // 没有真正改变时长（或手势被打断）：还原到拖动前的内联样式。
        // 注意不能写 ''，否则块会掉到泳道最上方。
        el.style.top = prevTop;
        el.style.height = prevHeight;
        return;
      }
      // 已提交变更：保留拖动结果，等父组件 load() 后用新数据重渲染覆盖，避免闪回旧位置
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 0);
      onResize(lesson, { start_time: toTimeStr(s.nextStart), end_time: toTimeStr(s.nextEnd) });
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  // ---------- 拖动课块：跨日期 / 跨泳道 / 改时间，占位预览 ----------
  const startMove = (e: any, lesson: any) => {
    if (!editable || e.button !== 0 || dragRef.current || selRef.current) return;
    if (lesson.checked) return; // 已打卡课次整体锁定，禁止拖动/改时
    if (e.target.closest?.('[data-action="delete"]')) return;
    if (e.target.dataset?.edge) { startResize(e, e.target.dataset.edge, lesson); return; }
    e.stopPropagation();
    const el = e.target.closest('.sc-block') as HTMLElement | null;
    if (!el) return;
    const [origStart, origEnd] = timesOf(lesson);
    const duration = Math.max(0.5, origEnd - origStart);
    // 抓取点相对课块顶部的小时偏移：拖动时让这一「抓取位置」始终跟着指针，
    // 因此课块不会因为指针在块内偏上/偏下而整块跳动。
    const startLane = el.closest('.sc-lane');
    const startRect = el.getBoundingClientRect();
    const grabOffset = clamp((e.clientY - startRect.top) / HOUR_PX, 0, duration);
    const s: any = {
      el, lesson, startX: e.clientX, startY: e.clientY, origStart, origEnd, duration, grabOffset,
      refLane: startLane,
      origDate: lesson.slot_date, moved: false, target: null, previewEl: null,
    };
    dragRef.current = { type: 'move' };
    document.body.style.userSelect = 'none';
    // 捕获指针：指针移出窗口/划过其它元素时事件仍然回到这个块，不会出现「拖到一半卡住」
    try { el.setPointerCapture?.(e.pointerId); } catch { /* 部分浏览器不支持 */ }

    const hidePreview = () => {
      if (s.previewEl) { s.previewEl.style.display = 'none'; s.previewEl = null; }
    };
    let raf = 0, lastX = e.clientX, lastY = e.clientY;
    const move = (ev: any) => {
      lastX = ev.clientX; lastY = ev.clientY;
      if (!Number.isFinite(lastX) || !Number.isFinite(lastY)) return;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        // 横滑优先：放弃课块拖动，交给画布平移，避免误移动课程
        if (panRef.current?.panning) {
          hidePreview();
          el.style.transform = '';
          el.classList.remove('sc-dragging');
          s.panCancelled = true;
          return;
        }
        const dx = lastX - s.startX, dy = lastY - s.startY;
        if (!s.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        if (!s.moved) { s.moved = true; el.classList.add('sc-dragging'); }
        const laneEl = (document.elementFromPoint(lastX, lastY)?.closest?.('.sc-lane') as HTMLElement | null) || null;
        if (laneEl) s.refLane = laneEl;
        // 时间用「指针相对当前泳道的绝对位置」换算，
        // 拖拽中页面/容器滚动时 rect 会跟着变，坐标始终正确，不会累积漂移。
        const rect = (s.refLane || startLane).getBoundingClientRect();
        const pointerHour = hourStart + (lastY - rect.top) / HOUR_PX - s.grabOffset;
        const st = clamp(snapHour(pointerHour, settings), hourStart, hourEnd - duration);
        const en = st + duration;
        // 关键：浮起块的纵向位移跟着「吸附并夹紧后的时间」走，而不是原始 dy。
        // 否则向上拖过第一小时（或指针越出窗口）时块会跟着手指飞出课表、被容器裁掉，
        // 松手又按夹紧值画回 07:00——看起来就是「单元格顶部突然跳到课表最上方」。
        el.style.transform = `translate(${dx}px, ${(st - s.origStart) * HOUR_PX}px)`;
        const targetDate = laneEl?.dataset.date || s.origDate;
        const targetKind = laneEl?.dataset.kind || '';
        const targetValue = laneEl?.dataset.value === '' || laneEl?.dataset.value == null
          ? null : Number(laneEl.dataset.value);
        // 落到别人的教师泳道 = 改归属教师；落到教室泳道 = 换教室
        const isTeacherLane = targetKind === 'teacher' || viewMode === 'teacher';
        const isRoomLane = targetKind === 'room' || viewMode === 'room';
        s.target = {
          date: targetDate, value: targetValue,
          start: st, end: en, laneEl,
          teacher_id: isTeacherLane ? targetValue : lesson.teacher_id,
          classroom_id: isRoomLane ? targetValue : lesson.classroom_id,
        };
        hidePreview();
        if (laneEl) {
          const pv = laneEl.querySelector('.sc-drop-preview') as HTMLElement | null;
          if (pv) {
            pv.style.display = 'block';
            pv.style.top = `${(st - hourStart) * HOUR_PX}px`;
            pv.style.height = `${Math.max(12, duration * HOUR_PX)}px`;
            pv.textContent = '';
            s.previewEl = pv;
          }
        }
      });
    };
    // commit=false 用于 pointercancel（手势被系统/浏览器打断）：只回滚，不落位，避免「莫名其妙移动了」
    const finish = (commit: any) => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      document.body.style.userSelect = '';
      dragRef.current = null;
      hidePreview();
      el.classList.remove('sc-dragging');
      el.style.transform = '';
      try { el.releasePointerCapture?.(e.pointerId); } catch { /* 未捕获时忽略 */ }
      if (!commit || !s.moved || s.panCancelled || panRef.current?.panning) return;
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 0);
      const t = s.target;
      if (!t) return;
      const patch: any = {
        slot_date: t.date, start_time: toTimeStr(t.start), end_time: toTimeStr(t.end),
      };
      if (t.teacher_id !== lesson.teacher_id) patch.teacher_id = t.teacher_id;
      if (t.classroom_id !== lesson.classroom_id) patch.classroom_id = t.classroom_id;
      const changed = patch.slot_date !== s.origDate
        || Math.abs(t.start - s.origStart) > 0.001
        || patch.teacher_id !== undefined || patch.classroom_id !== undefined;
      if (changed) {
        onMove(lesson, patch, {
          slot_date: patch.slot_date, start_time: patch.start_time, end_time: patch.end_time,
          teacher_id: patch.teacher_id ?? lesson.teacher_id,
          classroom_id: patch.classroom_id ?? lesson.classroom_id,
        });
      }
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  // 选中日期变化时把该列定位到可视区（表头点击 / 日期选择器跳转）。
  // 整学期铺开后首次定位可能跨越几十列，长距离直接跳转；短距离保留平滑过渡。
  useEffect(() => {
    const sc = scrollRef?.current;
    if (!sc || !selectedDate) return;
    const el = sc.querySelector(`.sc-day-head[data-date="${selectedDate}"]`);
    if (!el) return;
    const left = Math.max(0, el.offsetLeft - TIME_W);
    // 右侧时间刻度列固定占位，判断可见范围时把它扣掉
    if (left < sc.scrollLeft || left + colW > sc.scrollLeft + sc.clientWidth - TIME_W) {
      if (Math.abs(left - sc.scrollLeft) > sc.clientWidth * 1.5) sc.scrollLeft = left;
      else sc.scrollTo({ left, behavior: 'smooth' });
    }
  }, [selectedDate, focusTick, colW, days.length, scrollRef]);

  const onScroll = (e: any) => {
    const el = e.currentTarget;
    // 整学期已一次性铺开，滚动时无需再加载更多日期
    if (el.scrollWidth <= el.clientWidth + 8) return;
  };

  const hoverLesson = hover ? lessonsById.get(hover.id) : null;

  return (
    <div className={`sc-scroll${editable ? '' : ' readonly'}`} ref={scrollRef}
      onPointerDown={(e: any) => {
        if (e.button !== 0 || e.target.closest?.('button, input, select, textarea, .sc-ctx-menu')) return;
        const sc = scrollRef?.current;
        if (!sc) return;
        panRef.current = { x: e.clientX, y: e.clientY, scrollLeft: sc.scrollLeft, panning: false, done: false };
      }}
      onScroll={onScroll} onMouseOver={onMouseOver} onMouseOut={onMouseOut}>
      <div className="sc-inner" style={{ width: innerW }}>
        {/* 表头 */}
        <div className="sc-head">
          <div className="sc-time-head">时间</div>
          {days.map((d: any, di: any) => {
            const key = fmt(d);
            const dayLanes = lanesOf(key);
            return (
              <div key={key} className={`sc-day-head${key === selectedDate ? ' sel' : ''}${di === days.length - 1 ? ' last' : ''}`}
                data-date={key} style={{ width: colW, flexGrow: 1 }}
                onClick={() => { if (!suppressClick.current) onSelectDate(key); }}>
                <div className="sc-day-title">
                  <b>{d.getMonth() + 1}/{d.getDate()}</b>
                  <span>周{WEEK_CN[d.getDay()]}</span>
                  {key === fmt(new Date()) && <i className="sc-today">今</i>}
                </div>
                {dayLanes.length > 1 && (
                  <div className="sc-lane-heads">
                    {dayLanes.map((l: any) => (
                      <div key={l.key} style={{ width: laneWOf(key) }} title={l.label}>{l.label}</div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {showRightRuler && <div className="sc-time-head right">时间</div>}
        </div>

        {/* 主体：课块交互统一走事件委托，块本身保持纯展示（便于 memo 与拖拽性能） */}
        <div className="sc-body" style={{ height: gridH }}
          onPointerDownCapture={(e: any) => {
            if (!editable || e.button !== 0) return;
            if (e.target.closest?.('[data-action="delete"]')) return; // 点右上角删除不进入拖拽
            const el = e.target.closest?.('.sc-block') as HTMLElement | null;
            if (!el) return;
            if (!el) return;
            const lesson = lessonsById.get(Number(el.dataset.id));
            if (lesson) startMove(e, lesson);
          }}
          onClick={(e: any) => {
            if (suppressClick.current) return;
            const el = e.target.closest?.('.sc-block') as HTMLElement | null;
            if (!el) return;
            if (!el) return;
            const lesson = lessonsById.get(Number(el.dataset.id));
            if (!lesson) return;
            // 右上角 ×：仅编辑态且未打卡可删除（只读态/已打卡本来也不渲染删除按钮）
            if (e.target.closest?.('[data-action="delete"]')) {
              if (editable && !lesson.checked) onDelete?.(lesson);
              return;
            }
            // 只读态 / 已打卡点击都弹出详情框（由 openEdit 决定是「详情」还是「编辑」）
            onEdit(lesson);
          }}
          onDoubleClick={(e: any) => {
            if (!editable || e.target.closest?.('[data-action="delete"]')) return;
            const el = e.target.closest?.('.sc-block') as HTMLElement | null;
            if (!el) return;
            if (!el) return;
            const lesson = lessonsById.get(Number(el.dataset.id));
            if (lesson) onEdit(lesson);
          }}
          onContextMenu={(e: any) => {
            if (!editable) return;
            const el = e.target.closest?.('.sc-block') as HTMLElement | null;
            if (!el) return;
            if (!el) return;
            e.preventDefault();
            const lesson = lessonsById.get(Number(el.dataset.id));
            if (lesson) onContext(lesson, e.clientX, e.clientY);
          }}>
          <div className="sc-time-col" style={{ height: gridH }}>
            {hourMarks.map((m: any) => (
              <div key={m.key} className={`sc-time-mark${m.half ? ' half' : ''}`} style={{ height: HOUR_PX / 2 }}>
                {m.label}
              </div>
            ))}
          </div>
          {days.map((d: any, di: any) => {
            const key = fmt(d);
            const { lanes: dayLanes, perLane } = dayData.get(key) || { lanes: [], perLane: new Map<string, any>() };
            const lw = laneWOf(key);
            return (
              <div key={key} className={`sc-day-col${key === selectedDate ? ' sel' : ''}${di === days.length - 1 ? ' last' : ''}`}
                style={{ width: colW, height: gridH, flexGrow: 1 }}>
                <div className="sc-lanes">
                  {dayLanes.map((lane: any) => {
                    const blocks = perLane.get(lane.key) || [];
                    const layout = layoutLane(blocks);
                    const draftHere = !!pendingNew && key === pendingNew.date && lane.key === draftLaneIn(dayLanes);
                    const previewHere = draftHere && pendingNew.stage === 'preview';
                    const modalHere = draftHere && pendingNew.stage === 'modal';
                    return (
                      <div key={lane.key} className="sc-lane" style={{
                        width: lw,
                        // 教师泳道用该教师的主题色淡淡铺底，一眼能看出每段属于哪位教师
                        background: lane.kind === 'teacher' ? `${colorOf(lane.value).bg}2e` : undefined,
                      }}
                        data-date={key} data-lane={lane.key} data-kind={lane.kind || ''} data-value={lane.value ?? ''}
                        onPointerDown={(e: any) => startBlank(e, key, lane)}>
                        {/* 每条泳道自带一套刻度线 = 一位教师独立的时间线 */}
                        {hourLines.map((i: any) => (
                          <div key={`h${i}`}>
                            <div className="sc-hour-line" style={{ top: i * HOUR_PX }} />
                            <div className="sc-half-line" style={{ top: i * HOUR_PX + HOUR_PX / 2 }} />
                          </div>
                        ))}
                        <div className="sc-sel" />
                        <div className="sc-drop-preview" />
                        {blocks.map((b: any) => {
                          const [st, en] = timesOf(b);
                          const pos = layout.get(b.id) || { left: 0, width: 100 };
                          return (
                            <LessonBlock key={b.id} lesson={b}
                              top={(st - hourStart) * HOUR_PX}
                              height={Math.max(18, (en - st) * HOUR_PX)}
                              left={pos.left} width={pos.width}
                              color={colorOf(b.teacher_id)} editable={editable}
                              showStudents={settings.showStudents}
                              showBadges={settings.showBadges !== false}
                              dense={!!settings.dense}
                              compact={(en - st) * HOUR_PX < 44}
                              replaced={replacedIds?.has(b.id)}
                              checked={!!b.checked} />
                          );
                        })}
                        {previewHere && (
                          <div className="sc-draft-preview"
                            style={{
                              top: (pendingNew.start - hourStart) * HOUR_PX,
                              height: Math.max(24, (pendingNew.end - pendingNew.start) * HOUR_PX),
                            }}
                            onPointerDown={(e: any) => e.stopPropagation()}
                            onClick={(e: any) => {
                              e.stopPropagation();
                              if (suppressClick.current) return;
                              onBlank?.({
                                date: pendingNew.date, start: pendingNew.start, end: pendingNew.end,
                                teacherId: pendingNew.teacher_id, classroomId: pendingNew.classroom_id,
                              });
                            }}
                            title="点击创建课程；拖动上下边缘调整时间">
                            <div className="sc-draft-handle top" data-edge="top"
                              onPointerDown={(e: any) => startDraftResize(e, 'top')} title="拖动调整开始时间" />
                            <div className="sc-draft-plus">+</div>
                            <span className="sc-draft-range">{hhmm(pendingNew.start)} – {hhmm(pendingNew.end)}</span>
                            {pendingNew.replaceIds?.length > 0 &&
                              <em className="sc-draft-replace">覆盖 {pendingNew.replaceIds.length} 节</em>}
                            <button type="button" className="sc-draft-close" title="取消"
                              onClick={(e: any) => { e.stopPropagation(); onPreviewCancel?.(); }}>×</button>
                            <div className="sc-draft-handle bottom" data-edge="bottom"
                              onPointerDown={(e: any) => startDraftResize(e, 'bottom')} title="拖动调整结束时间" />
                          </div>
                        )}
                        {modalHere && (
                          <div className="sc-draft-outline"
                            style={{
                              top: (pendingNew.start - hourStart) * HOUR_PX,
                              height: Math.max(20, (pendingNew.end - pendingNew.start) * HOUR_PX),
                            }}>
                            <b>{hhmm(pendingNew.start)} – {hhmm(pendingNew.end)}</b>
                            <span>待创建课程</span>
                            {pendingNew.replaceIds?.length > 0 &&
                              <em>保存后覆盖 {pendingNew.replaceIds.length} 节</em>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {/* 右侧时间刻度：与左侧对称，横向滚动时固定在区域最右边（可在设置里关闭） */}
          {showRightRuler && (
            <div className="sc-time-col right" style={{ height: gridH }}>
              {hourMarks.map((m: any) => (
                <div key={m.key} className={`sc-time-mark${m.half ? ' half' : ''}`} style={{ height: HOUR_PX / 2 }}>
                  {m.label}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 课块 hover 浮窗：独立浮层，不受滚动容器裁剪 */}
      {hoverLesson && hover && (
        <div className="sc-hover-float" style={{ left: hover.x, top: hover.y }}>
          <div className="sc-hover-title">{hoverLesson.title || '未命名课程'}</div>
          <div className="sc-hover-row"><span>时间</span>{hoverLesson.slot_date} {weekOf(hoverLesson.slot_date)} {String(hoverLesson.start_time).slice(0, 5)}–{String(hoverLesson.end_time).slice(0, 5)}</div>
          <div className="sc-hover-row"><span>教师</span>{hoverLesson.teacher_name || '未指定'}</div>
          <div className="sc-hover-row"><span>教室</span>{hoverLesson.classroom_name || '未指定'}</div>
          <div className="sc-hover-row"><span>学生</span>{(hoverLesson.students || []).length ? hoverLesson.students.map((s: any) => s.name).join('、') : '未安排'}</div>
          <div className="sc-hover-row"><span>状态</span>{LESSON_STATUS.find((s: any) => s.value === hoverLesson.lesson_status)?.label || '正常'}{hoverLesson.series_id ? ' · 循环系列' : ' · 单次课'}</div>
          {hoverLesson.remark && <div className="sc-hover-row"><span>备注</span>{hoverLesson.remark}</div>}
          {editable && <div className="sc-hover-tip">单击编辑 · 拖动移动 · 拖上下边缘改时长 · 右键更多</div>}
        </div>
      )}
    </div>
  );
}
