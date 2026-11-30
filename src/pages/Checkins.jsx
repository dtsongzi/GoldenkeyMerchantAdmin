import { useEffect, useState } from 'react';
import {
  Tabs, Table, Tag, Button, Space, Typography, Card, DatePicker, Select, Statistic, Row, Col, App as AntApp,
} from 'antd';
import dayjs from 'dayjs';
import { api, currentUser } from '../api.js';

const todayStr = () => dayjs().format('YYYY-MM-DD');

function LessonStatus({ s }) {
  if (s === 'normal') return <Tag color="green">正常</Tag>;
  if (s === 'leave') return <Tag color="orange">请假</Tag>;
  if (s === 'suspended') return <Tag>停课</Tag>;
  return <Tag>{s}</Tag>;
}

/** 打卡模块：展示教师课程（只读），仅当天课程显示打卡按钮 */
function CheckinPanel({ user, isAdmin, teachers }) {
  const { message, modal } = AntApp.useApp();
  // 默认按当前学期查课；没有当前学期时退回前后 30 天（与小程序打卡页一致）
  const fallbackRange = () => [dayjs().subtract(30, 'day'), dayjs().add(30, 'day')];
  const [range, setRange] = useState(fallbackRange);
  const [teacherId, setTeacherId] = useState(isAdmin ? undefined : (user?.teacherId || undefined));
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);

  const load = (nextRange = range) => {
    const q = {
      from: nextRange && nextRange[0] ? nextRange[0].format('YYYY-MM-DD') : todayStr(),
      to: nextRange && nextRange[1] ? nextRange[1].format('YYYY-MM-DD') : todayStr(),
    };
    if (teacherId) q.teacherId = teacherId;
    setLoading(true);
    api.checkinLessons(q).then(setList).catch((e) => { message.error(e.message || '加载失败'); setList([]); })
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    let alive = true;
    api.currentSemester().then((s) => {
      if (!alive) return;
      const r = s && s.start_date && s.end_date
        ? [dayjs(s.start_date), dayjs(s.end_date)]
        : fallbackRange();
      setRange(r);
      load(r);
    }).catch(() => { if (alive) load(range); });
    return () => { alive = false; };
    /* eslint-disable-next-line */
  }, [teacherId]);

  const doCheckin = (row, makeup) => {
    modal.confirm({
      title: `确认${makeup ? '补打卡' : '打卡'}：${row.title || '课程'}？`,
      content: `${row.slot_date} ${String(row.start_time).slice(0, 5)}–${String(row.end_time).slice(0, 5)} · ${row.teacher_name || ''}${makeup ? '（非当天课程，按补打卡记录）' : ''}`,
      okText: `确认${makeup ? '补打卡' : '打卡'}`, cancelText: '取消',
      onOk: async () => {
        try {
          const r = await api.doCheckin(row.id);
          message.success(r && r.already ? '该课程已打过卡' : (makeup ? '补打卡成功' : '打卡成功'));
          load();
        } catch (e) { message.error(e.message || (makeup ? '补打卡失败' : '打卡失败')); }
      },
    });
  };

  const undo = (row) => {
    modal.confirm({
      title: '撤销这次打卡？', okText: '撤销', cancelText: '取消', okButtonProps: { danger: true },
      onOk: async () => {
        try { await api.undoCheckin(row.id); message.success('已撤销'); load(); }
        catch (e) { message.error(e.message || '撤销失败'); }
      },
    });
  };

  const columns = [
    { title: '日期', dataIndex: 'slot_date', key: 'slot_date', width: 110 },
    {
      title: '时间', key: 'time', width: 140,
      render: (_, r) => `${String(r.start_time).slice(0, 5)}–${String(r.end_time).slice(0, 5)}`,
    },
    { title: '课程', dataIndex: 'title', key: 'title', render: (v) => v || '-' },
    { title: '教师', dataIndex: 'teacher_name', key: 'teacher_name', render: (v) => v || '-' },
    { title: '琴房', dataIndex: 'classroom_name', key: 'classroom_name', render: (v) => v || '-' },
    {
      title: '学员', key: 'students', width: 160,
      render: (_, r) => (r.students && r.students.length ? r.students.map((s) => s.name).join('、') : '-'),
    },
    { title: '状态', dataIndex: 'lesson_status', key: 'lesson_status', width: 80, render: (v) => <LessonStatus s={v} /> },
    {
      title: '打卡', key: 'checkin', width: 160, fixed: 'right',
      render: (_, r) => {
        if (r.checked) {
          return (
            <Space size={4}>
              <Tag color={r.checkinType === 'makeup' ? 'gold' : 'blue'}>
                {r.checkinType === 'makeup' ? '已补打卡' : '已打卡'}
              </Tag>
              <Button size="small" type="link" onClick={() => undo(r)}>撤销</Button>
            </Space>
          );
        }
        if (r.canCheckin) return <Button size="small" type="primary" onClick={() => doCheckin(r, false)}>打卡</Button>;
        if (r.canMakeup) return <Button size="small" onClick={() => doCheckin(r, true)}>补打卡</Button>;
        return (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {r.inCurrentSemester === false ? '非当前学期' : '—'}
          </Typography.Text>
        );
      },
    },
  ];

  return (
    <>
      <Typography.Paragraph type="secondary">
        默认展示当前学期内的课程（只读）；可手动调整日期范围。仅当前学期、状态正常且已指定学员的课程可打卡：当天显示「打卡」，非当天显示「补打卡」。两者除展示与管理员统计外规则完全一致，均累加学员已上课时。
      </Typography.Paragraph>
      <Card size="small" style={{ marginBottom: 14 }}>
        <Space wrap>
          <DatePicker.RangePicker value={range} onChange={setRange} allowClear={false} />
          {isAdmin && (
            <Select style={{ width: 160 }} placeholder="全部教师" allowClear value={teacherId}
              onChange={setTeacherId} options={teachers.map((t) => ({ value: t.id, label: t.name }))} />
          )}
          <Button type="primary" onClick={load}>查询</Button>
        </Space>
      </Card>
      <Table rowKey="id" dataSource={list} columns={columns} loading={loading} size="small"
        pagination={{ pageSize: 15, showSizeChanger: false }} scroll={{ x: 1000 }}
        locale={{ emptyText: '所选区间暂无课程' }} />
    </>
  );
}

/** 统计模块：月视图（每天打卡/课次）+ 天视图明细 + 汇总数字 */
function StatsPanel({ isAdmin, teachers }) {
  const [statMode, setStatMode] = useState('month');
  const [month, setMonth] = useState(dayjs());
  const [semesters, setSemesters] = useState([]);
  const [semesterId, setSemesterId] = useState(undefined);
  const [teacherId, setTeacherId] = useState(undefined);
  const [data, setData] = useState({ scope: 'month', summary: { total: 0, checked: 0, normal: 0, makeup: 0, unchecked: 0, rate: 0 }, days: [], details: [] });
  const [activeDate, setActiveDate] = useState('');

  const load = () => {
    const q = statMode === 'semester' ? { semesterId } : { month: month.format('YYYY-MM') };
    if (statMode === 'semester' && !semesterId) return;
    if (teacherId) q.teacherId = teacherId;
    if (statMode === 'month' && activeDate) q.date = activeDate;
    api.checkinStats(q).then(setData).catch(() => {});
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [month, teacherId, activeDate, statMode, semesterId]);
  useEffect(() => {
    let alive = true;
    api.publicSemesters().then((list) => {
      if (alive) setSemesters((list || []).filter((s) => Number(s.status) !== 0));
    }).catch(() => {});
    return () => { alive = false; };
  }, []);
  // 默认落在当前学期：月视图取其开始月，学期视图直接选中它
  useEffect(() => {
    let alive = true;
    api.currentSemester().then((s) => {
      if (!alive || !s) return;
      if (s.id) setSemesterId(s.id);
      if (s.start_date) { setMonth(dayjs(s.start_date)); setActiveDate(''); }
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const dayMap = {};
  (data.days || []).forEach((d) => { dayMap[d.date] = d; });
  const first = month.startOf('month');
  const daysInMonth = month.daysInMonth();
  const lead = first.day(); // 0=周日
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(first.date(d).format('YYYY-MM-DD'));

  const columns = [
    { title: '日期', dataIndex: 'date', key: 'date', width: 110 },
    { title: '时间', key: 'time', width: 120, render: (_, r) => `${String(r.start_time).slice(0, 5)}–${String(r.end_time).slice(0, 5)}` },
    { title: '课程', dataIndex: 'title', key: 'title' },
    { title: '教师', dataIndex: 'teacher_name', key: 'teacher_name' },
    {
      title: '打卡状态', key: 'checked', width: 120,
      render: (_, r) => {
        if (!r.checked) return <Tag color="red" style={{ fontWeight: 600 }}>✗ 未打卡</Tag>;
        return r.checkinType === 'makeup'
          ? <Tag color="gold" style={{ fontWeight: 600 }}>✓ 已补打卡</Tag>
          : <Tag color="green" style={{ fontWeight: 600 }}>✓ 已打卡</Tag>;
      },
    },
    { title: '打卡时间', dataIndex: 'checked_at', key: 'checked_at', render: (v) => v || '-' },
    { title: '备注', dataIndex: 'note', key: 'note', render: (v) => v || '-' },
  ];

  return (
    <>
      <Typography.Paragraph type="secondary">
        支持按月份或学期查看课程与打卡汇总，正常打卡与补打卡分开统计；月视图点击某天可查看当天全部课程（含未打卡）。
      </Typography.Paragraph>
      <Card size="small" style={{ marginBottom: 14 }}>
        <Space wrap>
          <Select style={{ width: 110 }} value={statMode}
            onChange={(v) => { setStatMode(v); setActiveDate(''); }}
            options={[{ value: 'month', label: '按月统计' }, { value: 'semester', label: '按学期统计' }]} />
          {statMode === 'month' ? (
            <DatePicker picker="month" value={month} onChange={(v) => { if (v) { setMonth(v); setActiveDate(''); } }} allowClear={false} />
          ) : (
            <Select style={{ width: 220 }} placeholder="选择学期" value={semesterId} onChange={setSemesterId}
              options={semesters.map((s) => ({ value: s.id, label: `${s.name}（${s.start_date} ~ ${s.end_date}）` }))} />
          )}
          {isAdmin && (
            <Select style={{ width: 160 }} placeholder="全部教师" allowClear value={teacherId}
              onChange={setTeacherId} options={teachers.map((t) => ({ value: t.id, label: t.name }))} />
          )}
        </Space>
      </Card>

      <Row gutter={[12, 12]} style={{ marginBottom: 14 }}>
        <Col span={4}><Card size="small"><Statistic title={data.scope === 'semester' ? '本学期课次' : '本月课次'} value={data.summary.total} suffix="节" /></Card></Col>
        <Col span={4}><Card size="small"><Statistic title="已打卡" value={data.summary.checked} suffix="节" valueStyle={{ color: '#3f8600' }} /></Card></Col>
        <Col span={4}><Card size="small"><Statistic title="正常打卡" value={data.summary.normal} suffix="节" /></Card></Col>
        <Col span={4}><Card size="small"><Statistic title="补打卡" value={data.summary.makeup} suffix="节" valueStyle={{ color: '#b8860b' }} /></Card></Col>
        <Col span={4}><Card size="small"><Statistic title="未打卡" value={data.summary.unchecked} suffix="节" valueStyle={{ color: '#cf1322' }} /></Card></Col>
        <Col span={4}><Card size="small"><Statistic title="打卡率" value={data.summary.rate} suffix="%" /></Card></Col>
      </Row>

      {statMode === 'month' ? (
        <Card size="small" title="月视图" style={{ marginBottom: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6 }}>
            {['日', '一', '二', '三', '四', '五', '六'].map((w) => (
              <div key={w} style={{ textAlign: 'center', fontSize: 12, color: '#999', padding: '4px 0' }}>{w}</div>
            ))}
            {cells.map((key, i) => {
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
              {data.days.map((d) => (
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

      <Card size="small" title={`课程明细（含打卡状态）${activeDate ? ' · ' + activeDate : (data.scope === 'semester' ? ' · 学期' : ' · 本月')}`}>
        <Table rowKey="lessonId" dataSource={data.details || []} columns={columns} size="small"
          pagination={{ pageSize: 12, showSizeChanger: false }} locale={{ emptyText: '所选区间暂无课程' }} />
      </Card>
    </>
  );
}

export default function Checkins({ user }) {
  const { message } = AntApp.useApp();
  const role = user?.role || currentUser()?.role || 'admin';
  const isAdmin = role === 'admin';
  const [teachers, setTeachers] = useState([]);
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
