import { useEffect, useMemo, useState } from 'react';
import {
  Card, Row, Col, Select, Input, AutoComplete, Button, Space, Tag, Alert, Table, Checkbox, App as AntApp, Typography,
  Modal, Tabs,
} from 'antd';
import { SendOutlined, ReloadOutlined, SearchOutlined, SettingOutlined } from '@ant-design/icons';
import { api, currentUser } from '../api.ts';

const { Text, Paragraph } = Typography;

const HISTORY_KEY = 'gk_push_field_history_v1';
const HISTORY_LIMIT = 8;

const pad2 = (n: number) => String(n).padStart(2, '0');
const dayText = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// 常用上课时间快捷项：与微信 time 占位要求一致（YYYY-MM-DD HH:mm）。
function quickTimeValues(): string[] {
  const now = new Date();
  const today = dayText(now);
  const tomorrow = dayText(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  return [`${today} 07:00`, `${today} 22:00`, `${tomorrow} 07:00`, `${tomorrow} 22:00`];
}

function uniqueText(values: any[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const v = String(raw ?? '').trim();
    if (v && !seen.has(v)) { seen.add(v); out.push(v); }
  }
  return out;
}

function readHistory(): Record<string, string[]> {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (Array.isArray(value)) out[key] = uniqueText(value).slice(0, HISTORY_LIMIT);
    }
    return out;
  } catch { return {}; }
}

// 从现有课程 / 教师 / 教室 / 课次中提取可选值；字段输入仍可自由填写。
function buildSuggestions(courses: any[], teacherRows: any[], rooms: any[], lessons: any[]): Record<string, string[]> {
  return {
    course: uniqueText([
      ...courses.map((c: any) => c?.title),
      ...lessons.map((l: any) => l?.title),
    ]),
    time: uniqueText([
      ...lessons.map((l: any) => (l?.slot_date && l?.start_time
        ? `${l.slot_date} ${String(l.start_time).slice(0, 5)}` : '')),
      ...quickTimeValues(),
    ]),
    place: uniqueText([
      ...rooms.map((r: any) => r?.name),
      ...lessons.map((l: any) => l?.classroom_name),
    ]),
    teacher: uniqueText([
      ...teacherRows.map((t: any) => t?.name),
      ...lessons.map((l: any) => l?.teacher_name),
    ]),
    duration: uniqueText(courses.map((c: any) => (c?.duration_min ? `${c.duration_min}分钟` : ''))),
    detail: uniqueText(['请准时到课', '请提前10分钟到场']),
  };
}

export default function Push() {
  const { message, modal } = AntApp.useApp();
  const [templates, setTemplates] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [templateKey, setTemplateKey] = useState('checkin');
  const [fieldValues, setFieldValues] = useState<any>({});
  const [selected, setSelected] = useState<any[]>([]);
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [configDraft, setConfigDraft] = useState<any>({});
  const [suggestions, setSuggestions] = useState<Record<string, string[]>>({});
  const [history, setHistory] = useState<Record<string, string[]>>(() => readHistory());
  const isAdmin = currentUser()?.role === 'admin';

  const load = async () => {
    setLoading(true);
    const from = dayText(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000));
    const to = dayText(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000));
    const [ts, ss, cs, teacherRows, rooms, lessonRows] = await Promise.all([
      api.pushTemplates().catch(() => []),
      api.pushStudents().catch(() => []),
      (isAdmin ? api.listCourses() : api.teacherCourses()).catch(() => []),
      api.teachers().catch(() => []),
      api.classrooms().catch(() => []),
      api.lessons({ from, to }).catch(() => []),
    ]);
    setTemplates(ts || []);
    setStudents(ss || []);
    setSuggestions(buildSuggestions(cs || [], teacherRows || [], rooms || [], lessonRows || []));
    if (!templateKey && ts && ts.length) setTemplateKey(ts[0].key);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const current = templates.find((t: any) => t.key === templateKey);
  const fields = current?.fields || [];
  const fieldSignature = fields.map((f: any) => `${f.name}:${f.code}`).join('|');

  // 切换模板时清空输入，避免把上一模板的值误带到新占位。
  useEffect(() => {
    setFieldValues(Object.fromEntries(fields.map((f: any) => [f.name, ''])));
  }, [templateKey, fieldSignature]);

  const setFieldValue = (name: any, value: any) => {
    setFieldValues((prev: any) => ({ ...prev, [name]: value ?? '' }));
  };

  // 现有值优先展示，最近手动填过的值跟在后面；仍可直接输入任意内容。
  const fieldOptions = (f: any) => uniqueText([
    ...(suggestions[f.name] || []),
    ...(history[f.name] || []),
  ]).slice(0, 30).map((v) => ({ value: v, label: v }));

  const saveHistory = (values: Record<string, any>) => {
    const next = { ...history };
    for (const [name, value] of Object.entries(values)) {
      const v = String(value ?? '').trim();
      if (!v) continue;
      next[name] = uniqueText([v, ...(next[name] || [])]).slice(0, HISTORY_LIMIT);
    }
    setHistory(next);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch { /* 隐私模式下不阻断发送 */ }
  };

  const title = String(fieldValues.course || fields.map((f: any) => fieldValues[f.name]).find(Boolean) || '').trim();
  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return students;
    return students.filter((s: any) => [s.name, s.phone, s.username]
      .some((v: any) => String(v || '').toLowerCase().includes(kw)));
  }, [students, keyword]);

  const columns: any[] = [
    {
      title: '选择', width: 60,
      render: (_: any, s: any) => (
        <Checkbox
          checked={selected.includes(s.id)}
          onChange={(e: any) => setSelected((prev: any) => (e.target.checked
            ? [...prev, s.id] : prev.filter((id: any) => id !== s.id)))}
        />
      ),
    },
    { title: '姓名', dataIndex: 'name', width: 120 },
    { title: '手机号', dataIndex: 'phone', width: 140, render: (v: any) => v || '—' },
    {
      title: '微信通知', dataIndex: 'has_openid', width: 110,
      render: (v: any) => (v ? <Tag color="green">可接收</Tag> : <Tag>仅站内</Tag>),
    },
  ];

  const openConfig = () => {
    const draft: Record<string, any> = {};
    templates.forEach((t: any) => {
      draft[t.key] = {
        templateId: t.templateId || '',
        fields: Object.fromEntries((t.configFields || []).map((f: any) => [f.name, f.code || ''])),
      };
    });
    setConfigDraft(draft);
    setConfigOpen(true);
  };

  const setConfigValue = (key: any, name: any, value: any) => {
    setConfigDraft((prev: any) => ({
      ...prev,
      [key]: {
        ...(prev[key] || { templateId: '', fields: {} }),
        ...(name === 'templateId'
          ? { templateId: value }
          : { fields: { ...(prev[key]?.fields || {}), [name]: value } }),
      },
    }));
  };

  const saveConfig = async () => {
    try {
      await api.savePushTemplateConfig({ templates: configDraft });
      message.success('模板配置已保存，立即生效');
      setConfigOpen(false);
      await load();
    } catch (e: any) {
      message.error(e.message || '保存失败');
    }
  };

  const submit = () => {
    if (!selected.length) { message.warning('请先选择学员'); return; }
    if (!fields.length) { message.warning('模板字段未加载，请刷新后重试'); return; }
    const payload: Record<string, any> = {};
    for (const f of fields) {
      const v = String(fieldValues[f.name] || '').trim();
      if (!v) { message.warning(`请填写${f.label}`); return; }
      if (f.maxLength && v.length > f.maxLength) { message.warning(`${f.label}最多 ${f.maxLength} 字`); return; }
      // time* 占位只接受标准时间格式，否则微信回 47003、服务通知发不出去。
      if (f.type === 'time' && !/^\d{4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}(:\d{2})?$/.test(v)) {
        message.warning(`${f.label}格式应为 YYYY-MM-DD HH:mm，例如 2026-12-10 10:00`);
        return;
      }
      payload[f.name] = v;
    }
    const sendTitle = title || payload[fields[0].name] || '通知';
    modal.confirm({
      title: '确认发送通知',
      content: `将向 ${selected.length} 名学员发送「${sendTitle}」，站内消息必定送达；微信通知取决于学员是否已订阅且有额度。`,
      okText: '确认发送',
      cancelText: '取消',
      onOk: async () => {
        setSending(true);
        try {
          const r = await api.sendPush({ memberIds: selected, templateKey, fields: payload });
          saveHistory(payload);
          setResult(r);
          if (r.wxFailed && r.wxReasons?.length) {
            message.warning(`站内消息已发送 ${r.total} 人；微信未送达 ${r.wxFailed} 人：${r.wxReasons.join('；')}`);
          } else if (r.wxFailed) {
            message.warning(`站内消息已发送 ${r.total} 人，微信未送达 ${r.wxFailed} 人（未订阅/无额度）`);
          } else {
            message.success(`已发送 ${r.total} 名学员${r.wxSent ? `，微信送达 ${r.wxSent} 人` : ''}`);
          }
        } catch (e: any) {
          message.error(e.message || '发送失败');
        } finally {
          setSending(false);
        }
      },
    });
  };

  return (
    <div>
      <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
        <div>
          <h2 style={{ margin: 0, color: '#3c3730' }}>消息推送</h2>
          <Text type="secondary">按微信模板占位逐项填写，输入内容原样下发；站内消息必定送达，微信服务通知需学员已订阅且额度充足。</Text>
        </div>
        {isAdmin && (
          <Button icon={<SettingOutlined />} onClick={openConfig}>模板配置</Button>
        )}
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
                  options={templates.map((t: any) => ({
                    value: t.key, label: `${t.label}${t.configured ? '' : '（未配置）'}`,
                  }))}
                />
              </div>

              {fields.length ? fields.map((f: any) => (
                <div key={f.name}>
                  <Space size={6} wrap style={{ marginBottom: 4 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>{f.label}</Text>
                    <Tag color="blue" style={{ margin: 0 }}>{f.code}</Tag>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {f.type === 'time' ? '格式：2026-12-06 10:00' : `最多 ${f.maxLength} 字`}
                    </Text>
                  </Space>
                  <AutoComplete
                    value={fieldValues[f.name] || ''}
                    onChange={(v: any) => setFieldValue(f.name, v)}
                    options={fieldOptions(f)}
                    placeholder={`输入或选择${f.label}，将显示在微信「${f.code}」位置`}
                    allowClear
                    listHeight={220}
                    popupMatchSelectWidth={false}
                    style={{ width: '100%' }}
                  >
                    <Input maxLength={f.maxLength || undefined} showCount={!!f.maxLength} />
                  </AutoComplete>
                </div>
              )) : (
                <Alert
                  type="warning" showIcon
                  message="模板字段未配置"
                  description="请在 GitHub Secrets 的 WX_TMPL_FIELDS 中配置字段映射后重新部署。"
                />
              )}

              <Paragraph type="secondary" style={{ fontSize: 12, margin: 0 }}>
                每个输入框与右侧占位键一一对应；课程、教师、教室、上课时间等可从下拉选择已有值，也可直接输入，发送过的值会记住供下次选用。服务端不做默认值填充，也不会静默截断，超过 20 字请自行精简。
              </Paragraph>

              {result && (
                <Alert
                  type="success" showIcon
                  message={`已提交 ${result.total} 名学员`}
                  description={`站内消息 ${result.total} 条；微信送达 ${result.wxSent} 条${result.wxFailed ? `，未送达 ${result.wxFailed} 条${result.wxReasons?.length ? `：${result.wxReasons.join('；')}` : '（未订阅/无额度）'}` : ''}${result.skipped ? `；跳过 ${result.skipped} 名越权学员` : ''}。`}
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
                onChange={(e: any) => setKeyword(e.target.value)} style={{ width: 200 }}
              />
              <Button icon={<ReloadOutlined />} onClick={load} loading={loading} />
              <Button onClick={() => setSelected(filtered.map((s: any) => s.id))}>全选当前</Button>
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

      <Modal
        title="消息模板配置"
        open={configOpen}
        onCancel={() => setConfigOpen(false)}
        onOk={saveConfig}
        okText="保存并生效"
        cancelText="取消"
        width={820}
      >
        <Paragraph type="secondary" style={{ fontSize: 12 }}>
          这里保存的值优先于 GitHub Secrets，保存后立即生效，不需要重新部署。模板 ID 在小程序后台「订阅消息 → 我的模板」中复制；占位键须与模板字段一致。
        </Paragraph>
        <Tabs
          items={templates.map((t: any) => ({
            key: t.key,
            label: t.label,
            children: (
              <Space direction="vertical" style={{ width: '100%' }} size="middle">
                <div>
                  <Text type="secondary" style={{ fontSize: 12 }}>模板 ID</Text>
                  <Input
                    value={configDraft[t.key]?.templateId || ''}
                    onChange={(e: any) => setConfigValue(t.key, 'templateId', e.target.value)}
                    placeholder="例如：w0WCcV9wAOnvYkpPz8jyZ5AcRW2QHaqBlPXJvFirHM8"
                  />
                </div>
                {(t.configFields || []).map((f: any) => (
                  <div key={f.name}>
                    <Text type="secondary" style={{ fontSize: 12 }}>{f.label}（{f.name}）</Text>
                    <Input
                      value={configDraft[t.key]?.fields?.[f.name] || ''}
                      onChange={(e: any) => setConfigValue(t.key, f.name, e.target.value)}
                      placeholder={`请输入模板占位键，例如 ${f.type === 'time' ? 'time19' : 'thing21'}`}
                    />
                  </div>
                ))}
              </Space>
            ),
          }))}
        />
      </Modal>
    </div>
  );
}
