import { useEffect, useState } from 'react';
import {
  Table, Card, Space, Tag, Button, Input, Select, DatePicker, Drawer, Popconfirm,
  App as AntApp, Typography, Switch, Tooltip,
} from 'antd';
import { ReloadOutlined, DeleteOutlined, BugOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api.ts';

const { RangePicker } = DatePicker;
const { Paragraph, Text } = Typography;

const SOURCE: Record<string, { text: string; color: string }> = {
  miniprogram: { text: '小程序', color: 'blue' },
  admin: { text: '管理后台', color: 'gold' },
  server: { text: '服务端', color: 'red' },
};
const LEVEL: Record<string, { text: string; color: string }> = {
  error: { text: '错误', color: 'red' },
  warn: { text: '警告', color: 'orange' },
  info: { text: '提示', color: 'blue' },
};

export default function Logs() {
  const { message } = AntApp.useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<Record<string, any>>({ today: {}, todayTotal: 0 });
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [source, setSource] = useState('');
  const [level, setLevel] = useState('');
  const [keyword, setKeyword] = useState('');
  const [range, setRange] = useState<any>(null);
  const [detail, setDetail] = useState<any>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [clearing, setClearing] = useState(false);

  const load = async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const res = await api.errorLogs({
        page, pageSize, source, level, keyword,
        from: range?.[0]?.format('YYYY-MM-DD') || '',
        to: range?.[1]?.format('YYYY-MM-DD') || '',
      });
      setRows(res.rows || []);
      setTotal(res.total || 0);
      setStats(res.stats || { today: {}, todayTotal: 0 });
    } catch (e: any) {
      if (!quiet) message.error(e.message);
    } finally {
      if (!quiet) setLoading(false);
    }
  };
  // keyword 必须进依赖：搜索框只更新 state，少了它输入后不会重新请求接口
  useEffect(() => { load(); }, [page, pageSize, source, level, keyword, range]);
  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = setInterval(() => load(true), 15000);
    return () => clearInterval(timer);
  }, [autoRefresh, page, pageSize, source, level, keyword, range]);

  const clear = async (before: any) => {
    setClearing(true);
    try {
      const res = await api.clearErrorLogs(before);
      message.success(`已清理 ${res.deleted || 0} 条日志`);
      setPage(1);
      load();
    } catch (e: any) { message.error(e.message); }
    finally { setClearing(false); }
  };

  const columns: any[] = [
    {
      title: '时间', dataIndex: 'created_at', width: 170,
      render: (v: any) => <Text style={{ fontSize: 12 }}>{v ? dayjs(v).format('MM-DD HH:mm:ss') : '-'}</Text>,
    },
    {
      title: '来源', dataIndex: 'source', width: 100,
      render: (v: any) => <Tag color={SOURCE[v]?.color || 'default'}>{SOURCE[v]?.text || v}</Tag>,
    },
    {
      title: '级别', dataIndex: 'level', width: 80,
      render: (v: any) => <Tag color={LEVEL[v]?.color || 'default'}>{LEVEL[v]?.text || v}</Tag>,
    },
    {
      title: '错误信息', dataIndex: 'message', width: 320, ellipsis: true,
      render: (v: any, r: any) => (
        <Tooltip title={v}>
          <Button type="link" style={{ padding: 0, textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block', maxWidth: '100%' }} onClick={() => setDetail(r)}>
            {v || '-'}
          </Button>
        </Tooltip>
      ),
    },
    { title: '位置', dataIndex: 'url', width: 200, ellipsis: true, render: (v: any) => <Text type="secondary" ellipsis style={{ fontSize: 12, display: 'block' }}>{v || '-'}</Text> },
    {
      title: '操作', width: 80,
      render: (_: any, r: any) => <Button type="link" size="small" onClick={() => setDetail(r)}>详情</Button>,
    },
  ];

  const cards = [
    { title: '今日错误', value: stats.todayTotal || 0, color: '#c0392b' },
    { title: '小程序', value: stats.today?.miniprogram || 0, color: '#2b7cff' },
    { title: '管理后台', value: stats.today?.admin || 0, color: '#c9a24b' },
    { title: '服务端', value: stats.today?.server || 0, color: '#8c6bb1' },
  ];

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <BugOutlined style={{ fontSize: 22, color: '#c9a24b' }} />
        <h2 style={{ margin: 0, fontSize: 20 }}>错误日志</h2>
        <Text type="secondary" style={{ marginLeft: 8 }}>前端与服务端错误集中查看（仅管理员）</Text>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 16 }}>
        {cards.map((c: any) => (
          <Card key={c.title} size="small" styles={{ body: { padding: '14px 18px' } }}>
            <div style={{ color: '#7a7167', fontSize: 13 }}>{c.title}</div>
            <div style={{ color: c.color, fontSize: 26, fontWeight: 700, lineHeight: '34px' }}>{c.value}</div>
          </Card>
        ))}
      </div>

      <Card size="small" styles={{ body: { padding: 16 } }}>
        <Space wrap style={{ marginBottom: 14 }}>
          <Select
            allowClear placeholder="全部来源" style={{ width: 170 }} value={source || undefined}
            onChange={(v: any) => { setSource(v || ''); setPage(1); }}
            options={[{ value: 'miniprogram', label: '小程序' }, { value: 'admin', label: '管理后台' }, { value: 'server', label: '服务端' }]}
          />
          <Select
            allowClear placeholder="全部级别" style={{ width: 150 }} value={level || undefined}
            onChange={(v: any) => { setLevel(v || ''); setPage(1); }}
            options={[{ value: 'error', label: '错误' }, { value: 'warn', label: '警告' }, { value: 'info', label: '提示' }]}
          />
          <RangePicker
            value={range} format="YYYY-MM-DD" allowClear
            onChange={(v: any) => { setRange(v); setPage(1); }}
          />
          <Input.Search
            allowClear placeholder="搜索错误信息 / 堆栈 / 地址" style={{ width: 320 }}
            onSearch={(v: any) => { setKeyword(v || ''); setPage(1); }}
          />
          <Button icon={<ReloadOutlined />} onClick={() => load()}>刷新</Button>
          <Tooltip title="每 15 秒自动刷新一次">
            <Space size={4}>
              <Switch size="small" checked={autoRefresh} onChange={setAutoRefresh} />
              <Text type="secondary" style={{ fontSize: 12 }}>自动刷新</Text>
            </Space>
          </Tooltip>
          <Popconfirm title="确定清空全部日志？" description="此操作不可恢复" onConfirm={() => clear('')} okText="清空" cancelText="取消">
            <Button danger icon={<DeleteOutlined />} loading={clearing}>清空日志</Button>
          </Popconfirm>
          <Popconfirm
            title="清理 7 天前的日志？" description="保留最近 7 天记录"
            onConfirm={() => clear(dayjs().subtract(7, 'day').format('YYYY-MM-DD'))} okText="清理" cancelText="取消"
          >
            <Button loading={clearing}>清理旧日志</Button>
          </Popconfirm>
        </Space>

        <Table
          rowKey="id" columns={columns} dataSource={rows} loading={loading} size="small"
          tableLayout="fixed" scroll={{ x: 1000 }}
          pagination={{
            current: page, pageSize, total, showSizeChanger: true, showTotal: (t: any) => `共 ${t} 条`,
            onChange: (p: any, ps: any) => { setPage(p); setPageSize(ps); },
          }}
        />
      </Card>

      <Drawer
        title="错误详情" width={620} open={!!detail} onClose={() => setDetail(null)}
        extra={detail && <Tag color={SOURCE[detail.source]?.color || 'default'}>{SOURCE[detail.source]?.text || detail.source}</Tag>}
      >
        {detail && (
          <>
            <Paragraph><Text strong>时间：</Text>{detail.created_at}</Paragraph>
            <Paragraph><Text strong>级别：</Text><Tag color={LEVEL[detail.level]?.color || 'default'}>{LEVEL[detail.level]?.text || detail.level}</Tag></Paragraph>
            <Paragraph><Text strong>错误信息：</Text>{detail.message}</Paragraph>
            <Paragraph><Text strong>位置：</Text>{detail.url || '-'}</Paragraph>
            <Paragraph><Text strong>上报者：</Text>{detail.role || '-'} / {detail.user_id || '-'}</Paragraph>
            <Paragraph><Text strong>IP：</Text>{detail.ip || '-'}</Paragraph>
            <Paragraph><Text strong>堆栈：</Text></Paragraph>
            <pre style={{ background: '#f6f6f6', padding: 12, borderRadius: 6, overflow: 'auto', maxHeight: 240, fontSize: 12 }}>{detail.stack || '（无）'}</pre>
            <Paragraph><Text strong>附加信息：</Text></Paragraph>
            <pre style={{ background: '#f6f6f6', padding: 12, borderRadius: 6, overflow: 'auto', maxHeight: 200, fontSize: 12 }}>
              {detail.details ? (() => { try { return JSON.stringify(JSON.parse(detail.details), null, 2); } catch { return detail.details; } })() : '（无）'}
            </pre>
          </>
        )}
      </Drawer>
    </div>
  );
}
