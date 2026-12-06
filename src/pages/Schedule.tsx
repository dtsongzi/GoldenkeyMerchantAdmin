import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button, Select, Space, Tag, Typography, Modal, Input, InputNumber,
  DatePicker, Segmented, Switch, App as AntApp, Tooltip,
} from 'antd';
import {
  LeftOutlined, RightOutlined, EditOutlined, CheckOutlined, CloseOutlined,
  DownloadOutlined, PrinterOutlined, SettingOutlined, SaveOutlined, ReloadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, currentUser } from '../api.ts';
import {
  DEFAULT_SETTINGS, REPEAT_OPTIONS, repeatLabel,
  fmt, addDays, parseLocal, toTimeStr, timeOverlap,
} from '../schedule/utils.ts';
import ScheduleCanvas from '../schedule/ScheduleCanvas.tsx';
import LessonModal from '../schedule/LessonModal.tsx';
import type { AnyRecord, User } from '../types.ts';
import '../schedule/schedule.css';

const SETTINGS_KEY = 'gk_schedule_settings';
const loadSettings = () => {
  // 时间范围固定 7:00–23:00，忽略本机历史设置
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'), startHour: 7, endHour: 23 }; }
  catch { return { ...DEFAULT_SETTINGS }; }
};

// 本地快照：以「学期」为单位存浏览器（小程序端对应 wx storage），按教师隔离。
// 每个学期最多存 3 份，最新的排最前；存的是编辑会话快照（整批 lessons + 模板），
// 载入时暂时覆盖课表，点「完成编辑」才写库。
const SNAPSHOT_KEY_PREFIX = 'gk_schedule_snapshot_';
const SNAPSHOT_LIMIT = 3;
const snapshotKeyOf = (semesterId: any, teacherId: any) => `${SNAPSHOT_KEY_PREFIX}${semesterId || 0}_${teacherId || 0}`;
// 一键重置要扫掉全部本地快照，不能只清当前学期+教师的那个 key
const clearAllScheduleSnapshots = () => {
  try {
    Object.keys(localStorage).forEach((k: any) => {
      if (k.startsWith(SNAPSHOT_KEY_PREFIX)) {
        localStorage.removeItem(k);
      }
    });
  } catch { /* 隐私模式下 localStorage 不可用，忽略 */ }
};
const readSnapshots = (key: any) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const d = JSON.parse(raw);
    if (Array.isArray(d)) {
      return d.filter((x: any) => x && Array.isArray(x.lessons))
        .map((x: any, i: any) => ({ ...x, id: x.id || `snap-${i}` }))
        .slice(0, SNAPSHOT_LIMIT);
    }
    return [];
  } catch { return []; }
};
const mondayOf = (d: any) => addDays(d, -((d.getDay() + 6) % 7));

export default function Schedule({ user }: { user?: User | null }) {
  const { message, modal } = AntApp.useApp();
  // fail-closed：取不到角色时按最小权限 teacher 处理，不再误显示管理员界面
  const role = user?.role || currentUser()?.role || 'teacher';
  const isAdmin = role === 'admin';
  const myTeacherId = user?.teacherId || currentUser()?.teacherId;
  // 管理员只能查看教师课表，不能代教师排课；所有编辑入口对管理员关闭
  const canEdit = role === 'teacher';

  const today = new Date();
  const [settings, setSettings] = useState(loadSettings);
  const [viewMode, setViewMode] = useState('week');
  const [editing, setEditing] = useState(false);
  const [selectedDate, setSelectedDate] = useState(fmt(today));
  // 定位请求计数：DatePicker 点「今天」等场景下 selectedDate 可能已是同一天，
  // 单靠值变化不会触发画布重新定位；递增此计数强制画布把该列滚入可视区。
  const [focusTick, setFocusTick] = useState(0);

  const [teachers, setTeachers] = useState<any[]>([]);
  const [classrooms, setClassrooms] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [lessons, setLessons] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [filter, setFilter] = useState({ teacherId: undefined, classroomId: undefined, studentId: undefined });
  // 学期：排课必须落在单个学期范围内，不得跨学期
  const [semesters, setSemesters] = useState<any[]>([]);
  const [activeSemesterId, setActiveSemesterId] = useState<any>(undefined);
  const activeSem = useMemo(
    () => semesters.find((s: any) => String(s.id) === String(activeSemesterId)),
    [semesters, activeSemesterId]
  );
  // 编辑态的课程模板预设：点击课表新建时预填，重复规则用于自动向后排课
  const [template, setTemplate] = useState({
    teacherId: undefined, courseId: undefined, classroomId: undefined,
    durationMin: 0, repeat: 'none', remark: '',
  });
  const clampToSem = (s: any) => {
    if (!activeSem || !s) return s;
    return s < activeSem.start_date ? activeSem.start_date : (s > activeSem.end_date ? activeSem.end_date : s);
  };
  // 课表窗口起点：周视图定位到所在周周一，再把整周夹在学期范围内。
  // 学期开头/结尾那几天若不足一整周，就从学期边界起往后/往前铺满一周，
  // 避免跨界的日期列被过滤后「只剩一两天」。
  const weekStartFor = (dateStr: any, mode: any) => {
    const d = parseLocal(dateStr);
    if (mode === 'day') return fmt(d);
    const count = 7;
    const monday = mondayOf(d);
    if (!activeSem) return fmt(monday);
    const weekEnd = addDays(monday, count - 1);
    if (fmt(monday) < activeSem.start_date) {
      // 所在周横跨学期开始日：从学期第一天起铺满一周
      return fmt(parseLocal(activeSem.start_date));
    }
    if (fmt(weekEnd) > activeSem.end_date) {
      // 所在周横跨学期结束日：往前倒推，让最后一天正好是学期结束日
      return fmt(addDays(parseLocal(activeSem.end_date), -(count - 1)));
    }
    return fmt(monday);
  };
  const [editor, setEditor] = useState<any>(null);
  const [editorKey, setEditorKey] = useState(0);
  // 本地快照列表：切学期/加载后检测当前学期已存的快照，供顶部提示条与列表弹窗使用
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [snapshotListOpen, setSnapshotListOpen] = useState(false);
  // 拖拽新建的改动预览：弹窗期间在画布上画轮廓；被覆盖的旧课直接从课表移除
  const [pendingNew, setPendingNew] = useState<any>(null);
  const [settingsModal, setSettingsModal] = useState(false);
  // 一键重置：本学期 / 自定义日期范围，确认后直接写库并退出编辑
  const [resetModal, setResetModal] = useState(false);
  const [resetMode, setResetMode] = useState('semester');
  const [resetRange, setResetRange] = useState<any>(null);
  const [ctx, setCtx] = useState<any>(null);
  // 本次编辑会话：进入编辑时存一份快照，取消编辑可整体回滚
  const [changes, setChanges] = useState(0);

  const scrollRef = useRef<any>(null);
  const sessionRef = useRef<any>(null);
  const lessonsRef = useRef<any[]>([]);
  lessonsRef.current = lessons;
  // 并发请求序号：切换学期/日期时旧请求可能更晚返回，只允许最后一次请求写 state，
  // 否则慢的旧请求会把新学期的课表覆盖掉。
  const loadSeqRef = useRef(0);

  // 与小程序对齐：当前学期的日期连续铺开，表头与主体在同一个滚动容器里左右自由滑动。
  // 不再固定展示一周；切换日期只负责把对应列滚入可视区。
  // 无学期时才需要按选中日期算一周锚点；有学期时锚点为 null（引用稳定），
  // 避免每点一次日期都把整学期几百列重算一遍。
  const fallbackAnchor = useMemo(
    () => (activeSem ? null : parseLocal(weekStartFor(clampToSem(selectedDate), viewMode))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeSem, selectedDate, viewMode]
  );
  const days = useMemo(() => {
    if (fallbackAnchor) {
      return Array.from({ length: 7 }, (_: any, i: any) => addDays(fallbackAnchor, i));
    }
    if (!activeSem) return [];
    const start = parseLocal(activeSem.start_date);
    const end = parseLocal(activeSem.end_date);
    const count = Math.min(400, Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1));
    return Array.from({ length: count }, (_: any, i: any) => addDays(start, i));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSem?.id, activeSem?.start_date, activeSem?.end_date, fallbackAnchor]);
  const rangeFrom = fmt(days[0] ?? new Date());
  const rangeTo = fmt(days[days.length - 1] ?? days[0] ?? new Date());

  // ---------- 数据 ----------
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      // 快照载入后，视图数据以快照为准（快照尚未写库，服务端拉不到）。
      // 快照覆盖整个学期，这里按当前窗口过滤即可，切周/切视图都不会丢重复课程。
      const snap = sessionRef.current?.snapshotLoaded ? sessionRef.current.snapshotData : null;
      const rows = snap
        ? snap.filter((l: any) => l.slot_date >= rangeFrom && l.slot_date <= rangeTo)
        : await api.lessons({ from: rangeFrom, to: rangeTo, teacherId: isAdmin ? undefined : myTeacherId });
      if (seq !== loadSeqRef.current) return rows || []; // 已被更新的请求取代，丢弃旧结果
      setLessons(rows || []);
      return rows || [];
    } catch (e: any) {
      if (seq !== loadSeqRef.current) return [];
      message.error('课表加载失败：' + e.message);
      setLessons([]);
      return [];
    } finally { if (seq === loadSeqRef.current) setLoading(false); }
  }, [rangeFrom, rangeTo, message, isAdmin, myTeacherId]);

  useEffect(() => { api.teachers().then(setTeachers).catch(() => {}); }, []);
  useEffect(() => { api.classrooms().then(setClassrooms).catch(() => {}); }, []);
  // 学期：用公开接口（教师账号也能读取学期）；管理员接口 /admin/semesters 仅管理员可用，
  // 教师调用会拿到 403 并在页面上误显示「请先创建学期」。
  useEffect(() => {
    api.publicSemesters().then((rows: any) => {
      const enabled = (rows || []).filter((s: any) => s.status === 1);
      setSemesters(enabled);
      const cur = enabled.find((s: any) => s.is_current === 1);
      if (cur) setActiveSemesterId((prev: any) => prev || cur.id);
    }).catch(() => setSemesters([]));
  }, []);
  useEffect(() => {
    const p = isAdmin ? api.listCourses() : api.teacherCourses();
    p.then((rows: any) => setCourses((rows || []).filter((c: any) => c.status === 1))).catch(() => setCourses([]));
  }, [isAdmin]);
  useEffect(() => {
    const p = isAdmin ? api.listMembers() : api.teacherStudents();
    p.then((rows: any) => setMembers(rows || [])).catch(() => setMembers([]));
  }, [isAdmin]);
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [rangeFrom, rangeTo]);

  // 模板默认值：教师账号固定本人，管理员取第一位；课程/教室取第一项；课程时长取所选课程的「单次时长」
  useEffect(() => {
    setTemplate((t: any) => {
      const courseId = t.courseId || courses[0]?.id || undefined;
      const course = courses.find((c: any) => c.id === courseId);
      return {
        ...t,
        teacherId: t.teacherId || (isAdmin ? teachers[0]?.id : myTeacherId) || undefined,
        courseId,
        durationMin: Number(t.durationMin) || Number(course?.duration_min) || 60,
        classroomId: t.classroomId || classrooms[0]?.id || undefined,
      };
    });
  }, [teachers, courses, classrooms, isAdmin, myTeacherId]);

  // 切换学期：日期锚点收敛到新学期；若正在编辑则先退出（避免跨学期遗留快照）
  useEffect(() => {
    if (!activeSem) return;
    if (sessionRef.current) {
      sessionRef.current = null;
      setChanges(0);
      setEditing(false);
      setPendingNew(null);
      setEditor(null);
      setCtx(null);
      message.info('已切换学期，编辑模式已退出');
    }
    setSelectedDate((prev: any) => clampToSem(prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSem?.id, activeSem?.start_date, activeSem?.end_date]);

  // 当前学期/教师变化时检测本地快照
  useEffect(() => {
    if (!activeSemesterId) { setSnapshots([]); return; }
    setSnapshots(readSnapshots(snapshotKeyOf(activeSemesterId, myTeacherId)));
  }, [activeSemesterId, myTeacherId]);

  useEffect(() => {
    const close = () => setCtx(null);
    window.addEventListener('click', close);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('click', close); window.removeEventListener('resize', close); };
  }, []);

  const displayLessons = useMemo(() => lessons.filter((l: any) => {
    if (filter.teacherId && String(l.teacher_id) !== String(filter.teacherId)) return false;
    if (filter.classroomId && String(l.classroom_id) !== String(filter.classroomId)) return false;
    if (filter.studentId && !(l.students || []).some((s: any) => String(s.id) === String(filter.studentId))) return false;
    return true;
  }), [lessons, filter]);
  // ---------- 编辑会话（进入编辑存快照 → 取消编辑整体回滚 / 完成编辑保留） ----------
  // 两端统一 Lesson 结构：学生名单只写 student_ids（与小程序快照 / 服务端 lesson_students 一致），
  // 同时保留 students 展示对象。
  const normalizeLesson = (r: any) => ({
    ...r,
    students: Array.isArray(r.students) ? r.students.map((s: any) => ({ ...s })) : [],
    student_ids: Array.isArray(r.student_ids) ? r.student_ids : [],
  });
  const snapshotAll = () => lessonsRef.current.map(normalizeLesson);
  // 快照 / 撤销快照必须覆盖整个学期：按重复规则排到当前视图之外的课程也要一起保存和恢复。
  const fetchAllSemesterLessons = async () => {
    if (!activeSem) return snapshotAll();
    const rows = await api.lessons({ from: activeSem.start_date, to: activeSem.end_date });
    return (rows || []).map(normalizeLesson);
  };

  const enterEdit = async () => {
    setBusy(true);
    try {
      sessionRef.current = { base: await fetchAllSemesterLessons(), changes: 0, createdIds: [] };
      setChanges(0);
      setEditing(true);
    } catch (e: any) {
      message.error('进入编辑失败：' + e.message);
    } finally { setBusy(false); }
  };
  const finishEdit = async () => {
    // 载入过本地快照：快照只暂时覆盖了本地视图，这里一次性写回库
    const s = sessionRef.current;
    if (s?.snapshotLoaded) {
      // 写回整个学期的快照，重复规则生成的课程即使不在当前窗口也会落库
      const snapshot = s.snapshotData || lessonsRef.current || [];
      const ids = [...new Set([
        ...(s.base || []).map((l: any) => l.id),
        ...snapshot.map((l: any) => l.id),
      ])];
      setBusy(true);
      try {
        await api.restoreLessons({
          ids,
          lessons: snapshot.map((r: any) => ({
            ...r,
            student_ids: Array.isArray(r.student_ids) ? r.student_ids : [],
          })),
        });
      } catch (e: any) {
        message.error('快照写回失败：' + e.message);
        setBusy(false);
        return;
      } finally { setBusy(false); }
      // 快照写库后仍保留在本地，方便后续再次载入
    }
    sessionRef.current = null;
    setChanges(0);
    setEditing(false);
    message.success('已保存本次编辑');
  };
  const cancelEdit = () => {
    const n = sessionRef.current?.changes || 0;
    const snapshotLoaded = !!sessionRef.current?.snapshotLoaded;
    const exit = () => { sessionRef.current = null; setChanges(0); setEditing(false); };
    if (!n && !snapshotLoaded) { exit(); return; }
    modal.confirm({
      title: '放弃本次编辑？',
      content: snapshotLoaded
        ? '当前课表已被本地快照覆盖。取消后课表将回到进入编辑前的状态，继续？'
        : `本次编辑共 ${n} 处改动。取消后课表将回到进入编辑前的状态：新增的课程会被删除，被修改、被删除的课程会恢复。`,
      okText: '放弃改动并退出', cancelText: '继续编辑', okButtonProps: { danger: true },
      onOk: async () => {
        const base = sessionRef.current?.base || [];
        // 重复规则可能把课程排到当前视图之外，回滚时也要一并删除
        const ids = [...new Set([
          ...lessonsRef.current.map((l: any) => l.id),
          ...(sessionRef.current?.createdIds || []),
          ...(sessionRef.current?.snapshotData || []).map((l: any) => l.id),
          ...base.map((l: any) => l.id),
        ])];
        setBusy(true);
        try {
          await api.restoreLessons({ ids, lessons: base });
          // 先退出会话再 load，避免 load 仍以快照为数据源
          exit();
          await load();
          message.success('已取消本次编辑，课表已恢复');
        } catch (e: any) {
          message.error('恢复失败：' + e.message);
        } finally { setBusy(false); }
      },
    });
  };

  // ---------- 本地暂存快照（按学期 + 教师） ----------
  const currentSnapshotKey = () => snapshotKeyOf(activeSemesterId, myTeacherId);

  // 一键重置：与小程序同一弹窗逻辑，确认后服务端即时删课，本地直接回到已保存状态
  const openReset = () => {
    setResetMode('semester');
    setResetRange([dayjs(activeSem?.start_date || rangeFrom), dayjs(activeSem?.end_date || rangeTo)]);
    setResetModal(true);
  };
  const doReset = async () => {
    const bySemester = resetMode === 'semester';
    const from = bySemester ? activeSem?.start_date : resetRange?.[0]?.format('YYYY-MM-DD');
    const to = bySemester ? activeSem?.end_date : resetRange?.[1]?.format('YYYY-MM-DD');
    if (!from || !to) { message.warning('请选择重置范围'); return; }
    if (from > to) { message.warning('开始日期不能晚于结束日期'); return; }
    setBusy(true);
    try {
      await api.resetLessons({
        semesterId: bySemester ? activeSemesterId : undefined,
        from, to,
        teacherId: template.teacherId || (isAdmin ? teachers[0]?.id : myTeacherId) || undefined,
      });
      // 重置即已保存：清空全部本地快照，避免旧快照被再次载入导致课表「残留」
      clearAllScheduleSnapshots();
      setSnapshots([]);
      sessionRef.current = null;
      setChanges(0);
      setEditing(false);
      setEditor(null);
      setPendingNew(null);
      setSnapshotListOpen(false);
      setResetModal(false);
      await load();
      message.success(`已重置 ${from} ~ ${to} 的课表`);
    } catch (e: any) {
      message.error('重置失败：' + e.message);
    } finally { setBusy(false); }
  };

  const persistSnapshots = (list: any) => {
    const capped = list.slice(0, SNAPSHOT_LIMIT);
    try {
      localStorage.setItem(currentSnapshotKey(), JSON.stringify(capped));
    } catch { /* 忽略 */ }
    setSnapshots(capped);
    return capped;
  };

  const saveSnapshot = async () => {
    if (!activeSemesterId) { message.warning('请先选择学期'); return; }
    // 快照保存的是当前整张课表，不依赖「是否有未提交改动」：载入快照后改动计数会归零，
    // 此时再点存为快照也应能新增一份。
    if (!editing) { message.info('请先进入编辑课表'); return; }
    setBusy(true);
    try {
      // 存整个学期（含未提交改动）作为快照：按重复规则排到后面日期的课程也要一起保存，
      // 否则载入快照时只剩下当前窗口里的第一节课。
      const all = await fetchAllSemesterLessons();
      const now = new Date();
      const p2 = (n: any) => String(n).padStart(2, '0');
      const item = {
        id: `${now.getTime()}_${Math.random().toString(36).slice(2, 7)}`,
        savedAt: `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}:${p2(now.getMinutes())}`,
        semesterId: activeSemesterId,
        semesterName: activeSem?.name || '',
        // 保留完整学生信息，载入后可直接写回
        lessons: all,
        template: { ...template },
        changes: sessionRef.current?.changes || 0,
      };
      const list = persistSnapshots([item, ...readSnapshots(currentSnapshotKey())]);
      message.success(`已存为本地快照（当前 ${list.length} / ${SNAPSHOT_LIMIT} 份）`
        + (list.length >= SNAPSHOT_LIMIT ? '，最早一份已覆盖' : ''));
    } catch (e: any) {
      message.error('暂存失败：' + e.message);
    } finally { setBusy(false); }
  };

  // 打开快照列表：只读态也能查看，点列表内的「载入」才真正载入
  const openSnapshotList = () => {
    if (!canEdit) { message.info('当前账号没有排课权限'); return; }
    const list = readSnapshots(currentSnapshotKey());
    if (!list.length) { message.warning('暂无快照'); setSnapshots([]); return; }
    setSnapshots(list);
    setSnapshotListOpen(true);
  };

  const loadSnapshot = (item: any) => {
    setSnapshotListOpen(false);
    const apply = async () => {
      setBusy(true);
      try {
        const snapshot = (item.lessons || []).map((l: any) => ({
          ...l, students: Array.isArray(l.students) ? l.students : [],
        }));
        // base 保持为当前库状态（整个学期）：载入的快照只是暂时覆盖本地视图，
        // 教师点「完成编辑」时才把快照批量写回库（走 restoreLessons）。
        // 只读态直接载入时，这里同时完成进入编辑所需的会话初始化。
        const base = sessionRef.current?.base?.length
          ? sessionRef.current.base : await fetchAllSemesterLessons();
        sessionRef.current = {
          base,
          changes: 0,
          createdIds: sessionRef.current?.createdIds || [],
          snapshotLoaded: true,
          snapshotData: snapshot,
        };
        // 确认载入即清空此前所有改动计数，当前课表完全以快照为准。
        setChanges(0);
        setLessons(snapshot.filter((l: any) => l.slot_date >= rangeFrom && l.slot_date <= rangeTo));
        if (item.template) setTemplate((t: any) => {
          const next = { ...t, ...item.template };
          if (!Number(next.durationMin)) {
            const c = courses.find((x: any) => x.id === next.courseId);
            next.durationMin = Number(c?.duration_min) || 60;
          }
          return next;
        });
        setPendingNew(null);
        setEditor(null);
        setEditing(true);
        message.success('已载入快照（暂未写库，点「完成编辑」保存）');
      } catch (e: any) {
        message.error('载入快照失败：' + e.message);
      } finally { setBusy(false); }
    };
    if (sessionRef.current?.changes) {
      modal.confirm({
        title: '载入快照', content: '载入将覆盖当前未完成的编辑改动，继续？',
        okText: '载入', cancelText: '取消', onOk: apply,
      });
    } else apply();
  };

  const removeSnapshot = (id: any) => {
    const next = persistSnapshots(readSnapshots(currentSnapshotKey()).filter((s: any) => s.id !== id));
    if (!next.length) setSnapshotListOpen(false);
    message.success(next.length ? '已删除该快照' : '已删除最后一个快照');
  };

  const mutate = async (label: any, fn: any) => {
    setBusy(true);
    try {
      const res = await fn();
      const s = sessionRef.current;
      // 快照载入期间继续编辑：改动已即时写库，把当前窗口的服务端最新状态同步进快照，
      // 这样 load() 从快照过滤时能看到新改动，窗口外（重复课程）仍保持快照内容。
      if (s?.snapshotLoaded) {
        const fresh = await api.lessons({ from: rangeFrom, to: rangeTo });
        s.snapshotData = [
          ...(s.snapshotData || []).filter((l: any) => l.slot_date < rangeFrom || l.slot_date > rangeTo),
          ...(fresh || []),
        ];
      }
      await load();
      if (sessionRef.current) {
        sessionRef.current.changes += 1;
        setChanges(sessionRef.current.changes);
      }
      return res;
    } catch (e: any) {
      message.error(`${label}失败：${e.message}`);
      throw e;
    } finally { setBusy(false); }
  };

  // ---------- 最新改动为准 ----------
  // 不再做教师 / 教室冲突预检与拦截：同教师、同日期且时段重叠的旧课，
  // 就是本次改动要覆盖的对象；改动预览期把它们从课表隐藏，取消预览或撤销改动即恢复。
  const replaceableIds = (candidate: AnyRecord, excludeId?: any, pool: any[] = lessonsRef.current) =>
    (Array.isArray(pool) ? pool : [])
      .filter((l: any) => l.id !== excludeId
        && l.slot_date === candidate.slot_date
        && String(l.teacher_id) === String(candidate.teacher_id)
        && timeOverlap(l, candidate as any))
      .map((l: any) => l.id);

  // 覆盖旧课后再写入，保证课表上只留下最新的一条
  const applyWithReplace = async (label: any, candidate: any, excludeId: any, action: any) => {
    const ids = replaceableIds(candidate, excludeId);
    await mutate(ids.length ? `${label}（覆盖 ${ids.length} 节）` : label, async () => {
      // 先写最新改动再删旧课：即便服务端最终拒绝，也不会先把旧课删掉
      const res = await action();
      if (ids.length) await api.deleteLessons(ids);
      return res;
    });
    return ids.length;
  };

  // ---------- 课块交互 ----------
  // 候选新课：用来算「会被覆盖的旧课」
  const draftCandidate = (d: any) => ({
    slot_date: d.date, start_time: toTimeStr(d.start), end_time: toTimeStr(d.end),
    teacher_id: d.teacher_id, classroom_id: d.classroom_id,
  });
  const closeEditor = () => { setEditor(null); setPendingNew(null); };

  // 编辑态新建分两步：先在画布上落一个可拉伸的「+」区域，再点它才弹创建弹窗
  const draftFrom = (v: any) => ({
    date: v.date, start: v.start, end: v.end,
    teacher_id: v.teacherId ?? template.teacherId ?? (isAdmin ? teachers[0]?.id : myTeacherId) ?? null,
    classroom_id: v.classroomId ?? template.classroomId ?? classrooms[0]?.id ?? null,
  });
  const previewNew = (v: any) => {
    if (!editing) return;
    const draft = draftFrom(v);
    setEditor(null);
    setPendingNew({ ...draft, stage: 'preview', replaceIds: replaceableIds(draftCandidate(draft)) });
  };
  const resizePreview = ({ start, end }: { start: number; end: number }) => {
    setPendingNew((p: any) => {
      if (!p || p.stage !== 'preview') return p;
      const draft = { ...p, start, end };
      return { ...draft, replaceIds: replaceableIds(draftCandidate(draft)) };
    });
  };
  const cancelPreview = () => setPendingNew(null);
  const openNew = (v: any) => {
    if (!editing) return;
    const draft = draftFrom(v);
    setPendingNew({ ...draft, stage: 'modal', replaceIds: replaceableIds(draftCandidate(draft)) });
    // 关键：把拖拽落点所在泳道的教师 / 教室作为弹窗初值，
    // 否则周视图会回落到顶部表单的默认教师，建出来的课跑到别人的泳道里。
    setEditor({
      lesson: null,
      initial: {
        date: draft.date, start: draft.start, end: draft.end,
        teacherId: draft.teacher_id, classroomId: draft.classroom_id,
      },
    });
    setEditorKey((k: any) => k + 1);
  };
  const openEdit = (lesson: any) => {
    // 只读态点击课程弹出「详情」；已打卡课次无论编辑态与否都只能看详情（需先撤销打卡才能改）
    setPendingNew(null);
    setEditor({ lesson, initial: null, readOnly: !editing || !!lesson.checked });
    setEditorKey((k: any) => k + 1);
    setCtx(null);
  };
  // 弹窗内改教师 / 教室 / 日期 / 时段时，画布轮廓与被覆盖旧课的隐藏同步刷新
  const onDraftChange = (f: any) => {
    setPendingNew((p: any) => {
      if (!p) return p;
      const draft = {
        date: f.slot_date, start: f.start, end: f.end,
        teacher_id: f.teacher_id ?? null, classroom_id: f.classroom_id ?? null,
      };
      return { ...draft, stage: p.stage || 'modal', replaceIds: replaceableIds(draftCandidate(draft)) };
    });
  };
  const replacedIds = useMemo(
    () => new Set(editor?.lesson ? [] : (pendingNew?.replaceIds || [])),
    [editor, pendingNew]
  );
  const draftDefaults = useMemo(() => ({
    teacherId: template.teacherId || (isAdmin ? teachers[0]?.id : myTeacherId) || null,
    classroomId: template.classroomId || classrooms[0]?.id || null,
  }), [template, teachers, classrooms, isAdmin, myTeacherId]);
  const editorMeta = useMemo(() => ({
    teachers, classrooms, courses, members, isAdmin, myTeacherId, settings,
    defaultTeacherId: editor?.initial?.laneValue && viewMode === 'teacher' ? Number(editor.initial.laneValue)
      : (template.teacherId || (isAdmin ? teachers[0]?.id : myTeacherId)),
    defaultClassroomId: editor?.initial?.laneValue && viewMode === 'room' ? Number(editor.initial.laneValue)
      : (template.classroomId || classrooms[0]?.id),
    defaultCourseId: template.courseId,
    defaultCourseTitle: courses.find((c: any) => c.id === template.courseId)?.title || '',
    defaultDurationMin: Number(template.durationMin) || 60,
    defaultRemark: template.remark,
    // 重复规则取顶部模板预设，新建课程弹窗内仍可再调整
    defaultRepeat: template.repeat || 'none',
    semesters,
    defaultSemesterId: activeSemesterId,
  }), [teachers, classrooms, courses, members, isAdmin, myTeacherId, settings, editor, viewMode, template, semesters, activeSemesterId]);

  // 按模板重复规则算出「创建日期之后、学期结束之前」的日期；往前的日期不碰
  const repeatDatesAfter = (baseDate: any, repeat: any) => {
    if (repeat === 'none' || !activeSem) return [];
    const out: any[] = [];
    if (repeat === 'daily') {
      let d = addDays(parseLocal(baseDate), 1);
      while (fmt(d) <= activeSem.end_date && out.length < 400) {
        const s = fmt(d);
        if (s >= activeSem.start_date) out.push(s);
        d = addDays(d, 1);
      }
      return out;
    }
    if (repeat === 'weekly') {
      let d = addDays(parseLocal(baseDate), 7);
      while (fmt(d) <= activeSem.end_date && out.length < 200) {
        const s = fmt(d);
        if (s >= activeSem.start_date) out.push(s);
        d = addDays(d, 7);
      }
      return out;
    }
    // 每月重复：按「每月同一日」顺延；遇小月没有该日则取当月最后一天
    const base = parseLocal(baseDate);
    const day = base.getDate();
    let y = base.getFullYear(), m = base.getMonth() + 1;
    while (out.length < 40) {
      m += 1;
      if (m > 12) { m = 1; y += 1; }
      const last = new Date(y, m, 0).getDate();
      const s = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
      if (s > activeSem.end_date) break;
      if (s >= activeSem.start_date) out.push(s);
    }
    return out;
  };
  // 向后复制课程：除日期外完全沿用第一节的信息；同教师重叠的旧课直接覆盖，不做冲突预检。
  // 先在内存里算完所有日期与待覆盖 id，再一次请求批量写库（原来每天重复都是几十~几百次串行往返）。
  const createRepeatedCopies = async (body: any, dates: any) => {
    if (!dates.length) return { created: 0, replaced: 0, ids: [] };
    const existing = await api.lessons({ from: dates[0], to: dates[dates.length - 1] }).catch(() => []);
    const pool = [...existing];
    const removeIds = new Set<number>();
    const lessons: AnyRecord[] = [];
    for (const date of dates) {
      const candidate = {
        slot_date: date, start_time: body.start_time, end_time: body.end_time,
        teacher_id: body.teacher_id, classroom_id: body.classroom_id,
      };
      replaceableIds(candidate, undefined, pool).forEach((id: any) => { if (id > 0) removeIds.add(id); });
      lessons.push({ ...body, slot_date: date, semester_id: activeSemesterId });
      pool.push({ ...candidate, id: -lessons.length, title: body.title });
    }
    const r = await api.batchCreateLessons({ lessons, removeIds: [...removeIds] });
    return {
      created: Number(r?.created) || lessons.length,
      replaced: removeIds.size,
      ids: Array.isArray(r?.ids) ? r.ids : [],
    };
  };

  const submitEditor = async (form: any) => {
    const { repeat, ...body } = form;
    if (body.start_time >= body.end_time) { message.warning('结束时间需晚于开始时间'); return; }
    if (!editor.lesson) {
      // 拖拽新建：改动预览期被覆盖的旧课已从画布移除，保存时按最新改动写库
      const candidate = { slot_date: body.slot_date, start_time: body.start_time, end_time: body.end_time,
        teacher_id: body.teacher_id, classroom_id: body.classroom_id };
      const replaceIds = replaceableIds(candidate);
      const dates = repeatDatesAfter(body.slot_date, repeat);
      try {
        const r = await mutate(
          replaceIds.length ? `新建课程（覆盖 ${replaceIds.length} 节）` : '新建课程',
          async () => {
            const created = await api.createLesson(body);
            if (replaceIds.length) await api.deleteLessons(replaceIds);
            const repeated = dates.length ? await createRepeatedCopies(body, dates) : null;
            return { created, repeated };
          }
        );
        if (sessionRef.current) {
          const newIds = [r?.created?.id, ...(r?.repeated?.ids || [])].filter(Boolean);
          sessionRef.current.createdIds.push(...newIds);
        }
        closeEditor();
        const repeated = r?.repeated;
        message.success(
          `课程已创建${replaceIds.length ? `，已覆盖 ${replaceIds.length} 节旧课` : ''}` +
          (repeated?.created
            ? `；按${repeatLabel(repeat)}向后排 ${repeated.created} 节（覆盖 ${repeated.replaced} 节）`
            : '')
        );
      } catch { /* mutate 已提示 */ }
      return;
    }
    const candidate = { slot_date: body.slot_date, start_time: body.start_time, end_time: body.end_time,
      teacher_id: body.teacher_id, classroom_id: body.classroom_id };
    try {
      await applyWithReplace('修改课程', candidate, editor.lesson.id, () => api.updateLesson(editor.lesson.id, body));
      closeEditor();
      message.success('课程已更新');
    } catch { /* mutate 已提示 */ }
  };

  const handleMove = (lesson: any, patch: any, candidate: any) => {
    applyWithReplace('移动课程', candidate, lesson.id, () => api.updateLesson(lesson.id, patch)).catch(() => {});
  };
  const handleResize = (lesson: any, patch: any) => {
    if (patch.start_time >= patch.end_time) { message.warning('结束时间需晚于开始时间'); return; }
    const candidate = {
      slot_date: lesson.slot_date, start_time: patch.start_time, end_time: patch.end_time,
      teacher_id: lesson.teacher_id, classroom_id: lesson.classroom_id,
    };
    applyWithReplace('调整课程时长', candidate, lesson.id, () => api.updateLesson(lesson.id, patch)).catch(() => {});
  };
  // 删除直接生效（课块右上角 × / 右键菜单 / 弹窗内按钮共用）；编辑期内可用「取消编辑」整体回滚
  const handleDelete = async (lesson: any) => {
    // 已打卡课次前端先拦一道（后端也会拒绝），提示先撤销打卡
    if (lesson.checked) { message.warning('该课程已打卡，请先撤销打卡后再删除'); return; }
    closeEditor();
    setCtx(null);
    try {
      await mutate('删除课程', () => api.deleteLesson(lesson.id));
      message.info('课程已删除，本次编辑内可点击「取消编辑」恢复');
    } catch { /* mutate 已提示 */ }
  };
  const handleDuplicate = async (lesson: any) => {
    setCtx(null);
    await mutate('复制课程', () => api.duplicateLesson(lesson.id)).catch(() => {});
  };

  // ---------- 导航 / 视图 / 导出 / 打印 ----------
  const shift = (n: any) => {
    // 连续课表按「选中日期」前后移动；窗口起点只保留给无学期兜底使用
    const d = addDays(parseLocal(clampToSem(selectedDate)), n);
    setSelectedDate(clampToSem(fmt(d)));
    setFocusTick((t: any) => t + 1);
  };
  const changeView = (v: any) => setViewMode(v);
  const jumpTo = (d: any) => {
    if (!d) return;
    setSelectedDate(clampToSem(d.format('YYYY-MM-DD')));
    setFocusTick((t: any) => t + 1);   // 即使选中同一天（如点「今天」）也强制重新定位
  };
  const exportExcel = async () => {
    try {
      await api.exportLessons({
        from: rangeFrom, to: rangeTo,
        teacherId: filter.teacherId, classroomId: filter.classroomId, studentId: filter.studentId,
      });
      message.success('课表已导出（Excel 可直接打开）');
    } catch (e: any) { message.error('导出失败：' + e.message); }
  };

  const teacherOptions = teachers.map((t: any) => ({ value: t.id, label: t.name }));
  const roomOptions = classrooms.filter((r: any) => r.status !== 0).map((r: any) => ({ value: r.id, label: r.name }));
  const courseOptions = courses.map((c: any) => ({ value: c.id, label: `${c.title}${c.duration_min ? ` · ${c.duration_min}min` : ''}` }));
  const memberOptions = members.map((m: any) => ({ value: m.id, label: m.name }));

  return (
    <div className="sc-page">
      {/* 标题行 */}
      <div className="sc-head-bar sc-noprint">
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>排课管理</Typography.Title>
          <div className="sc-subtitle">
            课程表 7:00–23:00 ·{' '}
            {editing
              ? '编辑中：点空白拉出区域 → 再点中间的「+」创建课程；可拖上下边缘调整，选重复会自动向后排课'
              : isAdmin
                ? '管理员只读：可切换教师查看课表，排课请由对应教师账号在管理后台或小程序完成'
                : '当前为只读查看模式，只有当前学期可编辑；点击课表工具栏「编辑课表」后可调整课程'}
          </div>
        </div>
      </div>

      {/* 学期选择条：完整展示名称与日期范围；非当前学期只读 */}
      <div className="sc-semester-bar sc-noprint">
        <span className="sc-semester-label">学期</span>
        {semesters.length ? semesters.map((s: any) => (
          <div
            key={s.id}
            role="button"
            tabIndex={0}
            className={`sc-sem-chip${String(s.id) === String(activeSemesterId) ? ' active' : ''}`}
            onClick={() => setActiveSemesterId(s.id)}
            onKeyDown={(e: any) => { if (e.key === 'Enter' || e.key === ' ') setActiveSemesterId(s.id); }}
          >
            <b>{s.name}</b>
            <span>{s.start_date} ~ {s.end_date}</span>
            {s.is_current === 1 && <Tag color="green">当前</Tag>}
          </div>
        )) : <span className="sc-sem-empty">{isAdmin ? '请先在「学期管理」创建学期' : '请联系管理员在「学期管理」创建学期'}</span>}
      </div>

      {/* 课程模板预设：仅编辑态展示 */}
      {editing && (
        <div className="sc-quick sc-template sc-noprint">
          <div className="sc-quick-title"><b>课程模板预设</b><span>新建课程时自动带入；课程时长默认取所选课程的单次时长，可手动调整；重复规则这里选好后，新建弹窗内仍可调整</span></div>
          <div className="sc-quick-fields">
            <div className="sc-qf"><label>上课教师 {!isAdmin && '（本人）'}</label>
              {isAdmin ? (
                <Select placeholder="选择教师" options={teacherOptions} value={template.teacherId}
                  onChange={(v: any) => setTemplate({ ...template, teacherId: v })} />
              ) : (
                <Input disabled value={teachers.find((t: any) => t.id === myTeacherId)?.name || '本人'} title="教师账号只能排自己的课程" />
              )}
            </div>
            <div className="sc-qf"><label>课程</label>
              <Select placeholder="选择课程" options={courseOptions} value={template.courseId}
                onChange={(v: any) => setTemplate((t: any) => ({
                  ...t, courseId: v,
                  durationMin: Number(courses.find((c: any) => c.id === v)?.duration_min) || t.durationMin || 60,
                }))} />
            </div>
            <div className="sc-qf"><label>课程时长（分钟）</label>
              <InputNumber min={15} max={240} step={5} precision={0} style={{ width: '100%' }}
                value={Number(template.durationMin) || 60}
                onChange={(v: any) => setTemplate((t: any) => ({ ...t, durationMin: Number(v) || 60 }))} />
            </div>
            <div className="sc-qf"><label>教室</label>
              <Select placeholder="选择教室" options={roomOptions} value={template.classroomId}
                onChange={(v: any) => setTemplate({ ...template, classroomId: v })} />
            </div>
            <div className="sc-qf"><label>重复</label>
              <Select options={REPEAT_OPTIONS} value={template.repeat || 'none'}
                onChange={(v: any) => setTemplate((t: any) => ({ ...t, repeat: v }))} />
            </div>
            <div className="sc-qf wide"><label>备注</label>
              <Input placeholder="如：带教材" value={template.remark}
                onChange={(e: any) => setTemplate({ ...template, remark: e.target.value })} />
            </div>
          </div>
          <div className="sc-quick-actions">
            <span className="sc-quick-note">
              {activeSem
                ? `当前学期：${activeSem.name}（${activeSem.start_date} ~ ${activeSem.end_date}）`
                : '尚未选择学期，无法排课'}
              {' · '}在课表空白拉出区域后，再点区域中央的「+」创建课程
            </span>
          </div>
        </div>
      )}

      {/* 工具栏 */}
      <div className="sc-toolbar sc-noprint">
        <Space size={4}>
          <Button icon={<LeftOutlined />} onClick={() => shift(-(viewMode === 'day' ? 1 : 7))} title="上一区间" />
          <Button icon={<RightOutlined />} onClick={() => shift(viewMode === 'day' ? 1 : 7)} title="下一区间" />
          <DatePicker allowClear={false} format="YYYY年M月D日" style={{ width: 158 }}
            value={dayjs(selectedDate)} onChange={jumpTo}
            disabledDate={(d: any) => activeSem
              ? !!d && (d.format('YYYY-MM-DD') < activeSem.start_date || d.format('YYYY-MM-DD') > activeSem.end_date)
              : false} />
        </Space>
        <Segmented value={viewMode} onChange={changeView} options={[
          { label: '周视图', value: 'week' }, { label: '日视图', value: 'day' },
          { label: '教师视图', value: 'teacher' }, { label: '教室视图', value: 'room' },
        ]} />
        <div className="sc-filters">
          {isAdmin && (
            <Select allowClear showSearch optionFilterProp="label" placeholder="按教师筛选" style={{ width: 190 }} options={teacherOptions}
              value={filter.teacherId} onChange={(v: any) => setFilter({ ...filter, teacherId: v })} />
          )}
          {!isAdmin && <span className="sc-filter-self">本人课表 · {teachers.find((t: any) => t.id === myTeacherId)?.name || '我'}</span>}
          <Select allowClear showSearch optionFilterProp="label" placeholder="按教室筛选" style={{ width: 180 }} options={roomOptions}
            value={filter.classroomId} onChange={(v: any) => setFilter({ ...filter, classroomId: v })} />
          <Select allowClear showSearch optionFilterProp="label" placeholder="按学生筛选" style={{ width: 210 }}
            options={memberOptions} value={filter.studentId}
            onChange={(v: any) => setFilter({ ...filter, studentId: v })} />
        </div>
        <div className="sc-toolbar-actions">
          <Space size={4}>
            <Tooltip title="导出 Excel"><Button icon={<DownloadOutlined />} onClick={exportExcel} /></Tooltip>
            <Tooltip title="打印课表"><Button icon={<PrinterOutlined />} onClick={() => window.print()} /></Tooltip>
            <Tooltip title="课表设置"><Button icon={<SettingOutlined />} onClick={() => setSettingsModal(true)} /></Tooltip>
          </Space>
          {/* 非当前学期：编辑入口完全不展示，课表只读 */}
          {canEdit && activeSem?.is_current === 1 && (
            <div className="sc-edit-group">
              <div className="sc-edit-buttons">
                {!editing ? (
                  <Button type="primary" icon={<EditOutlined />} onClick={enterEdit} disabled={busy}>
                    编辑课表
                  </Button>
                ) : (
                  <>
                    <Button icon={<CloseOutlined />} onClick={cancelEdit} disabled={busy}
                      title={changes ? `撤销本次 ${changes} 处改动，回到进入编辑前的状态` : '退出编辑，不保留改动'}>
                      撤销改动
                    </Button>
                    <Button icon={<SaveOutlined />} onClick={saveSnapshot} disabled={busy}
                      title="把当前课表暂存到本机浏览器，按学期保存，不写库">
                      存为快照
                    </Button>
                    <Button type="primary" icon={<CheckOutlined />} onClick={finishEdit} disabled={busy}
                      title="保留本次编辑的全部改动并退出编辑">
                      完成编辑
                    </Button>
                    <Button danger icon={<ReloadOutlined />} onClick={openReset} disabled={busy}
                      title="删除本学期或指定日期范围内的全部课程，重置后直接进入已保存状态">
                      一键重置
                    </Button>
                  </>
                )}
              </div>
              {/* 快照提示只在编辑态出现，位于编辑按钮组下方新起一行 */}
              {editing && snapshots.length > 0 && (
                <div className="sc-snapshot-bar sc-noprint">
                  <span className="sc-snapshot-text">
                    <b>本地快照</b>
                    <span>{snapshots.length} / {SNAPSHOT_LIMIT} 份 · 最新 {snapshots[0].savedAt || ''}</span>
                  </span>
                  <Button size="small" type="primary" onClick={openSnapshotList}>载入快照</Button>
                </div>
              )}
            </div>
          )}
        </div>
        <span className="sc-toolbar-info">
          {activeSem ? `${activeSem.name}（${activeSem.start_date} ~ ${activeSem.end_date}） · ` : ''}
          {rangeFrom} ~ {rangeTo} · {displayLessons.length} 节课{loading ? ' · 加载中…' : ''}
        </span>
      </div>

      {/* 区域 B：课表画布 */}
      <ScheduleCanvas
        days={days} lessons={displayLessons} allLessons={lessons} settings={settings} viewMode={viewMode}
        editable={editing && canEdit} selectedDate={selectedDate} focusTick={focusTick}
        teachers={teachers} classrooms={classrooms} scrollRef={scrollRef}
        pendingNew={editor?.lesson ? null : pendingNew} replacedIds={replacedIds}
        draftDefaults={draftDefaults} defaultDurationMin={Number(template.durationMin) || 60}
        onBlank={openNew} onEdit={openEdit} onMove={handleMove} onResize={handleResize}
        onPreview={previewNew} onPreviewResize={resizePreview} onPreviewCancel={cancelPreview}
        onDelete={handleDelete} onContext={(lesson: any, x: any, y: any) => setCtx({ lesson, x, y })}
        onSelectDate={(d: any) => { setSelectedDate(clampToSem(d)); setFocusTick((t: any) => t + 1); }}
      />

      {/* 右键快捷菜单 */}
      {ctx && (
        <div className="sc-ctx" style={{ left: Math.min(ctx.x, window.innerWidth - 160), top: Math.min(ctx.y, window.innerHeight - 130) }}
          onClick={(e: any) => e.stopPropagation()}>
          <div className="sc-ctx-title">{ctx.lesson.title || '未命名课程'}</div>
          {ctx.lesson.checked ? (
            <>
              <div className="sc-ctx-hint">已打卡，不可修改</div>
              <button onClick={() => openEdit(ctx.lesson)}>查看课程详情</button>
            </>
          ) : (
            <>
              <button onClick={() => openEdit(ctx.lesson)}>✎ 编辑课程</button>
              <button onClick={() => handleDuplicate(ctx.lesson)}>⧉ 复制课程</button>
              <button className="danger" onClick={() => handleDelete(ctx.lesson)}>✕ 删除课程</button>
            </>
          )}
        </div>
      )}

      {/* 新建 / 编辑弹窗 */}
      {editor && (
        <LessonModal key={editorKey} open meta={editorMeta} lesson={editor.lesson} readOnly={!!editor.readOnly}
          initial={editor.initial} busy={busy}
          onFormChange={editor.lesson ? undefined : onDraftChange}
          onCancel={closeEditor} onSubmit={submitEditor}
          onDelete={handleDelete} />
      )}

      {/* 本地快照列表：最多 3 份，选中一份载入（暂时覆盖课表，点「完成编辑」写库） */}
      <Modal open={snapshotListOpen} title={`本地快照（${snapshots.length} / ${SNAPSHOT_LIMIT}）`}
        width={520} footer={null} onCancel={() => setSnapshotListOpen(false)}>
        <div className="sc-snapshot-tip">快照保存在本机浏览器，按学期隔离；载入后课表暂时以该快照为准，点「完成编辑」才会写库。</div>
        <div className="sc-snapshot-list">
          {snapshots.map((s: any, idx: any) => (
            <div className="sc-snapshot-item" key={s.id || idx}>
              <div className="sc-snapshot-meta">
                <b>快照 {idx + 1}{idx === 0 ? ' · 最新' : ''}</b>
                <span>{s.savedAt || ''} · {s.changes || 0} 处改动 · {(s.lessons || []).length} 节课</span>
              </div>
              <Space size={4}>
                <Button size="small" type="primary" onClick={() => loadSnapshot(s)}>载入</Button>
                <Button size="small" danger onClick={() => removeSnapshot(s.id)}>删除</Button>
              </Space>
            </div>
          ))}
        </div>
      </Modal>

      {/* 课表设置：时间范围 / 布局 / 显示项 */}
      {/* 一键重置：与小程序一致——本学期 / 自定义日期范围，确认后立即写库并退出编辑 */}
      <Modal open={resetModal} title="一键重置课表" width={520}
        okText="确认重置" okButtonProps={{ danger: true, loading: busy }} cancelText="取消"
        onCancel={() => setResetModal(false)} onOk={doReset}>
        <div className="sc-reset-tip">
          将删除所选范围内的全部课程（含已预约），重置后立即生效且不可撤销；完成后课表直接进入已保存状态。
        </div>
        <Segmented block value={resetMode} onChange={setResetMode}
          options={[
            { label: '重置本学期课表', value: 'semester' },
            { label: '按日期范围重置', value: 'range' },
          ]} />
        {resetMode === 'semester' ? (
          <div className="sc-reset-range">
            {activeSem ? `${activeSem.name}（${activeSem.start_date} ~ ${activeSem.end_date}）` : '请先选择学期'}
          </div>
        ) : (
          <DatePicker.RangePicker className="sc-reset-picker" value={resetRange}
            onChange={(v: any) => setResetRange(v)} allowClear={false} style={{ width: '100%' }} />
        )}
      </Modal>

      <Modal open={settingsModal} title="课表设置" width={560} okText="保存设置" cancelText="取消"
        onCancel={() => setSettingsModal(false)}
        onOk={() => { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); setSettingsModal(false); message.success('设置已保存'); }}>
        <div className="sc-settings">
          <div className="sc-settings-group">时间范围</div>
          <div className="sc-form-item sc-span2 sc-hint">课表时间固定为 7:00–23:00，不再提供每日起止时间设置。</div>

          <div className="sc-settings-group sc-span2">布局</div>
          <div className="sc-form-item sc-toggle"><label>拖拽吸附到 30 分钟网格</label>
            <Switch checked={settings.snap !== false} onChange={(v: any) => setSettings({ ...settings, snap: v })} /></div>
          <div className="sc-form-item sc-toggle"><label>同一天按教师拆分独立时间线</label>
            <Switch checked={settings.splitByTeacher !== false}
              onChange={(v: any) => setSettings({ ...settings, splitByTeacher: v })} /></div>
          <div className="sc-form-item sc-toggle"><label>显示右侧第二时间刻度</label>
            <Switch checked={settings.showRuler !== false}
              onChange={(v: any) => setSettings({ ...settings, showRuler: v })} /></div>
          <div className="sc-form-item sc-toggle"><label>紧凑课块（隐藏学生与时间行）</label>
            <Switch checked={!!settings.dense} onChange={(v: any) => setSettings({ ...settings, dense: v })} /></div>

          <div className="sc-settings-group sc-span2">显示内容</div>
          <div className="sc-form-item sc-toggle"><label>课块上显示学生姓名</label>
            <Switch checked={settings.showStudents} onChange={(v: any) => setSettings({ ...settings, showStudents: v })} /></div>
          <div className="sc-form-item sc-toggle"><label>显示循环 / 状态标记</label>
            <Switch checked={settings.showBadges !== false}
              onChange={(v: any) => setSettings({ ...settings, showBadges: v })} /></div>

          <div className="sc-form-item sc-span2 sc-hint">
            以上设置保存在本机浏览器；时间范围固定为 7:00–23:00。
          </div>
        </div>
      </Modal>

      {/* 打印页眉（仅打印时可见） */}
      <div className="sc-print-head">
        <h2>课程表</h2>
        <div>{rangeFrom} ~ {rangeTo} · 7:00–23:00 · 共 {displayLessons.length} 节课</div>
      </div>
    </div>
  );
}
