import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert, App as AntApp, Avatar, Button, Card, Col, Descriptions, Input,
  Modal, Row, Segmented, Space, Statistic, Table, Tag, Tabs, Typography,
} from 'antd';
import {
  CheckOutlined, CloseOutlined, UserOutlined, AuditOutlined,
} from '@ant-design/icons';
import { api, currentUser } from '../api.ts';
import type { User } from '../types.ts';

const { Title, Text } = Typography;

const ENROLL_STATUS_META = {
  0: { text: '待审核', color: 'gold' },
  1: { text: '已通过', color: 'green' },
  2: { text: '已拒绝', color: 'red' },
  3: { text: '已撤销', color: 'default' },
};
// lesson_students.status：1 预约中 2 已确认 3 已拒绝（学员主动取消是直接删名单行）
const BOOKING_STATUS_META = {
  1: { text: '预约中', color: 'gold' },
  2: { text: '已确认', color: 'green' },
  3: { text: '已拒绝', color: 'red' },
};

function StatusTag({ s, meta }: { s: any; meta: Record<string, any> }) {
  const m = meta[s] || { text: '未知', color: 'default' };
  return <Tag color={m.color}>{m.text}</Tag>;
}

const ENROLL_TABS = [
  { key: 'all', label: '全部' },
  { key: '0', label: '待审核' },
  { key: '1', label: '已通过' },
  { key: '2', label: '已拒绝' },
  { key: '3', label: '已撤销' },
];
const BOOKING_TABS = [
  { key: 'all', label: '全部' },
  { key: '1', label: '待审核' },
  { key: '2', label: '已确认' },
  { key: '3', label: '已拒绝' },
];

function statBox(title: any, value: any, color: any) {
  return (
    <Col span={6} key={title}>
      <Card size="small" styles={{ body: { padding: '14px 18px' } }}>
        <Statistic title={title} value={value} styles={{ content: { color, fontWeight: 700 } }} />
      </Card>
    </Col>
  );
}

// ---------------- 报名审核 ----------------
function EnrollmentPanel() {
  const { message } = AntApp.useApp();
  const [tab, setTab] = useState('0');
  const [list, setList] = useState<any[]>([]);
  const [stats, setStats] = useState({ total: 0, pending: 0, approved: 0, rejected: 0, canceled: 0 });
  const [loading, setLoading] = useState(false);
  const [review, setReview] = useState<any>(null); // { record, action }
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadStats = useCallback(() => {
    api.enrollmentStats().then(setStats).catch(() => {});
  }, []);

  const load = useCallback(() => {
    setLoading(true);
    const params = tab === 'all' ? {} : { status: tab };
    api.enrollments(params)
      .then((rows: any) => setList(Array.isArray(rows) ? rows : []))
      .catch((e: any) => message.error(e.message || '报名列表加载失败'))
      .finally(() => setLoading(false));
  }, [tab, message]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadStats(); }, [loadStats]);

  const openReview = (record: any, action: any) => { setReview({ record, action }); setNote(''); };

  const submit = async () => {
    if (!review) return;
    setSubmitting(true);
    try {
      await api.reviewEnrollment(review.record.id, review.action, note);
      message.success(review.action === 'approve' ? '已通过报名，学员现在可以预约该课程' : '已驳回报名，学员可重新提交');
      setReview(null);
      load();
      loadStats();
      window.dispatchEvent(new Event('gk:enroll-reviewed'));
    } catch (e: any) {
      message.error(e.message || '审核失败');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: any[] = [
    {
      title: '报名学员', key: 'member', width: 190,
      render: (_: any, r: any) => (
        <Space>
          <Avatar size={34} icon={<UserOutlined />} src={r.member_avatar || undefined} />
          <span>
            <div style={{ fontWeight: 600 }}>{r.member_name || '—'}</div>
            <Text type="secondary" style={{ fontSize: 12 }}>{r.member_phone || ''}</Text>
          </span>
        </Space>
      ),
    },
    {
      title: '报名课程', key: 'course', width: 220,
      render: (_: any, r: any) => (
        <span>
          <div style={{ fontWeight: 600 }}>{r.course_title}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {r.category || '课程'} · {r.duration_min}min
          </Text>
        </span>
      ),
    },
    { title: '授课教师', dataIndex: 'teacher_name', width: 110, render: (v: any) => v || '待定' },
    { title: '提交时间', dataIndex: 'created_text', width: 145 },
    {
      title: '学员留言', dataIndex: 'remark', width: 170,
      render: (v: any) => <Text type="secondary" style={{ fontSize: 12 }}>{v || '—'}</Text>,
    },
    { title: '状态', dataIndex: 'status', width: 95, render: (s: any) => <StatusTag s={s} meta={ENROLL_STATUS_META} /> },
    {
      title: '审核信息', key: 'reviewInfo', width: 190,
      render: (_: any, r: any) => r.reviewed_at ? (
        <span>
          <div style={{ fontSize: 12 }}>
            {r.reviewed_by_role === 'admin' ? '管理员' : r.reviewed_by_role === 'system' ? '系统回填' : '教师'} · {r.reviewed_text}
          </div>
          {r.review_note && <Text type="secondary" style={{ fontSize: 12 }}>备注：{r.review_note}</Text>}
        </span>
      ) : <Text type="secondary" style={{ fontSize: 12 }}>尚未审核</Text>,
    },
    {
      title: '操作', key: 'action', width: 175, fixed: 'right',
      render: (_: any, r: any) => r.status === 3 ? (
        <Text type="secondary" style={{ fontSize: 12 }}>学员已撤销</Text>
      ) : (
        <Space size={4}>
          <Button
            type="primary" size="small" icon={<CheckOutlined />}
            disabled={r.status === 1}
            onClick={() => openReview(r, 'approve')}
          >通过</Button>
          <Button
            size="small" danger icon={<CloseOutlined />}
            disabled={r.status === 2}
            onClick={() => openReview(r, 'reject')}
          >拒绝</Button>
        </Space>
      ),
    },
  ];

  return (
    <>
      <Text type="secondary">学员报名后才能预约课程；审核通过后即可在小程序端选时间约课。</Text>
      <Row gutter={12} style={{ marginTop: 16, marginBottom: 16 }}>
        {statBox('累计报名', stats.total, '#a8843a')}
        {statBox('待审核', stats.pending, '#d48806')}
        {statBox('已通过', stats.approved, '#389e0d')}
        {statBox('已拒绝 / 已撤销', stats.rejected + stats.canceled, '#999')}
      </Row>
      <Card styles={{ body: { padding: 0 } }}>
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={ENROLL_TABS}
          tabBarStyle={{ padding: '0 16px', margin: 0 }}
        />
        <Table
          rowKey="id"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={list}
          scroll={{ x: 1250 }}
          pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (n: any) => `共 ${n} 条` }}
          locale={{ emptyText: tab === '0' ? '暂无待审核报名 🎉' : '暂无记录' }}
        />
      </Card>

      <Modal
        open={!!review}
        title={review?.action === 'approve' ? '通过报名' : '驳回报名'}
        okText={review?.action === 'approve' ? '确认通过' : '确认驳回'}
        cancelText="取消"
        okButtonProps={{ danger: review?.action === 'reject', loading: submitting }}
        onOk={submit}
        onCancel={() => setReview(null)}
        destroyOnHidden
      >
        {review && (
          <>
            <Descriptions column={1} size="small" style={{ marginBottom: 14 }}>
              <Descriptions.Item label="学员">{review.record.member_name}（{review.record.member_phone || '—'}）</Descriptions.Item>
              <Descriptions.Item label="课程">{review.record.course_title}</Descriptions.Item>
              <Descriptions.Item label="当前状态"><StatusTag s={review.record.status} meta={ENROLL_STATUS_META} /></Descriptions.Item>
              <Descriptions.Item label="学员留言">{review.record.remark || '—'}</Descriptions.Item>
            </Descriptions>
            <div style={{ fontSize: 13, color: '#888', marginBottom: 6 }}>审核备注（会推送给学员，选填）</div>
            <Input.TextArea
              rows={3}
              maxLength={200}
              showCount
              // Antd 默认把计数绝对定位在文本框下方，Modal 里会溢出压住底部按钮；改回文档流
              styles={{ count: { position: 'static', bottom: 'auto', textAlign: 'right', marginTop: 4 } }}
              value={note}
              onChange={(e: any) => setNote(e.target.value)}
              placeholder={review.action === 'approve' ? '例如：欢迎加入，记得按时来上课' : '例如：该班名额已满，可改报其它课程'}
            />
          </>
        )}
      </Modal>
    </>
  );
}

// ---------------- 预约审核 ----------------
function BookingPanel() {
  const { message } = AntApp.useApp();
  const [tab, setTab] = useState('1');
  const [list, setList] = useState<any[]>([]);
  const [stats, setStats] = useState({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [loading, setLoading] = useState(false);
  const [review, setReview] = useState<any>(null); // { record, action }
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadStats = useCallback(() => {
    api.bookingsStats().then(setStats).catch(() => {});
  }, []);

  const load = useCallback(() => {
    setLoading(true);
    const params = tab === 'all' ? {} : { status: tab };
    api.bookings(params)
      .then((rows: any) => setList(Array.isArray(rows) ? rows : []))
      .catch((e: any) => message.error(e.message || '预约列表加载失败'))
      .finally(() => setLoading(false));
  }, [tab, message]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadStats(); }, [loadStats]);

  const openReview = (record: any, action: any) => { setReview({ record, action }); setNote(''); };

  const submit = async () => {
    if (!review) return;
    const r = review.record;
    setSubmitting(true);
    try {
      // r.id 是课次 id；同一课次可能有多名学员，必须带 memberId 精确定位
      await api.reviewBooking(r.id, r.member_id, review.action, note);
      message.success(review.action === 'approve' ? '已通过该预约，课次正式占用' : '已拒绝该预约，学员可重新选择时间');
      setReview(null);
      load();
      loadStats();
      window.dispatchEvent(new Event('gk:enroll-reviewed'));
    } catch (e: any) {
      message.error(e.message || '审核失败');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: any[] = [
    {
      title: '预约学员', key: 'member', width: 190,
      render: (_: any, r: any) => (
        <Space>
          <Avatar size={34} icon={<UserOutlined />} src={r.member_avatar || undefined} />
          <span>
            <div style={{ fontWeight: 600 }}>{r.member_name || '—'}</div>
            <Text type="secondary" style={{ fontSize: 12 }}>{r.member_phone || ''}</Text>
          </span>
        </Space>
      ),
    },
    {
      title: '预约课程', key: 'course', width: 200,
      render: (_: any, r: any) => <div style={{ fontWeight: 600 }}>{r.course_title || '课程'}</div>,
    },
    {
      title: '上课时间', key: 'time', width: 170,
      render: (_: any, r: any) => (
        <span>
          <div>{r.slot_date}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>{r.startText} – {r.endText}</Text>
        </span>
      ),
    },
    { title: '授课教师', dataIndex: 'teacher_name', width: 105, render: (v: any) => v || '待定' },
    { title: '教室', dataIndex: 'classroom_name', width: 100, render: (v: any) => v || '—' },
    { title: '申请时间', dataIndex: 'requested_text', width: 145 },
    { title: '状态', dataIndex: 'status', width: 95, render: (s: any) => <StatusTag s={s} meta={BOOKING_STATUS_META} /> },
    {
      title: '审核时间', key: 'reviewInfo', width: 145,
      render: (_: any, r: any) => r.approved_text
        ? <Text style={{ fontSize: 12 }}>{r.approved_text}</Text>
        : <Text type="secondary" style={{ fontSize: 12 }}>尚未审核</Text>,
    },
    {
      title: '操作', key: 'action', width: 175, fixed: 'right',
      render: (_: any, r: any) => r.status !== 1 ? (
        <Text type="secondary" style={{ fontSize: 12 }}>已处理</Text>
      ) : (
        <Space size={4}>
          <Button type="primary" size="small" icon={<CheckOutlined />} onClick={() => openReview(r, 'approve')}>通过</Button>
          <Button size="small" danger icon={<CloseOutlined />} onClick={() => openReview(r, 'reject')}>拒绝</Button>
        </Space>
      ),
    },
  ];

  return (
    <>
      <Text type="secondary">学员提交预约申请后需审核；通过后该课次正式占用，拒绝后学员可重新选择时间。</Text>
      <Row gutter={12} style={{ marginTop: 16, marginBottom: 16 }}>
        {statBox('累计预约申请', stats.total, '#a8843a')}
        {statBox('待审核', stats.pending, '#d48806')}
        {statBox('已确认', stats.approved, '#389e0d')}
        {statBox('已拒绝', stats.rejected, '#999')}
      </Row>
      <Card styles={{ body: { padding: 0 } }}>
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={BOOKING_TABS}
          tabBarStyle={{ padding: '0 16px', margin: 0 }}
        />
        <Table
          // 同一课次可能有多个学员，主键必须是 课次+学员
          rowKey={(r: any) => `${r.id}-${r.member_id}`}
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={list}
          scroll={{ x: 1360 }}
          pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (n: any) => `共 ${n} 条` }}
          locale={{ emptyText: tab === '1' ? '暂无待审核预约 🎉' : '暂无记录' }}
        />
      </Card>

      <Modal
        open={!!review}
        title={review?.action === 'approve' ? '通过预约' : '拒绝预约'}
        okText={review?.action === 'approve' ? '确认通过' : '确认拒绝'}
        cancelText="取消"
        okButtonProps={{ danger: review?.action === 'reject', loading: submitting }}
        onOk={submit}
        onCancel={() => setReview(null)}
        destroyOnHidden
      >
        {review && (
          <>
            <Descriptions column={1} size="small" style={{ marginBottom: 14 }}>
              <Descriptions.Item label="学员">{review.record.member_name}（{review.record.member_phone || '—'}）</Descriptions.Item>
              <Descriptions.Item label="课程">{review.record.course_title || '课程'}</Descriptions.Item>
              <Descriptions.Item label="上课时间">{review.record.slot_date} {review.record.startText} – {review.record.endText}</Descriptions.Item>
              <Descriptions.Item label="教室">{review.record.classroom_name || '—'}</Descriptions.Item>
              <Descriptions.Item label="当前状态"><StatusTag s={review.record.status} meta={BOOKING_STATUS_META} /></Descriptions.Item>
            </Descriptions>
            <div style={{ fontSize: 13, color: '#888', marginBottom: 6 }}>审核备注（拒绝时会推送给学员，选填）</div>
            <Input.TextArea
              rows={3}
              maxLength={200}
              showCount
              // 同上：计数不绝对定位，避免压住 Modal 底部按钮
              styles={{ count: { position: 'static', bottom: 'auto', textAlign: 'right', marginTop: 4 } }}
              value={note}
              onChange={(e: any) => setNote(e.target.value)}
              placeholder={review.action === 'approve' ? '例如：已安排好，请准时到课' : '例如：该时段已排满，请另选时间'}
            />
          </>
        )}
      </Modal>
    </>
  );
}

// ---------------- 页面入口 ----------------
export default function Enrollments({ user }: { user?: User | null }) {
  // fail-closed：取不到角色时按最小权限 teacher 处理
  const role = user?.role || currentUser()?.role || 'teacher';
  const isAdmin = role === 'admin';
  const [params, setParams] = useSearchParams();
  const [section, setSection] = useState(params.get('section') === 'booking' ? 'booking' : 'enroll');

  const changeSection = (v: any) => {
    setSection(v);
    setParams(v === 'booking' ? { section: 'booking' } : {}, { replace: true });
  };

  return (
    <div>
      <Title level={4} style={{ marginTop: 0 }}>
        <AuditOutlined style={{ marginRight: 8 }} />报名与预约审核
      </Title>
      <Segmented
        value={section}
        onChange={changeSection}
        style={{ marginTop: 6 }}
        options={[
          { label: '课程报名', value: 'enroll' },
          { label: '课程预约', value: 'booking' },
        ]}
      />
      <div style={{ marginTop: 16 }} />
      {!isAdmin && (
        <Alert
          style={{ marginBottom: 14 }}
          type="info" showIcon
          message="教师视角：这里只显示你名下课程相关的报名与预约，也只能审核这些记录。管理员可审核全部。"
        />
      )}
      {section === 'enroll' ? <EnrollmentPanel /> : <BookingPanel />}
    </div>
  );
}
