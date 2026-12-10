import { useEffect, useState } from 'react';
import {
  Table, Typography, Card, Button, Modal, Form, Input, InputNumber, Space, Tag, Popconfirm, App as AntApp, DatePicker,
} from 'antd';
import dayjs from 'dayjs';
import { EditOutlined, DeleteOutlined, StopOutlined, UndoOutlined, KeyOutlined } from '@ant-design/icons';
import { api, currentUser } from '../api.ts';
import type { User } from '../types.ts';

// 课程类型以 course_type 为准；unlimited_lessons 仅作老接口兜底（来自课程表）
const isTimeCourse = (r: any) => r?.course_type != null ? r.course_type === 'time' : Number(r?.unlimited_lessons) === 1;
// 与课程管理保持同一口径：不限课时显示「不限」，未设置有效期显示「不限」
const remainingText = (v: any, unlimited: any) => (Number(unlimited) === 1 || Number(v) === -1 ? '不限' : Number(v || 0));
const totalText = (v: any, unlimited: any) => (Number(unlimited) === 1 ? '不限' : Number(v || 0));
const validUntilText = (v: any) => v || '不限';

export default function Students({ user }: { user?: User | null }) {
  const { message } = AntApp.useApp();
  // fail-closed：取不到角色时按最小权限 teacher 处理
  const role = user?.role || currentUser()?.role || 'teacher';
  const isAdmin = role === 'admin';
  const [list, setList] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<any>(null);
  const [detail, setDetail] = useState<any>({});
  const [hours, setHours] = useState<any>({});          // memberId -> 课次台账
  const [lessonEdit, setLessonEdit] = useState<any>(null);
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [actingId, setActingId] = useState<any>(null);

  const load = () => {
    const p = isAdmin ? api.listMembers() : api.teacherStudents();
    p.then(setList).catch(() => setList([]));
  };
  useEffect(() => { load(); }, []);

  const loadDetail = (id: any) => {
    if (detail[id]) return;
    const fn = isAdmin ? api.studentDetail(id) : api.teacherStudentDetail(id);
    fn.then((d: any) => setDetail((prev: any) => ({ ...prev, [id]: d }))).catch(() => {});
    api.courseHours({ memberId: id })
      .then((rows: any) => setHours((prev: any) => ({ ...prev, [id]: rows || [] })))
      .catch(() => setHours((prev: any) => ({ ...prev, [id]: [] })));
  };
  const toggle = (exp: any, record: any) => {
    const id = exp ? record.id : null;
    setExpanded(id);
    if (id) loadDetail(id);
  };

  const openLessonEdit = (memberId: any, r: any) => {
    setLessonEdit({ memberId, courseId: r.course_id, record: r });
    const unlimited = isTimeCourse(r);
    form.setFieldsValue({
      // 不限课次没有总课次上限，表单不注册该字段，避免显示 0 或触发「已上大于总课次」校验
      ...(unlimited ? {} : { total_lessons: r.total_lessons }),
      used_lessons: r.used_lessons,
      // 限课次课程不受有效期约束，不注册该字段，也不回填
      ...(unlimited ? { valid_until: r.valid_until ? dayjs(r.valid_until) : null } : {}),
    });
  };
  const saveLesson = async () => {
    const v = await form.validateFields();
    const unlimited = isTimeCourse(lessonEdit.record);
    const used = Number(v.used_lessons);
    if (!Number.isInteger(used) || used < 0) {
      message.warning('已上课次数须为非负整数');
      return;
    }
    let total: number | undefined;
    if (!unlimited) {
      total = Number(v.total_lessons);
      if (!Number.isInteger(total) || total < 0) {
        message.warning('总课次数须为非负整数');
        return;
      }
      if (used > total) { message.warning('已上课次数不能大于总课次数'); return; }
    }
    setSaving(true);
    try {
      const updated = await api.updateCourseHours(lessonEdit.memberId, lessonEdit.courseId, {
        ...(unlimited ? {} : { total_lessons: total }), used_lessons: used,
        ...(unlimited ? { valid_until: v.valid_until ? dayjs(v.valid_until).format('YYYY-MM-DD') : null } : {}),
      });
      setHours((prev: any) => ({
        ...prev,
        [lessonEdit.memberId]: (prev[lessonEdit.memberId] || []).map((x: any) =>
          x.course_id === lessonEdit.courseId ? { ...x, ...updated } : x),
      }));
      message.success(unlimited ? '课次数与有效期已更新' : '课次数已更新');
      setLessonEdit(null);
    } catch (e: any) { message.error(e.message); }
    finally { setSaving(false); }
  };

  const runAction = async (p: any, ok: any, id: any) => {
    setActingId(id);
    try { await p; message.success(ok); load(); }
    catch (e: any) { message.error(e.message); }
    finally { setActingId(null); }
  };

  const columns: any[] = [
    { title: '姓名', dataIndex: 'name', key: 'name' },
    { title: '手机号', dataIndex: 'phone', key: 'phone', render: (v: any) => v || '-' },
    { title: '排课课次', dataIndex: 'booking_count', key: 'booking_count', render: (v: any) => v || 0 },
    { title: '已上课次', key: 'done_lessons', render: (_: any, m: any) => <b style={{ color: '#2c6b48' }}>{Number(m.done_lessons ?? 0)}</b> },
    { title: '未上课次', key: 'upcoming_lessons', render: (_: any, m: any) => <b style={{ color: '#a8843a' }}>{Number(m.upcoming_lessons ?? 0)}</b> },
    { title: '注册时间', dataIndex: 'created_at', key: 'created_at', render: (v: any) => v || '-' },
  ];
  if (isAdmin) {
    columns.push(
      {
        title: '登录账号', key: 'account', render: (_: any, m: any) => (
          m.username
            ? <span>{m.username} <Tag color={m.is_initial ? 'orange' : 'default'}>{m.is_initial ? '初始密码' : '已修改'}</Tag></span>
            : <Typography.Text type="secondary">未开通</Typography.Text>
        ),
      },
      { title: '初始密码', key: 'initial_password', render: (_: any, m: any) => m.initial_password || '-' },
      {
        title: '账号状态', key: 'status', render: (_: any, m: any) =>
          Number(m.status) === 0 ? <Tag color="red">已封禁</Tag> : <Tag color="green">正常</Tag>,
      },
      {
        title: '操作', key: 'actions', width: 230,
        render: (_: any, m: any) => (
          <Space size={4} wrap onClick={(e: any) => e.stopPropagation()}>
            <Button size="small" type="link" icon={<KeyOutlined />} loading={actingId === m.id}
              onClick={() => runAction(api.resetMemberPassword(m.id), '密码已重置为初始密码', m.id)}>重置密码</Button>
            <Button size="small" type="link" icon={Number(m.status) === 0 ? <UndoOutlined /> : <StopOutlined />}
              loading={actingId === m.id}
              onClick={() => runAction(api.setMemberStatus(m.id, Number(m.status) === 0 ? 1 : 0),
                Number(m.status) === 0 ? '已解封' : '已封禁', m.id)}>
              {Number(m.status) === 0 ? '解封' : '封禁'}
            </Button>
            <Popconfirm title="确认删除该学员？" description="删除后学员无法登录，历史课次记录保留"
              onConfirm={() => runAction(api.deleteMember(m.id), '学员已删除', m.id)}>
              <Button size="small" type="link" danger icon={<DeleteOutlined />} loading={actingId === m.id}>删除</Button>
            </Popconfirm>
          </Space>
        ),
      },
    );
  }

  const hourCols = (memberId: any) => [
    { title: '课程', dataIndex: 'course_title', key: 'course_title' },
    { title: '授课教师', dataIndex: 'teacher_name', key: 'teacher_name', render: (v: any) => v || '-' },
    { title: '课程类型', key: 'course_type', render: (_: any, r: any) => (
      <Tag color={isTimeCourse(r) ? 'purple' : 'blue'}>
        {isTimeCourse(r) ? '限课时不限课次' : '限课次不限课时'}
      </Tag>
    ) },
    { title: '总课次', dataIndex: 'total_lessons', key: 'total_lessons', render: (v: any, r: any) => totalText(v, isTimeCourse(r) ? 1 : 0) },
    { title: '已上课次', dataIndex: 'used_lessons', key: 'used_lessons', render: (v: any) => <b style={{ color: '#2c6b48' }}>{Number(v || 0)}</b> },
    { title: '剩余课次', dataIndex: 'remaining_lessons', key: 'remaining_lessons', render: (v: any, r: any) => <b style={{ color: '#a8843a' }}>{remainingText(v, isTimeCourse(r) ? 1 : 0)}</b> },
    // 同一学生可能同时有两类课程，列无法按行隐藏：限课次行留空，列头标明仅适用于限课时课程
    { title: '有效期至（限课时）', dataIndex: 'valid_until', key: 'valid_until', render: (v: any, r: any) => (isTimeCourse(r) ? validUntilText(v) : null) },
    { title: '操作', key: 'op', render: (_: any, r: any) => (
      <Button size="small" type="link" icon={<EditOutlined />} onClick={() => openLessonEdit(memberId, r)}>修改课次</Button>
    ) },
  ];

  const expandedRowRender = (record: any) => {
    const d = detail[record.id];
    if (!d) return <Typography.Text type="secondary">加载中…</Typography.Text>;
    const courseCols = [
      { title: '课程', dataIndex: 'title' },
      { title: '排课课次', dataIndex: 'bookings' },
      { title: '已完成', dataIndex: 'completed' },
      { title: '已完成时长(h)', dataIndex: 'completed_hours', render: (v: any) => Number(v || 0).toFixed(1) },
    ];
    const rows = hours[record.id] || [];
    return (
      <div className="detail-box" onClick={(e: any) => e.stopPropagation()}>
        <div className="detail-sec">
          <Space align="center" size={8}><b>课程课次台账</b><Tag color="blue">单位：课次</Tag></Space>
          <Typography.Paragraph type="secondary" style={{ margin: '6px 0 10px' }}>
            报名通过时按课程默认课次数初始化；每次上课打卡后已上课次 +1。限课时课程的有效期未手动设置时，按报名通过日的次日与课程有效期月数自动计算；限课次课程不受有效期约束。管理员 / 教师可手动修改。总时长仅供教师统计。
          </Typography.Paragraph>
          {rows.length
            ? <Table size="small" className="sub-table" rowKey="id" pagination={false} dataSource={rows} columns={hourCols(record.id)} />
            : <Typography.Text type="secondary">该学员暂无课次记录（报名审核通过后自动生成）</Typography.Text>}
        </div>
        <div className="detail-sec">
          <b>出勤统计</b>
          <Space size={16} wrap style={{ color: 'var(--muted)' }}>
            <span>排课 <b style={{ color: 'var(--text)' }}>{d.agg?.booking_count || 0}</b> 节</span>
            <span>上课 <b style={{ color: '#2c6b48' }}>{d.agg?.record_count || 0}</b> 节</span>
            <span>缺勤 <b className="text-danger">{d.agg?.absent || 0}</b> 节</span>
          </Space>
          <Typography.Paragraph type="secondary" style={{ margin: '6px 0 0' }}>
            统计口径：课程打卡生成上课记录；学员取消 / 教师取消不计上课、不扣课次；已过日期、状态正常但未打卡的课程记为缺勤。
          </Typography.Paragraph>
        </div>
        <div className="detail-sec">
          <b>课程列表</b>
          {d.courses?.length
            ? <Table size="small" className="sub-table" rowKey="id" pagination={false} dataSource={d.courses} columns={courseCols} />
            : <Typography.Text type="secondary">暂无课程</Typography.Text>}
        </div>
      </div>
    );
  };

  return (
    <>
      <Typography.Title level={4} style={{ marginTop: 0 }}>学生管理</Typography.Title>
      <Typography.Paragraph type="secondary">{isAdmin ? '全部会员与上课情况；可封禁/删除学员及重置密码' : '仅显示本人授课或已报名本人课程的学员'}</Typography.Paragraph>
      <Card size="small" styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id"
          dataSource={list}
          columns={columns}
          expandable={{ expandRowByClick: true, expandedRowKeys: expanded ? [expanded] : [], onExpand: toggle, expandedRowRender }}
          pagination={false}
          scroll={{ x: isAdmin ? 1500 : undefined }}
          locale={{ emptyText: '暂无学生' }}
        />
      </Card>

      <Modal open={!!lessonEdit}
        title={lessonEdit && isTimeCourse(lessonEdit.record) ? '修改学生课次与有效期' : '修改学生课次'}
        onCancel={() => setLessonEdit(null)}
        onOk={saveLesson} okText="保存" cancelText="取消" confirmLoading={saving} destroyOnClose>
        {lessonEdit && (
          <>
            <Typography.Paragraph type="secondary">
              学员：{lessonEdit.record.member_name || ''} ｜ 课程：{lessonEdit.record.course_title || ''}
            </Typography.Paragraph>
            <Form form={form} layout="vertical" preserve={false}>
              {isTimeCourse(lessonEdit.record) ? (
                <Form.Item label="总课次数"><Input value="不限" disabled style={{ width: '100%' }} /></Form.Item>
              ) : (
                <Form.Item name="total_lessons" label="总课次数" rules={[
                  { required: true, message: '请输入总课次数' },
                  { validator: (_: any, v: any) => {
                    if (v == null || (Number.isInteger(Number(v)) && Number(v) >= 0)) return Promise.resolve();
                    return Promise.reject(new Error('总课次数须为非负整数'));
                  } },
                ]}>
                  <InputNumber min={0} precision={0} style={{ width: '100%' }} />
                </Form.Item>
              )}
              <Form.Item name="used_lessons" label="已上课次数" rules={[
                { required: true, message: '请输入已上课次数' },
                { validator: (_: any, v: any) => {
                  if (v == null || (Number.isInteger(Number(v)) && Number(v) >= 0)) return Promise.resolve();
                  return Promise.reject(new Error('已上课次数须为非负整数'));
                } },
              ]} extra={isTimeCourse(lessonEdit?.record) ? '不限课次课程不限制总课次数' : '剩余课次 = 总课次 - 已上课次'}>
                <InputNumber min={0} precision={0} style={{ width: '100%' }} />
              </Form.Item>
              {isTimeCourse(lessonEdit?.record) && (
                <Form.Item name="valid_until" label="有效期截止日期" extra="限课时不限课次的课程可手动指定；留空则按报名审核通过日的次日 + 课程有效期月数自动计算，清空表示不再使用手动日期">
                  <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" allowClear placeholder="自动计算" />
                </Form.Item>
              )}
            </Form>
          </>
        )}
      </Modal>
    </>
  );
}
