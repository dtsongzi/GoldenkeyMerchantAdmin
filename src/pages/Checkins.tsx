import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Tabs, Table, Tag, Button, Space, Typography, Card, DatePicker, Select, Statistic, Row, Col,
  Modal, Checkbox, Empty, Spin, App as AntApp,
} from 'antd';
import dayjs from 'dayjs';
import { api, currentUser } from '../api.ts';
import { CalendarHeat } from '../components/Heat.tsx';
import type { AnyRecord, User } from '../types.ts';

const todayStr = () => dayjs().format('YYYY-MM-DD');

function LessonStatus({ s }: { s: any }) {
  if (s === 'normal') return <Tag color="green">正常</Tag>;
  if (s === 'leave') return <Tag color="orange">请假</Tag>;
  if (s === 'suspended') return <Tag>停课</Tag>;
  return <Tag>{s}</Tag>;
}

/** 打卡模块：展示教师课程（只读）；学员名单可点击切换，未指定学员时打卡按钮置灰 */
function CheckinPanel({ user, isAdmin, teachers }: {
  user?: User | null; isAdmin: boolean; teachers: AnyRecord[];
}) {
  const { message, modal } = AntApp.useApp();
  // 默认按当前学期查课；没有当前学期时退回前后 30 天（与小程序打卡页一致）
  const fallbackRange = () => [dayjs().subtract(30, 'day'), dayjs().add(30, 'day')];
  const [range, setRange] = useState<any>(fallbackRange);
  const [calendarMonth, setCalendarMonth] = useState(() => dayjs().format('YYYY-MM'));
  const [activeDate, setActiveDate] = useState('');
  const [teacherId, setTeacherId] = useState(isAdmin ? undefined : (user?.teacherId || undefined));
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  // 学员切换弹窗：点击学员名单（或「未指定学员 >>」）打开，确定仅更新名单，不触发打卡
  const [picker, setPicker] = useState<any>({
    open: false, row: null, loading: false, saving: false, selected: [], options: [],
  });
  // 课程处理弹窗：四个子动作共用一个「打卡」入口，选中即提交，无二次确认
  const [actionPicker, setActionPicker] = useState<any>({ open: false, row: null, submitting: false });

  const load = (nextRange = range, resetDate = false) => {
    if (resetDate) {
      setActiveDate('');
      const first = nextRange && nextRange[0];
      if (first && typeof first.format === 'function') setCalendarMonth(first.format('YYYY-MM'));
    }
    const q: Record<string, any> = {
      from: nextRange && nextRange[0] ? nextRange[0].format('YYYY-MM-DD') : todayStr(),
      to: nextRange && nextRange[1] ? nextRange[1].format('YYYY-MM-DD') : todayStr(),
    };
    if (teacherId) q.teacherId = teacherId;
    setLoading(true);
    api.checkinLessons(q).then(setList).catch((e: any) => { message.error(e.message || '加载失败'); setList([]); })
      .finally(() => setLoading(false));
  };

  // 日历切月：同步收窄查询范围，保证切到没有数据的月份也能拉到该月课程
  const changeCalendarMonth = (ym: string) => {
    const first = dayjs(`${ym}-01`);
    const next = [first.startOf('month'), first.endOf('month')];
    setCalendarMonth(ym);
    setRange(next);
    load(next, true);
  };

  useEffect(() => {
    let alive = true;
    api.currentSemester().then((s: any) => {
      if (!alive) return;
      const r = s && s.start_date && s.end_date
        ? [dayjs(s.start_date), dayjs(s.end_date)]
        : fallbackRange();
      setRange(r);
      load(r, true);
    }).catch(() => { if (alive) load(range, true); });
    return () => { alive = false; };
    /* eslint-disable-next-line */
  }, [teacherId]);

  const studentNames = (r: any) => (r.students || []).map((s: any) => s.name).filter(Boolean);
  const hasStudents = (r: any) => studentNames(r).length > 0;

  // 顶部日历与下方课程表共用同一批已加载课程；取消记录也计入课次，但单独展示打卡数
  const distribution = useMemo(() => {
    const map: Record<string, { date: string; count: number; checked: number }> = {};
    list.forEach((r: any) => {
      const date = String(r.slot_date || '').slice(0, 10);
      if (!date) return;
      if (!map[date]) map[date] = { date, count: 0, checked: 0 };
      map[date]!.count += 1;
      if (r.checked) map[date]!.checked += 1;
    });
    return Object.keys(map).sort().map((date) => map[date]!);
  }, [list]);
  const visibleList = activeDate
    ? list.filter((r: any) => String(r.slot_date || '').slice(0, 10) === activeDate)
    : list;

  // 打开切换学员弹窗：预选当前名单；已打卡课程锁定，需先撤销
  const openStudentPicker = (row: any) => {
    if (row.checked) {
      message.info('已打卡课程请先撤销打卡后再修改学员');
      return;
    }
    setPicker({
      open: true, row, loading: true, saving: false,
      selected: (row.students || []).map((s: any) => Number(s.id)).filter(Boolean), options: [],
    });
    const toOptions = (rows: any) => (Array.isArray(rows) ? rows : [])
      .filter((m: any) => m && m.id != null)
      .map((m: any) => ({ label: m.name || `学员${m.id}`, value: Number(m.id) }));
    // 教师只能切换到本人学员；管理员仍可给任意学员绑定
    const loadMembers = isAdmin ? api.listMembers() : api.teacherStudents();
    loadMembers
      .then(toOptions)
      .then((options: any) => setPicker((p: any) => ({ ...p, options, loading: false })))
      .catch(() => setPicker((p: any) => ({ ...p, loading: false })));
  };

  const closeStudentPicker = () => setPicker((p: any) => ({ ...p, open: false }));

  const saveStudents = async () => {
    if (!picker.row || picker.row.checked) {
      message.info('已打卡课程请先撤销打卡后再修改学员');
      return;
    }
    setPicker((p: any) => ({ ...p, saving: true }));
    try {
      await api.setLessonStudents(
        picker.row.id,
        picker.selected,
        isAdmin ? (teacherId || picker.row.teacher_id) : undefined,
      );
      message.success(picker.selected.length ? '学员已更新' : '已清空学员');
      setPicker((p: any) => ({ ...p, open: false, saving: false }));
      load();
    } catch (e: any) {
      message.error(e.message || '学员更新失败');
      setPicker((p: any) => ({ ...p, saving: false }));
    }
  };

  const TYPE_TEXT: Record<string, any> = {
    normal: { title: '打卡', desc: '本节课已完成，学员已上课次 +1。' },
    makeup: { title: '补打卡', desc: '非当天课程按补打卡记录，学员已上课次 +1。' },
    student_cancel: { title: '学员取消', desc: '学员原因取消，不扣学员课次；需先绑定学员。' },
    teacher_cancel: { title: '教师取消', desc: '教师原因取消，不扣学员课次；无需绑定学员。' },
  };
  // 当前课程可用的子动作：学员取消与已绑定学员联动
  const actionsOf = (row: any) => {
    const withStudents = hasStudents(row);
    const actions: any[] = [];
    if (row.canCheckin && withStudents) actions.push('normal');
    if (row.canMakeup && withStudents) actions.push('makeup');
    if (row.canStudentCancel && withStudents) actions.push('student_cancel');
    if (row.canTeacherCancel) actions.push('teacher_cancel');
    return actions;
  };
  // 只暴露一个「打卡」入口：点击后选择子动作，选中立即提交
  const openActionPicker = (row: any) => {
    if (!actionsOf(row).length) return;
    setPicker((p: any) => ({ ...p, open: false }));
    setActionPicker({ open: true, row, submitting: false });
  };
  const runAction = async (type: any) => {
    const row = actionPicker.row;
    const cfg = TYPE_TEXT[type];
    if (!row || !cfg || actionPicker.submitting) return;
    setActionPicker((p: any) => ({ ...p, submitting: true }));
    try {
      const r = await api.doCheckin(row.id, type);
      message.success(r && r.already ? '已处理过' : `${cfg.title}成功`);
      setActionPicker({ open: false, row: null, submitting: false });
      load();
    } catch (e: any) {
      message.error(e.message || `${cfg.title}失败`);
      setActionPicker((p: any) => ({ ...p, submitting: false }));
    }
  };

  const undo = (row: any) => {
    modal.confirm({
      title: '撤销这次打卡？', okText: '撤销', cancelText: '取消', okButtonProps: { danger: true },
      onOk: async () => {
        try { await api.undoCheckin(row.id); message.success('已撤销'); load(); }
        catch (e: any) { message.error(e.message || '撤销失败'); }
      },
    });
  };

  const columns: any[] = [
    { title: '日期', dataIndex: 'slot_date', key: 'slot_date', width: 110 },
    {
      title: '时间', key: 'time', width: 140,
      render: (_: any, r: any) => `${String(r.start_time).slice(0, 5)}–${String(r.end_time).slice(0, 5)}`,
    },
    { title: '课程', dataIndex: 'title', key: 'title', render: (v: any) => v || '-' },
    { title: '教师', dataIndex: 'teacher_name', key: 'teacher_name', render: (v: any) => v || '-' },
    { title: '琴房', dataIndex: 'classroom_name', key: 'classroom_name', render: (v: any) => v || '-' },
    {
      title: '学员', key: 'students', width: 160,
      render: (_: any, r: any) => {
        const names = studentNames(r);
        // 最多展示 2 个名字，其余用省略号；未打卡可点击切换，已打卡只读
        const text = names.length ? `${names.slice(0, 2).join('、')}${names.length > 2 ? '…' : ''}` : '未指定学员 >>';
        if (r.checked) {
          return (
            <Typography.Text type="secondary" style={{ fontSize: 12 }} title="已打卡，需先撤销才能修改学员">
              {text}
            </Typography.Text>
          );
        }
        return (
          <Button
            size="small"
            type="link"
            title="点击切换学员"
            style={{
              color: names.length ? '#7fa22a' : '#d46b08',
              fontWeight: 600,
              textDecoration: 'underline',
              padding: 0,
            }}
            onClick={() => openStudentPicker(r)}
          >
            {text}
          </Button>
        );
      },
    },
    { title: '状态', dataIndex: 'lesson_status', key: 'lesson_status', width: 80, render: (v: any) => <LessonStatus s={v} /> },
    {
      title: '课程处理', key: 'checkin', width: 280, fixed: 'right',
      render: (_: any, r: any) => {
        const typeLabel = {
          normal: '已打卡', makeup: '已补打卡',
          student_cancel: '学员取消', teacher_cancel: '教师取消',
        }[r.checkinType] || '已处理';
        if (r.checked) {
          return (
            <Space size={4} wrap>
              <Tag color={r.checkinType === 'makeup' ? 'gold' : r.checkinType === 'normal' ? 'blue' : 'red'}>{typeLabel}</Tag>
              <Button size="small" type="link" onClick={() => undo(r)}>撤销</Button>
            </Space>
          );
        }
        if (!actionsOf(r).length) {
          return <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {r.inCurrentSemester === false ? '非当前学期' : '—'}
          </Typography.Text>;
        }
        // 打卡 / 补打卡 / 学员取消 / 教师取消是同一动作的子选项，只露出一个入口
        return <Button size="small" type="primary" onClick={() => openActionPicker(r)}>打卡</Button>;
      },
    },
  ];

  return (
    <>
      <Typography.Paragraph type="secondary">
        默认展示当前学期内的课程；顶部日历按当前筛选结果统计每天课次与打卡数，点击日期只过滤下方课程表，再次点击取消。未处理课程的学员名单可点击切换；已处理课程名单锁定，需先撤销才能修改。仅当前学期、状态正常的课程可处理：统一点击「打卡」后选择打卡 / 补打卡 / 学员取消 / 教师取消，选中即提交。打卡与补打卡需先绑定学员，学员取消同样需已绑定学员；教师取消无需学员。两种取消只记状态，不扣学员课次。
      </Typography.Paragraph>
      <Card size="small" title="日期筛选" style={{ marginBottom: 14 }}
        extra={activeDate ? <Typography.Link onClick={() => setActiveDate('')}>清除日期筛选</Typography.Link> : null}>
        <CalendarHeat distribution={distribution} selectedDate={activeDate} onSelectDate={setActiveDate}
          month={calendarMonth} onMonthChange={changeCalendarMonth} />
      </Card>
      <Card size="small" style={{ marginBottom: 14 }}>
        <Space wrap>
          <DatePicker.RangePicker value={range} onChange={(v: any) => { setRange(v); load(v, true); }} allowClear={false} />
          {isAdmin && (
            <Select style={{ width: 220 }} showSearch optionFilterProp="label" placeholder="全部教师" allowClear value={teacherId}
              onChange={(v: any) => { setTeacherId(v); load(range, true); }} options={teachers.map((t: any) => ({ value: t.id, label: t.name }))} />
          )}
          <Button type="primary" onClick={() => load(range, true)}>查询</Button>
        </Space>
      </Card>
      <Table rowKey="id" dataSource={visibleList} columns={columns} loading={loading} size="small"
        pagination={{ pageSize: 15, showSizeChanger: false }} scroll={{ x: 1000 }}
        locale={{ emptyText: activeDate ? `${activeDate} 暂无课程` : '所选区间暂无课程' }} />

      <Modal
        title="切换学员"
        open={picker.open}
        okText="确定"
        cancelText="取消"
        confirmLoading={picker.saving}
        onCancel={closeStudentPicker}
        onOk={saveStudents}
        destroyOnClose
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
          {picker.row
            ? `${picker.row.slot_date} ${String(picker.row.start_time).slice(0, 5)}–${String(picker.row.end_time).slice(0, 5)} · ${picker.row.title || '课程'}`
            : ''}
        </Typography.Paragraph>
        <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 10 }}>
          可多选，已选 {picker.selected.length} 人
        </Typography.Text>
        {picker.loading ? (
          <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>
        ) : picker.options.length ? (
          <Checkbox.Group
            options={picker.options}
            value={picker.selected}
            onChange={(v: any) => setPicker((p: any) => ({ ...p, selected: v.map(Number) }))}
            style={{ display: 'grid', gap: 8, maxHeight: 320, overflowY: 'auto' }}
          />
        ) : <Empty description="暂无可选学员" />}
        <Typography.Paragraph type="secondary" style={{ margin: '12px 0 0', fontSize: 12 }}>
          可全部取消以清空名单，清空后该课程无法打卡、补打卡或学员取消；确定仅更新名单，不触发打卡。已打卡课程需先撤销打卡才能修改。
        </Typography.Paragraph>
      </Modal>

      <Modal
        title="课程打卡"
        open={actionPicker.open}
        footer={null}
        onCancel={() => { if (!actionPicker.submitting) setActionPicker((p: any) => ({ ...p, open: false, row: null })); }}
        destroyOnClose
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
          {actionPicker.row
            ? `${actionPicker.row.slot_date} ${String(actionPicker.row.start_time).slice(0, 5)}–${String(actionPicker.row.end_time).slice(0, 5)} · ${actionPicker.row.title || '课程'} · ${actionPicker.row.teacher_name || ''}`
            : ''}
        </Typography.Paragraph>
        <Space direction="vertical" style={{ width: '100%' }} size={8}>
          {actionPicker.row && Object.keys(TYPE_TEXT).map((type: any) => {
            const available = actionsOf(actionPicker.row).includes(type);
            return (
              <Button
                key={type}
                block
                disabled={!available || actionPicker.submitting}
                onClick={() => runAction(type)}
                style={{
                  height: 'auto', padding: '12px 16px', textAlign: 'left',
                  opacity: available ? 1 : 0.45,
                  borderColor: type === 'teacher_cancel' || type === 'student_cancel' ? '#ffa39e' : '#d9e8a9',
                }}
              >
                <span style={{ display: 'block', fontWeight: 600, fontSize: 14 }}>
                  {TYPE_TEXT[type].title}
                </span>
                <span style={{ display: 'block', color: '#8c8c8c', fontSize: 12, fontWeight: 400, marginTop: 2 }}>
                  {TYPE_TEXT[type].desc}
                </span>
              </Button>
            );
          })}
        </Space>
      </Modal>
    </>
  );
}

/** 统计模块：月视图（每天打卡/课次）+ 天视图明细 + 汇总数字 */
function StatsPanel({ isAdmin, teachers }) {
  const [statMode, setStatMode] = useState('month');
  const [month, setMonth] = useState(dayjs());
  const [semesters, setSemesters] = useState<any[]>([]);
  const [semesterId, setSemesterId] = useState<any>(undefined);
  const [teacherId, setTeacherId] = useState<any>(undefined);
  const [students, setStudents] = useState<any[]>([]);
  const [memberId, setMemberId] = useState<any>(undefined);
  const [data, setData] = useState<any>({ scope: 'month', summary: {}, days: [], details: [], students: [] });
  const [activeDate, setActiveDate] = useState('');
  const detailRef = useRef<any>(null);

  // 「查看课程」：清掉日期筛选、确保按该学员过滤，并滚动到下方课程明细
  const viewCourses = (id: any) => {
    setMemberId(id);
    setActiveDate('');
    detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const load = () => {
    const q: any = statMode === 'semester' ? { semesterId } : { month: month.format('YYYY-MM') };
    if (statMode === 'semester' && !semesterId) return;
    if (teacherId) q.teacherId = teacherId;
    if (memberId) q.memberId = memberId;
    if (statMode === 'month' && activeDate) q.date = activeDate;
    api.checkinStats(q).then(setData).catch(() => {});
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [month, teacherId, memberId, activeDate, statMode, semesterId]);
  useEffect(() => {
    let alive = true;
    api.publicSemesters().then((list: any) => {
      if (alive) setSemesters((list || []).filter((s: any) => Number(s.status) !== 0));
    }).catch(() => {});
    const p = isAdmin ? api.listMembers() : api.teacherStudents();
    p.then((list: any) => { if (alive) setStudents(list || []); }).catch(() => {});
    return () => { alive = false; };
  }, [isAdmin]);
  // 默认落在当前学期：月视图取其开始月，学期视图直接选中它
  useEffect(() => {
    let alive = true;
    api.currentSemester().then((s: any) => {
      if (!alive || !s) return;
      if (s.id) setSemesterId(s.id);
      if (s.start_date) { setMonth(dayjs(s.start_date)); setActiveDate(''); }
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const dayMap: any = {};
  (data.days || []).forEach((d: any) => { dayMap[d.date] = d; });
  const first = month.startOf('month');
  const daysInMonth = month.daysInMonth();
  const lead = first.day(); // 0=周日
  const cells: any[] = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(first.date(d).format('YYYY-MM-DD'));

  const columns: any[] = [
    { title: '日期', dataIndex: 'date', key: 'date', width: 110 },
    { title: '时间', key: 'time', width: 120, render: (_: any, r: any) => `${String(r.start_time).slice(0, 5)}–${String(r.end_time).slice(0, 5)}` },
    { title: '课程', dataIndex: 'title', key: 'title' },
    { title: '教师', dataIndex: 'teacher_name', key: 'teacher_name' },
    {
      title: '打卡状态', key: 'checked', width: 120,
      render: (_: any, r: any) => {
        if (!r.checked) return <Tag color="red" style={{ fontWeight: 600 }}>✗ 未打卡</Tag>;
        return r.checkinType === 'makeup'
          ? <Tag color="gold" style={{ fontWeight: 600 }}>✓ 已补打卡</Tag>
          : <Tag color="green" style={{ fontWeight: 600 }}>✓ 已打卡</Tag>;
      },
    },
    { title: '打卡时间', dataIndex: 'checked_at', key: 'checked_at', render: (v: any) => v || '-' },
    { title: '备注', dataIndex: 'note', key: 'note', render: (v: any) => v || '-' },
  ];

  return (
    <>
      <Typography.Paragraph type="secondary">
        支持按月份或学期查看课程与打卡汇总，可按教师、学员筛选；正常打卡与补打卡分开统计，选中学员后可查看按学员汇总。月视图点击某天可查看当天全部课程（含未打卡）。
      </Typography.Paragraph>
      <Card size="small" style={{ marginBottom: 14 }}>
        <Space wrap>
          <Select style={{ width: 140 }} value={statMode}
            onChange={(v: any) => { setStatMode(v); setActiveDate(''); }}
            options={[{ value: 'month', label: '按月统计' }, { value: 'semester', label: '按学期统计' }]} />
          {statMode === 'month' ? (
            <DatePicker picker="month" value={month} onChange={(v: any) => { if (v) { setMonth(v); setActiveDate(''); } }} allowClear={false} />
          ) : (
            <Select style={{ width: 360 }} showSearch optionFilterProp="label" placeholder="选择学期" value={semesterId} onChange={setSemesterId}
              options={semesters.map((s: any) => ({ value: s.id, label: `${s.name}（${s.start_date} ~ ${s.end_date}）` }))} />
          )}
          {isAdmin && (
            <Select style={{ width: 220 }} showSearch optionFilterProp="label" placeholder="全部教师" allowClear value={teacherId}
              onChange={setTeacherId} options={teachers.map((t: any) => ({ value: t.id, label: t.name }))} />
          )}
          <Select style={{ width: 240 }} showSearch optionFilterProp="label" placeholder="全部学员" allowClear value={memberId}
            onChange={(v: any) => { setMemberId(v || undefined); setActiveDate(''); }}
            options={students.map((m: any) => ({ value: m.id, label: m.name }))} />
        </Space>
      </Card>

      <Row gutter={[12, 12]} style={{ marginBottom: 14 }}>
        <Col span={3}><Card size="small"><Statistic title={data.scope === 'semester' ? '本学期课次' : '本月课次'} value={data.summary.total} suffix="节" /></Card></Col>
        <Col span={3}><Card size="small"><Statistic title="已打卡" value={data.summary.checked} suffix="节" valueStyle={{ color: '#3f8600' }} /></Card></Col>
        <Col span={3}><Card size="small"><Statistic title="打卡" value={data.summary.normal} suffix="节" /></Card></Col>
        <Col span={3}><Card size="small"><Statistic title="补打卡" value={data.summary.makeup} suffix="节" valueStyle={{ color: '#b8860b' }} /></Card></Col>
        <Col span={3}><Card size="small"><Statistic title="学员取消" value={data.summary.student_cancel} suffix="节" valueStyle={{ color: '#cf1322' }} /></Card></Col>
        <Col span={3}><Card size="small"><Statistic title="教师取消" value={data.summary.teacher_cancel} suffix="节" valueStyle={{ color: '#cf1322' }} /></Card></Col>
        <Col span={3}><Card size="small"><Statistic title="未处理" value={data.summary.unchecked} suffix="节" valueStyle={{ color: '#999' }} /></Card></Col>
        <Col span={3}><Card size="small"><Statistic title="打卡率" value={data.summary.rate} suffix="%" /></Card></Col>
      </Row>

      {memberId && (
        <Card size="small" title="按学员统计" style={{ marginBottom: 14 }}
          extra={<Typography.Link onClick={() => { setMemberId(undefined); setActiveDate(''); }}>清除学员筛选</Typography.Link>}>
          <Typography.Title level={5} style={{ marginTop: 0, marginBottom: 10 }}>总体统计</Typography.Title>
          <Table rowKey="memberId" size="small" dataSource={data.students || []} pagination={{ pageSize: 10, showSizeChanger: false }}
            locale={{ emptyText: '所选区间暂无学员课次' }}
            columns={[
              { title: '学员', dataIndex: 'name', key: 'name', width: 140 },
              { title: '课次', dataIndex: 'total', key: 'total', width: 90 },
              { title: '已打卡', dataIndex: 'checked', key: 'checked', width: 90 },
              { title: '打卡', dataIndex: 'normal', key: 'normal', width: 90 },
              { title: '补打卡', dataIndex: 'makeup', key: 'makeup', width: 100 },
              { title: '学员取消', dataIndex: 'student_cancel', key: 'student_cancel', width: 110 },
              { title: '教师取消', dataIndex: 'teacher_cancel', key: 'teacher_cancel', width: 110 },
              { title: '未处理', dataIndex: 'unchecked', key: 'unchecked', width: 90 },
              { title: '打卡率', key: 'rate', width: 100, render: (_: any, r: any) => `${r.rate || 0}%` },
              {
                title: '操作', key: 'action', width: 120,
                render: (_: any, r: any) => (
                  <Typography.Link onClick={() => viewCourses(r.memberId)}>
                    查看课程
                  </Typography.Link>
                ),
              },
            ]} />
          <Typography.Title level={5} style={{ marginTop: 18, marginBottom: 10 }}>每个课程的统计</Typography.Title>
          <Table rowKey={(r: any) => r.courseId || r.title} size="small" dataSource={(data.students || []).find((s: any) => Number(s.memberId) === Number(memberId))?.courses || []} pagination={false}
            locale={{ emptyText: '所选区间暂无课程统计' }}
            columns={[
              { title: '课程', dataIndex: 'title', key: 'title' },
              { title: '课次', dataIndex: 'total', key: 'total', width: 90 },
              { title: '已打卡', dataIndex: 'checked', key: 'checked', width: 90 },
              { title: '打卡', dataIndex: 'normal', key: 'normal', width: 90 },
              { title: '补打卡', dataIndex: 'makeup', key: 'makeup', width: 100 },
              { title: '学员取消', dataIndex: 'student_cancel', key: 'student_cancel', width: 110 },
              { title: '教师取消', dataIndex: 'teacher_cancel', key: 'teacher_cancel', width: 110 },
              { title: '未处理', dataIndex: 'unchecked', key: 'unchecked', width: 90 },
              { title: '打卡率', key: 'rate', width: 100, render: (_: any, r: any) => `${r.rate || 0}%` },
            ]} />
        </Card>
      )}

      {statMode === 'month' ? (
        <Card size="small" title="月视图" style={{ marginBottom: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6 }}>
            {['日', '一', '二', '三', '四', '五', '六'].map((w: any) => (
              <div key={w} style={{ textAlign: 'center', fontSize: 12, color: '#999', padding: '4px 0' }}>{w}</div>
            ))}
            {cells.map((key: any, i: any) => {
              if (!key) return <div key={'e' + i} />;
              const d = dayMap[key];
              const num = Number(key.slice(-2));
              const isToday = key === todayStr();
              return (
                <div key={key} onClick={() => setActiveDate(activeDate === key ? '' : key)}
                  style={{
                    border: activeDate === key ? '2px solid #bfd84f' : '1px solid #eee',
                    borderRadius: 8, padding: 8, minHeight: 62, cursor: 'pointer',
                    background: isToday ? '#f8fbe9' : '#fff',
                  }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{num}</div>
                  {d ? (
                    <div style={{ fontSize: 11, color: '#666', marginTop: 4 }}>
                      课 {d.total} · 打 {d.checked}{d.makeup ? `（补 ${d.makeup}）` : ''}
                      <div style={{ marginTop: 2, color: d.checked === d.total ? '#3f8600' : '#cf1322' }}>
                        {d.total ? `${Math.round(d.checked * 100 / d.total)}%` : '—'}
                      </div>
                    </div>
                  ) : <div style={{ fontSize: 11, color: '#ccc', marginTop: 4 }}>无课</div>}
                </div>
              );
            })}
          </div>
        </Card>
      ) : (
        <Card size="small" title={`每日分布 · ${data.semester?.name || '所选学期'}`} style={{ marginBottom: 14 }}>
          {(data.days || []).length ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {data.days.map((d: any) => (
                <div key={d.date} onClick={() => setActiveDate(activeDate === d.date ? '' : d.date)}
                  style={{
                    border: activeDate === d.date ? '2px solid #bfd84f' : '1px solid #eee',
                    borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontSize: 12,
                  }}>
                  <b>{d.date}</b> 课 {d.total} · 打 {d.checked}{d.makeup ? `（补 ${d.makeup}）` : ''}
                </div>
              ))}
            </div>
          ) : <Typography.Text type="secondary">该学期暂无课程记录</Typography.Text>}
        </Card>
      )}

      <div ref={detailRef} style={{ scrollMarginTop: 16 }}>
        <Card size="small" title={`课程明细（含打卡状态）${activeDate ? ' · ' + activeDate : (data.scope === 'semester' ? ' · 学期' : ' · 本月')}${memberId ? ' · ' + (students.find((m: any) => m.id === memberId)?.name || '所选学员') : ''}`}>
          <Table rowKey="lessonId" dataSource={data.details || []} columns={columns} size="small"
            pagination={{ pageSize: 12, showSizeChanger: false }} locale={{ emptyText: '所选区间暂无课程' }} />
        </Card>
      </div>
    </>
  );
}

export default function Checkins({ user }) {
  // fail-closed：取不到角色时按最小权限 teacher 处理
  const role = user?.role || currentUser()?.role || 'teacher';
  const isAdmin = role === 'admin';
  const [teachers, setTeachers] = useState<any[]>([]);
  useEffect(() => { api.teachers().then(setTeachers).catch(() => {}); }, []);

  return (
    <>
      <Typography.Title level={4} style={{ marginTop: 0 }}>课程打卡</Typography.Title>
      <Tabs items={[
        { key: 'checkin', label: '课程打卡', children: <CheckinPanel user={user} isAdmin={isAdmin} teachers={teachers} /> },
        { key: 'stats', label: '打卡统计', children: <StatsPanel isAdmin={isAdmin} teachers={teachers} /> },
      ]} />
    </>
  );
}
