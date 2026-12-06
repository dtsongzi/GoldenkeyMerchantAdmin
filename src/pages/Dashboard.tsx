import * as echarts from 'echarts';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Row, Col, Card, Statistic, Typography, Empty } from 'antd';
import { api, currentUser } from '../api.ts';
import type { AnyRecord, User } from '../types.ts';

// ---------- ECharts 封装：负责初始化 / 更新 / 自适应 / 销毁 ----------
function EChart({ option, height = 240 }: { option: AnyRecord; height?: number }) {
  const elRef = useRef<any>(null);
  const chartRef = useRef<any>(null);

  useEffect(() => {
    if (!elRef.current) return;
    const chart = echarts.init(elRef.current);
    chartRef.current = chart;
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (chartRef.current && option) chartRef.current.setOption(option, true);
  }, [option]);

  return <div ref={elRef} style={{ width: '100%', height }} />;
}

const C = { gold: '#c9a24b', green: '#3a9d6b', orange: '#d98a3a', red: '#c0504d', axis: '#8a8276', text: '#5a544a' };
const EMPTY_TEACHER_STATS = {
  members: 0, courses: 0, bookings: 0, pendingBookings: 0,
  records: 0, availableSlots: 0, today: 0,
};

function buildOptions(charts: AnyRecord) {
  const dates = (arr: any) => (arr || []).map((d: any) => d.date.slice(5));
  const bookingOption = {
    grid: { left: 32, right: 12, top: 24, bottom: 28 },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: dates(charts.bookingTrend), axisLabel: { fontSize: 10, color: C.axis }, axisLine: { lineStyle: { color: C.axis } } },
    yAxis: { type: 'value', minInterval: 1, axisLabel: { fontSize: 10, color: C.axis }, splitLine: { lineStyle: { color: '#eee7d6' } } },
    series: [{ type: 'bar', data: (charts.bookingTrend || []).map((d: any) => d.count), itemStyle: { color: C.gold, borderRadius: [3, 3, 0, 0] }, barWidth: '55%' }],
  };
  const recordOption = {
    grid: { left: 32, right: 12, top: 24, bottom: 28 },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: dates(charts.recordTrend), axisLabel: { fontSize: 10, color: C.axis }, axisLine: { lineStyle: { color: C.axis } } },
    yAxis: { type: 'value', minInterval: 1, axisLabel: { fontSize: 10, color: C.axis }, splitLine: { lineStyle: { color: '#eee7d6' } } },
    series: [{ type: 'line', smooth: true, symbolSize: 5, data: (charts.recordTrend || []).map((d: any) => d.count), itemStyle: { color: C.green }, lineStyle: { color: C.green, width: 2 }, areaStyle: { color: 'rgba(58,157,107,0.12)' } }],
  };
  const statusOption = {
    tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
    legend: { bottom: 0, textStyle: { fontSize: 11, color: C.text } },
    color: [C.orange, C.green, C.red, C.gold],
    series: [{ type: 'pie', radius: ['42%', '66%'], center: ['50%', '44%'], avoidLabelOverlap: true, label: { fontSize: 11, color: C.text }, data: (charts.statusBreakdown || []).map((d: any) => ({ name: d.name, value: d.value })) }],
  };
  const checkinOption = {
    tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
    legend: { bottom: 0, textStyle: { fontSize: 11, color: C.text } },
    color: [C.green, C.gold, C.red, C.orange],
    series: [{ type: 'pie', radius: ['42%', '66%'], center: ['50%', '44%'], avoidLabelOverlap: true, label: { fontSize: 11, color: C.text }, data: (charts.checkinBreakdown || []).map((d: any) => ({ name: d.name, value: d.value })) }],
  };
  const hBar = (data: any, color: any) => {
    const items = (data || []).slice().reverse();
    return {
      grid: { left: 96, right: 24, top: 10, bottom: 10 },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: { type: 'value', minInterval: 1, axisLabel: { fontSize: 10, color: C.axis }, splitLine: { lineStyle: { color: '#eee7d6' } } },
      yAxis: { type: 'category', data: items.map((d: any) => d.name), axisLabel: { fontSize: 10, color: C.text }, axisLine: { lineStyle: { color: C.axis } } },
      series: [{ type: 'bar', data: items.map((d: any) => d.value), itemStyle: { color, borderRadius: [0, 3, 3, 0] }, barWidth: '55%' }],
    };
  };
  return {
    bookingOption, recordOption, statusOption, checkinOption,
    courseOption: hBar(charts.courseDist, C.gold),
    studentOption: hBar(charts.studentDist, C.orange),
    teacherOption: hBar(charts.teacherWorkload, C.green),
  };
}

export default function Dashboard({ user }: { user?: User | null }) {
  const navigate = useNavigate();
  // fail-closed：取不到角色时按最小权限 teacher 处理
  const role = user?.role || currentUser()?.role || 'teacher';
  const [stats, setStats] = useState<any>(null);
  const [charts, setCharts] = useState<any>(null);

  useEffect(() => {
    if (role === 'admin') {
      api.stats().then(setStats).catch(() => {});
      api.charts().then(setCharts).catch(() => {});
    } else {
      Promise.all([api.teacherStats(), api.teacherCharts()])
        .then(([s, c]) => { setStats(s); setCharts(c); })
        .catch(() => { setStats(EMPTY_TEACHER_STATS); setCharts(null); });
    }
  }, [role]);

  if (!stats) return (
    <>
      <Typography.Title level={4} style={{ marginTop: 0 }}>数据概览</Typography.Title>
      <Empty description="加载中…" />
    </>
  );

  const cards = role === 'admin' ? [
    { l: '会员总数', n: stats.members, to: '/students' },
    { l: '在售课程', n: stats.courses, to: '/courses' },
    { l: '累计预约', n: stats.bookings, to: '/records' },
    { l: '待确认预约', n: stats.pendingBookings, to: '/enrollments?section=booking' },
    { l: '已完成课次', n: stats.records, to: '/records' },
    { l: '可约时段', n: stats.availableSlots, to: '/schedule' },
  ] : [
    { l: '我的学员', n: stats.members, to: '/students' },
    { l: '上架课程', n: stats.courses, to: '/courses' },
    { l: '待审核预约', n: stats.pendingBookings, to: '/enrollments?section=booking' },
    { l: '已完成课次', n: stats.records, to: '/records' },
    { l: '今日课程', n: stats.today, to: '/schedule' },
    { l: '可约时段', n: stats.availableSlots, to: '/schedule' },
  ];
  const opt = charts ? buildOptions(charts) : null;
  // charts 可能尚未返回，必须先判空再取字段
  const chartCards: Array<[string, AnyRecord, number]> = opt ? (role === 'admin' ? [
    ['近 14 天预约趋势', opt.bookingOption, 240],
    ['近 14 天上课趋势', opt.recordOption, 240],
    ['预约状态分布', opt.statusOption, 220],
    ['各课程报名分布', opt.courseOption, 240],
    ['教师总体授课时长(h)', opt.teacherOption, 240],
  ] : [
    ['近 14 天预约趋势', opt.bookingOption, 240],
    ['近 14 天上课趋势', opt.recordOption, 240],
    ['预约状态分布', opt.statusOption, 220],
    ['各课程报名分布', opt.courseOption, 240],
    ['学员课次分布', opt.studentOption, 240],
    ['课次类型分布', opt.checkinOption, 220],
  ]) : [];

  return (
    <>
      <Typography.Title level={4} style={{ marginTop: 0 }}>数据概览</Typography.Title>
      <Typography.Paragraph type="secondary">{role === 'admin' ? '工作室运营核心指标一览（点击卡片可跳转）' : '我的教学概览'}</Typography.Paragraph>

      <Row gutter={[16, 16]}>
        {cards.map((c: any) => (
          <Col key={c.l} xs={12} sm={8} lg={4}>
            <Card hoverable className="stat-click" onClick={() => navigate(c.to)} styles={{ body: { padding: '18px 20px' } }}>
              <Statistic title={c.l} value={c.n} styles={{ content: { color: '#a8843a', fontWeight: 700 } }} />
            </Card>
          </Col>
        ))}
      </Row>

      {charts ? (
        <div className="chart-grid">
          {chartCards.map(([title, option, height]) => (
            <Card key={title} size="small" title={title} className="chart-card">
              <EChart option={option} height={height} />
            </Card>
          ))}
        </div>
      ) : (
        <Card size="small" style={{ marginTop: 16 }}>
          <Empty description={`图表数据加载中…（若长时间空白，请确认后端 /goldenkey/api/${role === 'admin' ? 'admin' : 'teacher'}/charts 正常）`} />
        </Card>
      )}
    </>
  );
}
