import * as echarts from 'echarts';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Tabs, Card, Row, Col, Statistic, Table, Tag, Button, Space, Select, Input, DatePicker,
  Popconfirm, App as AntApp, Typography, Switch, Alert, Modal, Descriptions, Tooltip,
} from 'antd';
import {
  ReloadOutlined, HddOutlined, CloudUploadOutlined, DownloadOutlined, DeleteOutlined,
  LineChartOutlined, BugOutlined, LinkOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, trackEvent } from '../api.ts';
import type { AnyRecord } from '../types.ts';

const { RangePicker } = DatePicker;
const { Text, Paragraph } = Typography;

function EChart({ option, height = 260 }: { option: AnyRecord; height?: number }) {
  const elRef = useRef<any>(null);
  const chartRef = useRef<any>(null);
  useEffect(() => {
    if (!elRef.current) return undefined;
    const chart = echarts.init(elRef.current);
    chartRef.current = chart;
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('resize', onResize); chart.dispose(); chartRef.current = null; };
  }, []);
  useEffect(() => { if (chartRef.current && option) chartRef.current.setOption(option, true); }, [option]);
  return <div ref={elRef} style={{ width: '100%', height }} />;
}

const fmtMs = (v: any) => `${Number(v || 0).toFixed(Number(v) < 10 ? 1 : 0)} ms`;
const fmtBytes = (n: any) => {
  const b = Number(n || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1048576).toFixed(1)} MB`;
};
const fmtUptime = (sec: any) => {
  const s = Number(sec || 0);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} 天 ${h} 小时` : `${h} 小时 ${m} 分`;
};
const HOURS = [
  { value: 1, label: '最近 1 小时' }, { value: 6, label: '最近 6 小时' },
  { value: 24, label: '最近 24 小时' }, { value: 72, label: '最近 3 天' },
  { value: 168, label: '最近 7 天' }, { value: 720, label: '最近 30 天' },
];
const SOURCE_TAG: Record<string, { text: string; color: string }> = { admin: { text: '管理后台', color: 'gold' }, miniprogram: { text: '小程序', color: 'blue' } };

function Metric({ title, value, suffix, color, hint }: {
  title: string; value: any; suffix?: string; color?: string; hint?: string;
}) {
  return (
    <Card size="small" styles={{ body: { padding: '14px 18px' } }}>
      <div style={{ color: '#7a7167', fontSize: 13 }}>{title}</div>
      <div style={{ color: color || '#3c3730', fontSize: 26, fontWeight: 700, lineHeight: '36px' }}>
        {value}<span style={{ fontSize: 13, fontWeight: 400, marginLeft: 5 }}>{suffix}</span>
      </div>
      {hint && <div style={{ color: '#a49b8d', fontSize: 11 }}>{hint}</div>}
    </Card>
  );
}

export default function Ops() {
  const { message } = AntApp.useApp();
  const [tab, setTab] = useState('overview');
  const [auto, setAuto] = useState(false);
  const [loading, setLoading] = useState(false);

  const [overview, setOverview] = useState<any>(null);
  const [apiStats, setApiStats] = useState<any>(null);
  const [apiTrend, setApiTrend] = useState<any>(null);
  const [slow, setSlow] = useState({ rows: [], total: 0 });
  const [tracks, setTracks] = useState({ rows: [], total: 0 });
  const [trackStats, setTrackStats] = useState<any>(null);
  const [audit, setAudit] = useState({ rows: [], total: 0 });
  const [backups, setBackups] = useState({ rows: [], dir: '', ready: false });

  const [hours, setHours] = useState(24);
  const [apiKeyword, setApiKeyword] = useState('');
  const [minMs, setMinMs] = useState(1000);
  const [slowPage, setSlowPage] = useState(1);
  const [trackEventName, setTrackEventName] = useState('');
  const [trackSource, setTrackSource] = useState('');
  const [trackKeyword, setTrackKeyword] = useState('');
  const [trackRange, setTrackRange] = useState<any>(null);
  const [trackPage, setTrackPage] = useState(1);
  const [trackDays, setTrackDays] = useState(7);
  const [auditPage, setAuditPage] = useState(1);
  const [backingUp, setBackingUp] = useState(false);
  const [backupResult, setBackupResult] = useState<any>(null);

  const loadOverview = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try { setOverview(await api.opsOverview()); }
    catch (e: any) { if (!quiet) message.error(e.message); }
    finally { if (!quiet) setLoading(false); }
  }, [message]);
  const loadApi = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const [stats, trend] = await Promise.all([
        api.opsApiStats({ hours, keyword: apiKeyword }), api.opsApiTrend({ hours }),
      ]);
      setApiStats(stats); setApiTrend(trend);
    } catch (e: any) { if (!quiet) message.error(e.message); }
    finally { if (!quiet) setLoading(false); }
  }, [hours, apiKeyword, message]);
  const loadSlow = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try { setSlow(await api.opsSlowRequests({ hours, minMs, page: slowPage, pageSize: 20 })); }
    catch (e: any) { if (!quiet) message.error(e.message); }
    finally { if (!quiet) setLoading(false); }
  }, [hours, minMs, slowPage, message]);
  const loadTracks = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const [rows, stats] = await Promise.all([
        api.opsTracks({
          page: trackPage, pageSize: 20, event: trackEventName, source: trackSource, keyword: trackKeyword,
          from: trackRange?.[0]?.format('YYYY-MM-DD') || '', to: trackRange?.[1]?.format('YYYY-MM-DD') || '',
        }),
        api.opsTrackStats({ days: trackDays }),
      ]);
      setTracks(rows); setTrackStats(stats);
    } catch (e: any) { if (!quiet) message.error(e.message); }
    finally { if (!quiet) setLoading(false); }
  }, [trackPage, trackEventName, trackSource, trackKeyword, trackRange, trackDays, message]);
  const loadAudit = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try { setAudit(await api.opsAudit({ page: auditPage, pageSize: 20 })); }
    catch (e: any) { if (!quiet) message.error(e.message); }
    finally { if (!quiet) setLoading(false); }
  }, [auditPage, message]);
  const loadBackups = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try { setBackups(await api.opsBackups()); }
    catch (e: any) { if (!quiet) message.error(e.message); }
    finally { if (!quiet) setLoading(false); }
  }, [message]);

  const refresh = useCallback((quiet = false) => {
    if (tab === 'overview') return loadOverview(quiet);
    if (tab === 'api') return loadApi(quiet);
    if (tab === 'slow') return loadSlow(quiet);
    if (tab === 'tracks') return loadTracks(quiet);
    if (tab === 'backups') return loadBackups(quiet);
    return loadAudit(quiet);
  }, [tab, loadOverview, loadApi, loadSlow, loadTracks, loadBackups, loadAudit]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!auto) return undefined;
    const timer = setInterval(() => refresh(true), 15000);
    return () => clearInterval(timer);
  }, [auto, refresh]);

  const doBackup = async () => {
    setBackingUp(true);
    setBackupResult(null);
    try {
      const res = await api.opsCreateBackup();
      setBackupResult({ ok: true, text: `已生成 ${res.file}\n\n${res.output || ''}` });
      message.success('数据库备份已生成');
      trackEvent('backup_create', { ok: true });
      loadBackups(true);
    } catch (e: any) {
      setBackupResult({ ok: false, text: `${e.message}\n\n${e.output || e.detail || ''}` });
      trackEvent('backup_create', { ok: false });
    } finally { setBackingUp(false); }
  };
  const doDownload = async (name: any) => {
    try { await api.opsDownloadBackup(name); message.success('备份下载已开始'); trackEvent('backup_download', { name }); }
    catch (e: any) { message.error(e.message); }
  };
  const doDelete = async (name: any) => {
    try {
      await api.opsDeleteBackup(name);
      message.success('已删除备份');
      trackEvent('backup_delete', { name });
      loadBackups(true);
    } catch (e: any) { message.error(e.message); }
  };

  // ---------- 概览 ----------
  const trendOption = {
    grid: { left: 44, right: 44, top: 34, bottom: 28 },
    tooltip: { trigger: 'axis' },
    legend: { top: 0, textStyle: { fontSize: 11, color: '#5a544a' } },
    xAxis: {
      type: 'category', data: (apiTrend?.rows || []).map((r: any) => String(r.t).slice(11) || r.t),
      axisLabel: { fontSize: 10, color: '#8a8276' }, axisLine: { lineStyle: { color: '#8a8276' } },
    },
    yAxis: [
      { type: 'value', minInterval: 1, axisLabel: { fontSize: 10, color: '#8a8276' }, splitLine: { lineStyle: { color: '#eee7d6' } } },
      { type: 'value', axisLabel: { fontSize: 10, formatter: '{value}ms', color: '#8a8276' }, splitLine: { show: false } },
    ],
    series: [
      { name: '请求数', type: 'bar', data: (apiTrend?.rows || []).map((r: any) => r.cnt), itemStyle: { color: '#c9a24b', borderRadius: [3, 3, 0, 0] }, barWidth: '50%' },
      { name: '平均耗时', type: 'line', yAxisIndex: 1, smooth: true, symbolSize: 4, data: (apiTrend?.rows || []).map((r: any) => r.avgMs), itemStyle: { color: '#3a9d6b' }, lineStyle: { width: 2 } },
    ],
  };
  const trackTrendOption = {
    grid: { left: 36, right: 14, top: 24, bottom: 28 },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: (trackStats?.trend || []).map((r: any) => String(r.t).slice(5)), axisLabel: { fontSize: 10, color: '#8a8276' } },
    yAxis: { type: 'value', minInterval: 1, axisLabel: { fontSize: 10, color: '#8a8276' }, splitLine: { lineStyle: { color: '#eee7d6' } } },
    series: [{ type: 'line', smooth: true, data: (trackStats?.trend || []).map((r: any) => r.cnt), itemStyle: { color: '#7f9c3a' }, areaStyle: { color: 'rgba(127,156,58,.12)' } }],
  };

  const overviewTab = (
    <div>
      <Row gutter={[12, 12]}>
        <Col span={6}><Metric title="服务运行时间" value={fmtUptime(overview?.runtime?.uptimeSec)} hint={`Node ${overview?.runtime?.node || '-'} · PID ${overview?.runtime?.pid || '-'}`} /></Col>
        <Col span={6}><Metric title="内存占用 (RSS)" value={overview?.runtime?.memoryMb?.rss ?? '-'} suffix="MB" hint={`堆 ${overview?.runtime?.memoryMb?.heapUsed ?? '-'} / ${overview?.runtime?.memoryMb?.heapTotal ?? '-'} MB`} /></Col>
        <Col span={6}><Metric title="数据库" value={overview?.db?.ok ? '正常' : '异常'} color={overview?.db?.ok ? '#3a9d6b' : '#c0504d'} hint={overview?.db?.version || ''} /></Col>
        <Col span={6}><Metric title="今日错误" value={overview?.errorsToday ?? '-'} color="#c0504d" hint="来自错误日志（error 级）" /></Col>
        <Col span={6}><Metric title="24h 请求数" value={overview?.api?.requests24h ?? '-'} hint={`慢请求 ${overview?.api?.slowRequests ?? '-'} 条`} /></Col>
        <Col span={6}><Metric title="平均耗时" value={fmtMs(overview?.api?.avgMs)} hint={`P95 ${fmtMs(overview?.api?.p95Ms)} · 峰值 ${fmtMs(overview?.api?.maxMs)}`} /></Col>
        <Col span={6}><Metric title="4xx / 5xx" value={`${overview?.api?.errors4xx ?? '-'} / ${overview?.api?.errors5xx ?? '-'}`} color="#d98a3a" hint="24 小时窗口" /></Col>
        <Col span={6}><Metric title="今日埋点" value={overview?.tracksToday ?? '-'} hint={`访客数（近似） ${overview?.tracksUvToday ?? '-'}`} /></Col>
      </Row>

      <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
        <Col span={16}>
          <Card size="small" title={<Space><LineChartOutlined /> 接口请求趋势（按小时）</Space>} styles={{ body: { padding: 12 } }}>
            <EChart option={trendOption} height={250} />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small" title="备份状态" styles={{ body: { padding: 16 } }}>
            <Descriptions column={1} size="small" items={[
              { key: 'dir', label: '目录', children: <Text copyable style={{ fontSize: 12 }}>{overview?.backup?.dir || '-'}</Text> },
              { key: 'ready', label: '环境', children: overview?.backup?.ready ? <Tag color="green">就绪</Tag> : <Tag color="red">未就绪</Tag> },
              { key: 'script', label: '备份脚本', children: overview?.backup?.scriptReady ? '已安装' : '缺失' },
              { key: 'dump', label: 'mysqldump', children: overview?.backup?.dumpReady ? '可用' : '未安装' },
              { key: 'count', label: '备份数', children: `${overview?.backup?.total ?? '-'} 份` },
              { key: 'latest', label: '最近备份', children: overview?.backup?.latest?.name || '暂无' },
            ]} />
            {!overview?.backup?.ready && (
              <Alert type="warning" showIcon style={{ marginTop: 12 }} message="备份不可用"
                description="请确认 backup.sh 随服务端下发、服务器已安装 mysql-client，且部署账号对备份目录有写权限。" />
            )}
          </Card>
        </Col>
      </Row>
      <Row style={{ marginTop: 12 }}>
        <Col span={24}>
          <Card size="small" title="埋点事件趋势（近 7 天）" styles={{ body: { padding: 12 } }}>
            <EChart option={trackTrendOption} height={200} />
          </Card>
        </Col>
      </Row>
    </div>
  );

  // ---------- 接口耗时 ----------
  const routeOption = {
    grid: { left: 200, right: 32, top: 12, bottom: 20 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: { type: 'value', axisLabel: { fontSize: 10, color: '#8a8276' }, splitLine: { lineStyle: { color: '#eee7d6' } } },
    yAxis: {
      type: 'category', data: (apiStats?.rows || []).slice(0, 10).map((r: any) => `${r.method} ${r.path}`).reverse(),
      axisLabel: { fontSize: 10, color: '#5a544a', width: 190, overflow: 'truncate' },
    },
    series: [{
      type: 'bar', data: (apiStats?.rows || []).slice(0, 10).map((r: any) => r.avgMs).reverse(),
      itemStyle: { color: '#c9a24b', borderRadius: [0, 3, 3, 0] }, barWidth: '55%',
    }],
  };
  const apiTab = (
    <div>
      <Space wrap style={{ marginBottom: 12 }}>
        <Select value={hours} onChange={setHours} options={HOURS} style={{ width: 160 }} />
        <Input.Search allowClear placeholder="搜索接口路径" style={{ width: 280 }} onSearch={setApiKeyword} />
        <Text type="secondary">共 {apiStats?.total ?? 0} 次请求 · 整体 P95 {fmtMs(apiStats?.p95Ms)}</Text>
      </Space>
      <Card size="small" styles={{ body: { padding: 12 } }}>
        <EChart option={routeOption} height={Math.max(220, Math.min(420, (apiStats?.rows || []).length * 24))} />
      </Card>
      <Table
        style={{ marginTop: 12 }} size="small" rowKey={(r: any) => `${r.method} ${r.path}`}
        dataSource={apiStats?.rows || []} loading={loading} scroll={{ x: 900 }}
        columns={[
          { title: '方法', dataIndex: 'method', width: 80, render: (v: any) => <Tag color={v === 'GET' ? 'blue' : v === 'POST' ? 'green' : 'gold'}>{v}</Tag> },
          { title: '接口', dataIndex: 'path', ellipsis: true, render: (v: any) => <Text copyable style={{ fontSize: 12 }}>{v}</Text> },
          { title: '请求数', dataIndex: 'cnt', width: 100, sorter: (a: any, b: any) => a.cnt - b.cnt },
          { title: '平均', dataIndex: 'avgMs', width: 100, render: fmtMs, sorter: (a: any, b: any) => a.avgMs - b.avgMs },
          { title: 'P95 近似', dataIndex: 'maxMs', width: 110, render: (v: any) => `峰值 ${fmtMs(v)}` },
          { title: '慢请求', dataIndex: 'slow', width: 90, render: (v: any) => <Tag color={v > 0 ? 'orange' : 'default'}>{v}</Tag> },
          { title: '4xx / 5xx', width: 110, render: (_: any, r: any) => `${r.e4 || 0} / ${r.e5 || 0}` },
        ]}
        pagination={false}
      />
    </div>
  );

  // ---------- 慢请求 ----------
  const slowTab = (
    <div>
      <Space wrap style={{ marginBottom: 12 }}>
        <Select value={hours} onChange={(v: any) => { setHours(v); setSlowPage(1); }} options={HOURS} style={{ width: 160 }} />
        <Select value={minMs} onChange={(v: any) => { setMinMs(v); setSlowPage(1); }} style={{ width: 150 }} options={[
          { value: 500, label: '≥ 500 ms' }, { value: 1000, label: '≥ 1 秒' },
          { value: 3000, label: '≥ 3 秒' }, { value: 5000, label: '≥ 5 秒' },
        ]} />
        <Text type="secondary">共 {slow.total} 条慢请求，按耗时倒序</Text>
      </Space>
      <Table size="small" rowKey="id" dataSource={slow.rows} loading={loading} scroll={{ x: 900 }}
        columns={[
          { title: '耗时', dataIndex: 'duration_ms', width: 100, render: (v: any) => <Text strong type={v >= 3000 ? 'danger' : undefined}>{fmtMs(v)}</Text> },
          { title: '时间', dataIndex: 'created_at', width: 170, render: (v: any) => dayjs(v).format('MM-DD HH:mm:ss') },
          { title: '接口', dataIndex: 'path', ellipsis: true, render: (v: any, r: any) => `${r.method} ${v}` },
          { title: '状态', dataIndex: 'status', width: 80, render: (v: any) => <Tag color={v >= 500 ? 'red' : v >= 400 ? 'orange' : 'green'}>{v}</Tag> },
          { title: '角色', dataIndex: 'role', width: 90, render: (v: any) => v || '-' },
          { title: '操作者', dataIndex: 'user_id', width: 120, render: (v: any) => v || '-' },
          { title: 'IP', dataIndex: 'ip', width: 140, render: (v: any) => v || '-' },
        ]}
        pagination={{ current: slowPage, pageSize: 20, total: slow.total, showTotal: (t: any) => `共 ${t} 条`, onChange: setSlowPage }}
      />
    </div>
  );

  // ---------- 埋点 ----------
  const trackOption = {
    grid: { left: 130, right: 28, top: 12, bottom: 20 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: { type: 'value', minInterval: 1, axisLabel: { fontSize: 10, color: '#8a8276' }, splitLine: { lineStyle: { color: '#eee7d6' } } },
    yAxis: {
      type: 'category', data: (trackStats?.top || []).slice(0, 8).map((r: any) => r.event).reverse(),
      axisLabel: { fontSize: 10, color: '#5a544a' },
    },
    series: [{ type: 'bar', data: (trackStats?.top || []).slice(0, 8).map((r: any) => r.cnt).reverse(), itemStyle: { color: '#7f9c3a', borderRadius: [0, 3, 3, 0] }, barWidth: '55%' }],
  };
  const tracksTab = (
    <div>
      <Space wrap style={{ marginBottom: 12 }}>
        <Select allowClear placeholder="全部事件" style={{ width: 180 }} value={trackEventName || undefined}
          onChange={(v: any) => { setTrackEventName(v || ''); setTrackPage(1); }}
          options={(trackStats?.top || []).map((r: any) => ({ value: r.event, label: `${r.event} (${r.cnt})` }))} />
        <Select allowClear placeholder="全部来源" style={{ width: 150 }} value={trackSource || undefined}
          onChange={(v: any) => { setTrackSource(v || ''); setTrackPage(1); }}
          options={[{ value: 'admin', label: '管理后台' }, { value: 'miniprogram', label: '小程序' }]} />
        <RangePicker value={trackRange} onChange={(v: any) => { setTrackRange(v); setTrackPage(1); }} />
        <Input.Search allowClear placeholder="搜索页面 / 属性 / 用户" style={{ width: 260 }}
          onSearch={(v: any) => { setTrackKeyword(v || ''); setTrackPage(1); }} />
        <Select value={trackDays} onChange={setTrackDays} style={{ width: 120 }} options={[
          { value: 1, label: '近 1 天' }, { value: 7, label: '近 7 天' }, { value: 30, label: '近 30 天' },
        ]} />
      </Space>
      <Card size="small" styles={{ body: { padding: 12 } }}>
        <EChart option={trackOption} height={Math.max(200, Math.min(360, (trackStats?.top || []).length * 32))} />
      </Card>
      <Table style={{ marginTop: 12 }} size="small" rowKey="id" dataSource={tracks.rows} loading={loading} scroll={{ x: 1000 }}
        expandable={{ expandedRowRender: (r: any) => (
          <pre style={{ margin: 0, background: '#f7f7f7', padding: 10, borderRadius: 6, fontSize: 12, whiteSpace: 'pre-wrap' }}>
            {(() => { try { return JSON.stringify(JSON.parse(r.props || '{}'), null, 2); } catch { return r.props || '（无）'; } })()}
          </pre>
        ) }}
        columns={[
          { title: '时间', dataIndex: 'created_at', width: 165, render: (v: any) => dayjs(v).format('MM-DD HH:mm:ss') },
          { title: '事件', dataIndex: 'event', width: 160, render: (v: any) => <Tag color="green">{v}</Tag> },
          { title: '来源', dataIndex: 'source', width: 110, render: (v: any) => <Tag color={SOURCE_TAG[v]?.color || 'default'}>{SOURCE_TAG[v]?.text || v}</Tag> },
          { title: '页面', dataIndex: 'page', ellipsis: true, render: (v: any) => <Text style={{ fontSize: 12 }}>{v || '-'}</Text> },
          { title: '角色 / 用户', width: 150, render: (_: any, r: any) => `${r.role || '-'} / ${r.user_id || '-'}` },
          { title: 'IP', dataIndex: 'ip', width: 130, render: (v: any) => v || '-' },
        ]}
        pagination={{ current: trackPage, pageSize: 20, total: tracks.total, showTotal: (t: any) => `共 ${t} 条`, onChange: setTrackPage }}
      />
    </div>
  );

  // ---------- 备份 ----------
  const backupsTab = (
    <div>
      <Alert type="info" showIcon style={{ marginBottom: 12 }}
        message="备份由服务端调用仓库自带的 backup.sh 生成（mysqldump 单事务 + gzip + sha256，保留 14 天）"
        description="建议同时在 ECS 配 crontab 定时备份；这里可随时手动补一份并直接下载。下载/删除均记入操作审计。" />
      <Space wrap style={{ marginBottom: 12 }}>
        <Button type="primary" icon={<CloudUploadOutlined />} loading={backingUp} onClick={doBackup}>立即备份</Button>
        <Button icon={<ReloadOutlined />} onClick={() => loadBackups()}>刷新列表</Button>
        <Text type="secondary">备份目录：{backups.dir || '-'}　{backups.ready ? <Tag color="green">可写</Tag> : <Tag color="red">不可写</Tag>}</Text>
      </Space>
      <Table size="small" rowKey="name" dataSource={backups.rows} loading={loading} scroll={{ x: 800 }}
        columns={[
          { title: '文件名', dataIndex: 'name', render: (v: any) => <Text code style={{ fontSize: 12 }}>{v}</Text> },
          { title: '生成时间', dataIndex: 'createdAt', width: 170, render: (v: any) => dayjs(v).format('YYYY-MM-DD HH:mm:ss') },
          { title: '大小', dataIndex: 'size', width: 110, render: fmtBytes },
          { title: '校验文件', dataIndex: 'sha256', width: 100, render: (v: any) => v ? <Tag color="green">sha256</Tag> : <Tag>无</Tag> },
          { title: '操作', width: 160, render: (_: any, r: any) => (
            <Space size={4}>
              <Button size="small" icon={<DownloadOutlined />} onClick={() => doDownload(r.name)}>下载</Button>
              <Popconfirm title="删除这份备份？" description="同时删除 sha256 校验文件，不可恢复" onConfirm={() => doDelete(r.name)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
                <Button size="small" danger icon={<DeleteOutlined />} />
              </Popconfirm>
            </Space>
          ) },
        ]}
        pagination={{ pageSize: 10, showTotal: (t: any) => `共 ${t} 份` }}
      />
      <Modal open={!!backupResult} onCancel={() => setBackupResult(null)} footer={<Button type="primary" onClick={() => setBackupResult(null)}>知道了</Button>}
        title={backupResult?.ok ? '备份完成' : '备份失败'} width={720}>
        <pre style={{ background: '#f7f7f7', padding: 12, borderRadius: 6, maxHeight: 380, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 12 }}>{backupResult?.text}</pre>
      </Modal>
    </div>
  );

  // ---------- 审计 ----------
  const auditTab = (
    <div>
      <Table size="small" rowKey="id" dataSource={audit.rows} loading={loading} scroll={{ x: 900 }}
        columns={[
          { title: '时间', dataIndex: 'created_at', width: 170, render: (v: any) => dayjs(v).format('MM-DD HH:mm:ss') },
          { title: '操作者', dataIndex: 'operator', width: 120, render: (v: any) => v || '-' },
          { title: '动作', dataIndex: 'action', width: 150, render: (v: any) => <Tag color="gold">{v}</Tag> },
          { title: '对象', dataIndex: 'target', ellipsis: true, render: (v: any) => v || '-' },
          { title: 'IP', dataIndex: 'ip', width: 140, render: (v: any) => v || '-' },
          { title: '详情', dataIndex: 'details', ellipsis: true, render: (v: any) => <Tooltip title={v}><Text style={{ fontSize: 12 }}>{v ? String(v).slice(0, 80) : '-'}</Text></Tooltip> },
        ]}
        pagination={{ current: auditPage, pageSize: 20, total: audit.total, showTotal: (t: any) => `共 ${t} 条`, onChange: setAuditPage }}
      />
    </div>
  );

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <HddOutlined style={{ fontSize: 22, color: '#c9a24b' }} />
        <h2 style={{ margin: 0, fontSize: 20 }}>运维监控</h2>
        <Text type="secondary" style={{ marginLeft: 8 }}>服务健康、接口耗时、埋点、备份与故障排查（仅管理员）</Text>
        <div style={{ marginLeft: 'auto' }}>
          <Space size={4}>
            <Switch size="small" checked={auto} onChange={setAuto} />
            <Text type="secondary" style={{ fontSize: 12 }}>每 15 秒自动刷新</Text>
            <Button size="small" icon={<ReloadOutlined />} onClick={() => refresh()}>刷新</Button>
          </Space>
        </div>
      </div>

      <Tabs activeKey={tab} onChange={setTab} items={[
        { key: 'overview', label: <Space><LineChartOutlined />概览</Space>, children: overviewTab },
        { key: 'api', label: '接口耗时', children: apiTab },
        { key: 'slow', label: '慢请求', children: slowTab },
        { key: 'tracks', label: '埋点事件', children: tracksTab },
        { key: 'backups', label: <Space><HddOutlined />数据备份</Space>, children: backupsTab },
        { key: 'audit', label: '操作审计', children: auditTab },
      ]} />

      <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 16 }}>
        <BugOutlined /> 业务错误请到「错误日志」查看；本页的 4xx/5xx 统计来自接口采集，两者口径不同。
        <LinkOutlined /> 接口采集保留 7 天、埋点 30 天、审计 180 天，过期自动清理。
      </Paragraph>
    </div>
  );
}
