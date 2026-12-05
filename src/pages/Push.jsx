import { useEffect, useMemo, useState } from 'react';
import {
  Card, Row, Col, Select, Input, Button, Space, Tag, Alert, Table, Checkbox, App as AntApp, Typography,
} from 'antd';
import { SendOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { api } from '../api.js';

const { Text, Paragraph } = Typography;

export default function Push() {
  const { message, modal } = AntApp.useApp();
  const [templates, setTemplates] = useState([]);
  const [students, setStudents] = useState([]);
  const [templateKey, setTemplateKey] = useState('checkin');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [selected, setSelected] = useState([]);
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);

  const load = async () => {
    setLoading(true);
    const [ts, ss] = await Promise.all([
      api.pushTemplates().catch(() => []),
      api.pushStudents().catch(() => []),
    ]);
    setTemplates(ts || []);
    setStudents(ss || []);
    if (!templateKey && ts && ts.length) setTemplateKey(ts[0].key);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const current = templates.find((t) => t.key === templateKey);
  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return students;
    return students.filter((s) => [s.name, s.phone, s.username]
      .some((v) => String(v || '').toLowerCase().includes(kw)));
  }, [students, keyword]);

  const columns = [
    {
      title: '选择', width: 60,
      render: (_, s) => (
        <Checkbox
          checked={selected.includes(s.id)}
          onChange={(e) => setSelected((prev) => (e.target.checked
            ? [...prev, s.id] : prev.filter((id) => id !== s.id)))}
        />
      ),
    },
    { title: '姓名', dataIndex: 'name', width: 120 },
    { title: '手机号', dataIndex: 'phone', width: 140, render: (v) => v || '—' },
    {
      title: '微信通知', dataIndex: 'has_openid', width: 110,
      render: (v) => (v ? <Tag color="green">可接收</Tag> : <Tag>仅站内</Tag>),
    },
  ];

  const submit = () => {
    if (!selected.length) { message.warning('请先选择学员'); return; }
    if (!title.trim() || !content.trim()) { message.warning('请填写通知标题和内容'); return; }
    modal.confirm({
      title: '确认发送通知',
      content: `将向 ${selected.length} 名学员发送「${title.trim()}」，站内消息必定送达；微信通知取决于学员是否已订阅且有额度。`,
      okText: '确认发送',
      cancelText: '取消',
      onOk: async () => {
        setSending(true);
        try {
          const r = await api.sendPush({ memberIds: selected, templateKey, title: title.trim(), content: content.trim() });
          setResult(r);
          message.success(`已发送 ${r.total} 名学员${r.wxSent ? `，微信送达 ${r.wxSent} 人` : ''}`);
          setContent('');
        } catch (e) {
          message.error(e.message || '发送失败');
        } finally {
          setSending(false);
        }
      },
    });
  };

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0, color: '#3c3730' }}>消息推送</h2>
        <Text type="secondary">给指定学员发送通知。站内消息必定送达；微信服务通知需学员已在小程序订阅且额度充足。</Text>
      </div>

      {current && !current.configured && (
        <Alert
          type="warning" showIcon style={{ marginBottom: 16 }}
          message="微信模板未配置"
          description="服务端尚未配置该模板 ID，当前只会写入站内消息。请在 GitHub 仓库 Secrets 配置 WX_TMPL_* 后重新部署。"
        />
      )}

      <Row gutter={16}>
        <Col span={9}>
          <Card title="编辑通知" size="small" loading={loading}>
            <Space direction="vertical" style={{ width: '100%' }} size="middle">
              <div>
                <Text type="secondary" style={{ fontSize: 12 }}>通知模板</Text>
                <Select
                  value={templateKey} onChange={setTemplateKey} style={{ width: '100%', marginTop: 4 }}
                  options={templates.map((t) => ({
                    value: t.key, label: `${t.label}${t.configured ? '' : '（未配置）'}`,
                  }))}
                />
              </div>
              <div>
                <Text type="secondary" style={{ fontSize: 12 }}>通知标题</Text>
                <Input
                  value={title} onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：本周上课提醒" maxLength={120} style={{ marginTop: 4 }}
                />
              </div>
              <div>
                <Text type="secondary" style={{ fontSize: 12 }}>通知内容</Text>
                <Input.TextArea
                  value={content} onChange={(e) => setContent(e.target.value)}
                  placeholder="填写通知正文，微信模板中会截断到 20 字以内" rows={5} maxLength={2000}
                  style={{ marginTop: 4 }}
                />
              </div>
              {result && (
                <Alert
                  type="success" showIcon
                  message={`已提交 ${result.total} 名学员`}
                  description={`站内消息 ${result.total} 条；微信送达 ${result.wxSent} 条${result.wxFailed ? `，未送达 ${result.wxFailed} 条（未订阅/无额度）` : ''}${result.skipped ? `；跳过 ${result.skipped} 名越权学员` : ''}。`}
                />
              )}
              <Button type="primary" icon={<SendOutlined />} loading={sending} onClick={submit} block>
                发送给已选 {selected.length} 名学员
              </Button>
            </Space>
            <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 16, marginBottom: 0 }}>
              说明：教师只能看到并发送给报名本人课程或已进入本人课次名单的学员；管理员可发送给全部学员。
            </Paragraph>
          </Card>
        </Col>
        <Col span={15}>
          <Card
            title={`选择学员（共 ${students.length} 人，已选 ${selected.length} 人）`} size="small"
            extra={<Space>
              <Input
                allowClear prefix={<SearchOutlined />} placeholder="搜索姓名/手机号" value={keyword}
                onChange={(e) => setKeyword(e.target.value)} style={{ width: 200 }}
              />
              <Button icon={<ReloadOutlined />} onClick={load} loading={loading} />
              <Button onClick={() => setSelected(filtered.map((s) => s.id))}>全选当前</Button>
              <Button onClick={() => setSelected([])}>清空</Button>
            </Space>}
          >
            <Table
              rowKey="id" columns={columns} dataSource={filtered} size="small" loading={loading}
              pagination={{ pageSize: 10, showSizeChanger: false }}
              locale={{ emptyText: '暂无可选学员' }}
            />
          </Card>
        </Col>
      </Row>
    </div>
  );
}
