import { useEffect, useState } from 'react';
import {
  Table, Tag, Button, Modal, Form, Input, InputNumber, Select, Radio, Space, Typography, Card, App as AntApp,
  Upload, Image as AntImage, DatePicker,
} from 'antd';
import dayjs from 'dayjs';
import { PlusOutlined } from '@ant-design/icons';
import { api, currentUser } from '../api.ts';
import { compressToDataUrl, PhotoPicker, parsePhotos } from '../components/teacherImages.tsx';
import type { User } from '../types.ts';

// 课程限额类型二选一：time 限课时不限课次 / lessons 限课次不限课时
const COURSE_TYPES = [
  { value: 'time', label: '限课时不限课次' },
  { value: 'lessons', label: '限课次不限课时' },
];
// 课程类型以 course_type 为准；unlimited_lessons 仅作老接口兜底（来自课程表）
const courseTypeOf = (c: any) => c?.course_type || (Number(c?.unlimited_lessons) === 1 ? 'time' : 'lessons');
const isTimeCourse = (c: any) => courseTypeOf(c) === 'time';
const courseTypeLabel = (t: any) => COURSE_TYPES.find((o) => o.value === t)?.label || '限课次不限课时';
const emptyAdmin = { title: '', category: '钢琴课', description: '', cover_image: '', photos: '[]', duration_min: 60, course_type: 'lessons', total_lessons: 0, valid_months: 0, teacher_id: undefined, status: 1, sort: 0 };
const emptyApply = { title: '', category: '钢琴课', description: '', cover_image: '', photos: '[]', duration_min: 60, course_type: 'lessons', total_lessons: 0, valid_months: 0 };
// 只回填 Form 中实际注册的字段，避免 setFieldsValue 传入未注册字段
const FORM_KEYS = ['title', 'category', 'teacher_id', 'duration_min', 'course_type', 'total_lessons', 'valid_months', 'description', 'cover_image', 'photos', 'status', 'sort'];
const VALID_MONTH_OPTIONS = [
  { value: 3, label: '3 个月' },
  { value: 6, label: '半年' }, { value: 12, label: '一年' }, { value: 24, label: '两年' },
];
const validMonthsText = (v: any) => VALID_MONTH_OPTIONS.find((o: any) => o.value === Number(v || 0))?.label || '未设置';
const remainingText = (v: any, unlimited: any) => (Number(unlimited) === 1 || Number(v) === -1 ? '不限' : Number(v || 0));
// 课次台账口径在课程管理 / 学生管理保持一致：不限课时显示「不限」，有效期未设置显示「不限」
const totalText = (v: any, unlimited: any) => (Number(unlimited) === 1 ? '不限' : Number(v || 0));
const validUntilText = (v: any) => v || '不限';
// 课次数 / 时长统一校验为非负，避免手动输入负数或小数
const nonNegativeInt = (label: any) => ({ validator: (_: any, v: any) => (v == null || (Number.isInteger(Number(v)) && Number(v) >= 0) ? Promise.resolve() : Promise.reject(new Error(`${label}须为非负整数`))) });
const nonNegativeNumber = (label: any) => ({ validator: (_: any, v: any) => (v == null || (Number.isFinite(Number(v)) && Number(v) >= 0) ? Promise.resolve() : Promise.reject(new Error(`${label}须为非负数`))) });
// 课程总时长 = 单次时长 × 默认总课次数 ÷ 60（小时），与后端计算口径一致
const calcCourseHours = (durationMin: any, lessons: any) =>
  Math.round((Number(durationMin) > 0 ? Number(durationMin) : 60) * (Number(lessons) || 0) / 60 * 100) / 100;
const pickFormValues = (o: any) => Object.fromEntries(Object.entries(o).filter(([k]) => FORM_KEYS.includes(k)));

function StatusTag({ s }: { s: any }) {
  if (s === 1) return <Tag color="green">上架</Tag>;
  if (s === 0) return <Tag>下架</Tag>;
  if (s === 2) return <Tag color="gold">待审核</Tag>;
  return <Tag>{s}</Tag>;
}

function CoverPicker({ value, onChange }: { value?: string; onChange?: (value: string) => void }) {
  const { message } = AntApp.useApp();
  const [busy, setBusy] = useState(false);
  const beforeUpload = (file: any) => {
    if (!file.type || file.type.indexOf('image/') !== 0) { message.error('只能上传图片'); return Upload.LIST_IGNORE; }
    if (file.size > 8 * 1024 * 1024) { message.error('图片请小于 8MB'); return Upload.LIST_IGNORE; }
    setBusy(true);
    compressToDataUrl(file)
      .then((dataUrl: any) => onChange?.(dataUrl))
      .catch((e: any) => message.error(e.message || '处理图片失败'))
      .finally(() => setBusy(false));
    return Upload.LIST_IGNORE;
  };
  return (
    <div>
      {value ? (
        <div style={{ position: 'relative', width: 120, height: 90, marginBottom: 8 }}>
          <AntImage src={value} width={120} height={90} style={{ objectFit: 'cover', borderRadius: 8 }} />
          <Button size="small" danger type="primary"
            style={{ position: 'absolute', top: 2, right: 2, padding: '0 6px', lineHeight: '18px' }}
            onClick={() => onChange?.('')}>×</Button>
        </div>
      ) : (
        <Upload accept="image/*" listType="picture-card" showUploadList={false}
          beforeUpload={beforeUpload} disabled={busy}>
          <div style={{ fontSize: 12, color: '#888' }}>{busy ? '处理中…' : <><PlusOutlined /><div>课程封面</div></>}</div>
        </Upload>
      )}
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>上传后自动压缩并展示在小程序课程列表。</Typography.Text>
    </div>
  );
}

export default function Courses({ user }: { user?: User | null }) {
  const { message, modal } = AntApp.useApp();
  // fail-closed：取不到角色时按最小权限 teacher 处理
  const role = user?.role || currentUser()?.role || 'teacher';
  const isAdmin = role === 'admin';
  const [list, setList] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<any>(null);
  const [detail, setDetail] = useState<any>({});
  const [editing, setEditing] = useState<any>(null);
  const [form] = Form.useForm();
  const watchedDuration = Form.useWatch('duration_min', form);
  const watchedLessons = Form.useWatch('total_lessons', form);
  const watchedType = Form.useWatch('course_type', form);
  const totalHours = watchedType === 'time' ? 0 : calcCourseHours(watchedDuration, watchedLessons);
  const [saving, setSaving] = useState(false);
  const [actingId, setActingId] = useState<any>(null);
  // 在读学员课次设置
  const [lessonEdit, setLessonEdit] = useState<any>(null);
  const [lessonForm] = Form.useForm();
  const [lessonSaving, setLessonSaving] = useState(false);

  const load = () => {
    const p = isAdmin ? api.listCourses() : api.teacherCourses();
    p.then(setList).catch(() => setList([]));
  };
  useEffect(() => { load(); api.teachers().then(setTeachers).catch(() => {}); }, []);

  useEffect(() => {
    if (editing?.values) {
      const v = editing.values;
      form.setFieldsValue({ ...pickFormValues(v), course_type: courseTypeOf(v) });
    } else form.resetFields();
  }, [editing, form]);

  const toggle = async (expanded: any, record: any) => {
    const id = expanded ? record.id : null;
    setExpanded(id);
    if (id && !detail[id]) {
      const fn = isAdmin ? api.courseDetail(id) : api.teacherCourseDetail(id);
      fn.then((d: any) => setDetail((prev: any) => ({ ...prev, [id]: d }))).catch(() => {});
    }
  };

  const openNew = () => setEditing({ id: null, values: isAdmin ? { ...emptyAdmin } : { ...emptyApply } });
  const openEdit = (c: any) => setEditing({ id: c.id, values: { ...c, teacher_id: c.teacher_id || undefined } });

  const save = async () => {
    const values = await form.validateFields();
    const type = values.course_type === 'time' ? 'time' : 'lessons';
    const lessons = type === 'time' ? 0 : Number(values.total_lessons || 0);
    // 表单校验之外再做一次提交前兜底，防止负数课次数写库
    const nums = [lessons, values.duration_min, values.sort];
    if (nums.some((n: any) => n != null && (!Number.isFinite(Number(n)) || Number(n) < 0))) {
      message.warning('课次数、时长和排序均不能为负数');
      return;
    }
    if (type === 'time' && !VALID_MONTH_OPTIONS.some((o: any) => o.value === Number(values.valid_months))) {
      message.warning('请选择课程有效期');
      return;
    }
    const hours = calcCourseHours(values.duration_min, lessons);
    const limits = { course_type: type, total_lessons: lessons,
      unlimited_lessons: type === 'time' ? 1 : 0,
      valid_months: type === 'time' ? Number(values.valid_months) : 0, hours };
    setSaving(true);
    try {
      const body = isAdmin
        ? { ...values, ...limits, teacher_id: values.teacher_id || null, duration_min: Number(values.duration_min),
            status: Number(values.status), sort: Number(values.sort || 0) }
        : { title: values.title, category: values.category, description: values.description,
            cover_image: values.cover_image, photos: JSON.stringify(parsePhotos(values.photos)),
            duration_min: Number(values.duration_min), ...limits };
      if (isAdmin) {
        if (editing.id) await api.updateCourse(editing.id, body);
        else await api.createCourse(body);
      } else if (editing.id) {
        // 教师编辑已有课程：只改基本信息，状态 / 教师 / 排序保持原值；教师无删除接口
        await api.updateTeacherCourse(editing.id, body);
      } else {
        await api.applyCourse(body);
      }
      message.success('已保存');
      setEditing(null); load();
    } catch (e: any) { message.error(e.message); }
    finally { setSaving(false); }
  };

  const del = (id: any) => {
    modal.confirm({
      title: '确认删除该课程？', okText: '删除', cancelText: '取消', okButtonProps: { danger: true },
      onOk: async () => {
        setActingId(id);
        try { await api.deleteCourse(id); message.success('已删除'); load(); }
        finally { setActingId(null); }
      },
    });
  };
  const review = async (id: any, action: any) => {
    setActingId(id);
    try {
      await api.reviewCourse(id, action);
      message.success(action === 'approve' ? '已通过' : '已拒绝');
      load();
    } finally { setActingId(null); }
  };

  const openLessonEdit = (courseId: any, s: any) => {
    setLessonEdit({ courseId, record: s });
    const unlimited = isTimeCourse(s);
    lessonForm.setFieldsValue({
      // 不限课次没有总课次上限，表单不注册该字段，避免显示 0 或触发「已上大于总课次」校验
      ...(unlimited ? {} : { total_lessons: Number(s.total_lessons || 0) }),
      used_lessons: Number(s.used_lessons || 0),
      // 限课次课程不受有效期约束，不注册该字段，也不回填
      ...(unlimited ? { valid_until: s.valid_until ? dayjs(s.valid_until) : null } : {}),
    });
  };
  const saveLesson = async () => {
    const v = await lessonForm.validateFields();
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
    setLessonSaving(true);
    try {
      const updated = await api.updateCourseHours(lessonEdit.record.id, lessonEdit.courseId, {
        ...(unlimited ? {} : { total_lessons: total }),
        used_lessons: used,
        // 限课次课程不提交有效期，后端也会忽略该入参
        ...(unlimited ? { valid_until: v.valid_until ? dayjs(v.valid_until).format('YYYY-MM-DD') : null } : {}),
      });
      setDetail((prev: any) => ({
        ...prev,
        [lessonEdit.courseId]: {
          ...prev[lessonEdit.courseId],
          students: (prev[lessonEdit.courseId]?.students || []).map((s: any) =>
            s.id === lessonEdit.record.id ? { ...s, ...updated } : s),
        },
      }));
      message.success(unlimited ? '课次数与有效期已更新' : '课次数已更新');
      setLessonEdit(null);
    } catch (e: any) { message.error(e.message); }
    finally { setLessonSaving(false); }
  };

  const columns: any[] = [
    {
      title: '课程', key: 'course', render: (_: any, c: any) => (
        <Space size={8}>
          {c.cover_image
            ? <AntImage src={c.cover_image} width={48} height={36} style={{ objectFit: 'cover', borderRadius: 4 }} />
            : <div style={{ width: 48, height: 36, borderRadius: 4, background: '#f0f0f0' }} />}
          <span>{c.title}</span>
          {parsePhotos(c.photos).length > 0 && (
            <Tag color="blue">{parsePhotos(c.photos).length} 张照片</Tag>
          )}
        </Space>
      ),
    },
    { title: '分类', dataIndex: 'category', key: 'category' },
    { title: '教师', dataIndex: 'teacher_name', key: 'teacher_name', render: (v: any) => v || '-' },
    { title: '单次时长', dataIndex: 'duration_min', key: 'duration_min', render: (v: any) => `${v} 分钟` },
    { title: '课程类型', key: 'course_type', render: (_: any, c: any) => <Tag color={courseTypeOf(c) === 'time' ? 'purple' : 'blue'}>{courseTypeLabel(courseTypeOf(c))}</Tag> },
    { title: '默认课次', dataIndex: 'total_lessons', key: 'total_lessons', render: (v: any, c: any) => (courseTypeOf(c) === 'time' ? '不限' : Number(v || 0)) },
    { title: '有效期', dataIndex: 'valid_months', key: 'valid_months', render: (v: any, c: any) => (courseTypeOf(c) === 'lessons' ? '不限' : validMonthsText(v)) },
    { title: '总时长(h)', dataIndex: 'hours', key: 'hours', render: (v: any) => Number(v || 0) },
    { title: '状态', dataIndex: 'status', key: 'status', render: (s: any) => <StatusTag s={s} /> },
    {
      title: '操作', key: 'action', render: (_: any, c: any) => (
        <Space size={4} wrap onClick={(e: any) => e.stopPropagation()}>
          <Button size="small" onClick={() => openEdit(c)}>编辑</Button>
          {isAdmin && <>
            <Button size="small" danger loading={actingId === c.id} onClick={() => del(c.id)}>删除</Button>
            {c.status === 2 && <>
              <Button size="small" type="primary" loading={actingId === c.id} onClick={() => review(c.id, 'approve')}>通过</Button>
              <Button size="small" loading={actingId === c.id} onClick={() => review(c.id, 'reject')}>拒绝</Button>
            </>}
          </>}
        </Space>
      ),
    },
  ];

  const expandedRowRender = (record: any) => {
    const d = detail[record.id];
    if (!d) return <Typography.Text type="secondary">加载中…</Typography.Text>;
    const studentCols = [
      { title: '学员', dataIndex: 'name' },
      { title: '手机号', dataIndex: 'phone', render: (v: any) => v || '-' },
      { title: '排课课次', dataIndex: 'bookings', render: (v: any) => Number(v || 0) },
      { title: '总课次', dataIndex: 'total_lessons', render: (v: any, s: any) => totalText(v, isTimeCourse(s) ? 1 : 0) },
      { title: '已上课次', dataIndex: 'used_lessons', render: (v: any) => <b style={{ color: '#2c6b48' }}>{Number(v || 0)}</b> },
      { title: '剩余课次', dataIndex: 'remaining_lessons', render: (v: any, s: any) => <b style={{ color: '#a8843a' }}>{remainingText(v, isTimeCourse(s) ? 1 : 0)}</b> },
      // 限课次不限课时不受有效期约束，不展示该列
      ...(isTimeCourse(record) ? [{ title: '有效期至', dataIndex: 'valid_until', render: (v: any) => validUntilText(v) }] : []),
      {
        title: '操作', key: 'lesson_op',
        render: (_: any, s: any) => (
          <Button size="small" type="link" onClick={(e: any) => { e.stopPropagation(); openLessonEdit(record.id, s); }}>
            设置课次
          </Button>
        ),
      },
    ];
    return (
      <div className="detail-box">
        <div className="detail-sec">
          <b>课程简介</b>
          <Typography.Paragraph type="secondary" style={{ margin: 0 }}>{d.course?.description || '（暂无简介）'}</Typography.Paragraph>
        </div>
        {parsePhotos(d.course?.photos).length > 0 && (
          <div className="detail-sec">
            <b>课程照片（{parsePhotos(d.course?.photos).length}）</b>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {parsePhotos(d.course?.photos).map((src: any, i: any) => (
                <AntImage key={i} src={src} width={96} height={72} style={{ objectFit: 'cover', borderRadius: 6 }} />
              ))}
            </div>
          </div>
        )}
        <div className="detail-sec">
          <b>在读学员（{d.students?.length || 0}）</b>
          {d.students?.length
            ? <Table size="small" className="sub-table" rowKey="id" pagination={false} dataSource={d.students} columns={studentCols} />
            : <Typography.Text type="secondary">暂无学员</Typography.Text>}
        </div>
      </div>
    );
  };

  return (
    <>
      <Typography.Title level={4} style={{ marginTop: 0 }}>课程管理</Typography.Title>
      <Typography.Paragraph type="secondary">
        {isAdmin ? '维护工作室课程，可编辑 / 删除 / 审核教师申请' : '可编辑本人课程的全部基本信息、提交新课申请；课程不能删除'}
      </Typography.Paragraph>
      <Space style={{ marginBottom: 14 }}>
        <Button type="primary" onClick={openNew}>{isAdmin ? '+ 新增课程' : '+ 申请新增课程'}</Button>
      </Space>

      <Card size="small" styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id"
          dataSource={list}
          columns={columns}
          expandable={{
            expandRowByClick: true,
            expandedRowKeys: expanded ? [expanded] : [],
            onExpand: toggle,
            expandedRowRender,
          }}
          pagination={false}
          locale={{ emptyText: '暂无课程' }}
        />
      </Card>

      <Modal
        open={!!editing}
        title={editing?.id ? '编辑课程' : (isAdmin ? '新增课程' : '申请新增课程')}
        okText="保存" cancelText="取消" confirmLoading={saving}
        onOk={save} onCancel={() => setEditing(null)} forceRender
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item label="课程封面" name="cover_image">
            <CoverPicker />
          </Form.Item>
          <Form.Item label="课程照片" name="photos">
            <PhotoPicker hint="可添加多张，不限制数量；会展示在小程序课程详情页。" />
          </Form.Item>
          <Form.Item label="课程名称" name="title" rules={[{ required: true, message: '请输入课程名称' }]}>
            <Input />
          </Form.Item>
          <Form.Item label="分类" name="category" rules={[{ required: true, message: '请输入分类' }]}>
            <Input />
          </Form.Item>
          {isAdmin && (
            <Form.Item label="授课教师" name="teacher_id">
              <Select allowClear placeholder="未指定" options={teachers.map((t: any) => ({ value: t.id, label: t.name }))} />
            </Form.Item>
          )}
          <Form.Item label="单次时长（分钟）" name="duration_min" rules={[{ required: true, message: '请输入时长' }, nonNegativeNumber('时长')]}>
            <InputNumber min={1} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label="课程类型" name="course_type" rules={[{ required: true, message: '请选择课程类型' }]}
            extra="课程只分两种：限课时按有效期约束、不限课次；限课次按总课次约束、不设有效期">
            <Radio.Group optionType="button" buttonStyle="solid" options={COURSE_TYPES} />
          </Form.Item>
          {watchedType === 'time' ? (
            <Form.Item label="有效期" name="valid_months" rules={[{ required: true, message: '请选择有效期' }]}
              extra="报名审核通过日的次日开始计算；到期后不能再预约，课次不限">
              <Select options={VALID_MONTH_OPTIONS} placeholder="请选择有效期" />
            </Form.Item>
          ) : (
            <Form.Item label="默认总课次数" name="total_lessons" rules={[{ required: true, message: '请输入总课次数' }, nonNegativeInt('总课次数')]}
              extra="学员报名时的默认总课次数；不限有效期，可在学生管理里单独调整">
              <InputNumber min={0} precision={0} style={{ width: '100%' }} />
            </Form.Item>
          )}
          <Form.Item label="课程总时长（小时）" extra="由单次时长 × 默认总课次数自动计算，仅供教师统计总体授课时长，不作为学员课次口径">
            <InputNumber value={totalHours} readOnly disabled precision={2} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label="描述" name="description">
            <Input.TextArea rows={3} />
          </Form.Item>
          {isAdmin && (
            <>
              <Form.Item label="状态" name="status">
                <Select options={[{ value: 1, label: '上架' }, { value: 0, label: '下架' }, { value: 2, label: '待审核' }]} />
              </Form.Item>
              <Form.Item label="排序" name="sort" rules={[nonNegativeInt('排序')]} extra="数字越小越靠前；编辑时保留原值，不填默认 0">
                <InputNumber min={0} precision={0} style={{ width: '100%' }} />
              </Form.Item>
            </>
          )}
          {!isAdmin && <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
            {editing?.id ? '修改后直接保存，课程状态与归属保持不变。' : '提交后将进入「待审核」，由管理员通过后上架。'}
          </Typography.Paragraph>}
        </Form>
      </Modal>

      <Modal
        open={!!lessonEdit}
        title={lessonEdit
          ? `${isTimeCourse(lessonEdit.record) ? '设置课次与有效期' : '设置课次'} · ${lessonEdit.record.name || '学员'}`
          : '设置课次'}
        okText="保存" cancelText="取消" confirmLoading={lessonSaving}
        onOk={saveLesson} onCancel={() => setLessonEdit(null)} forceRender
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
          {isTimeCourse(lessonEdit?.record)
            ? '限课时不限课次：不限制总课次数，只受有效期约束。已上课次在教师打卡后自动 +1；有效期留空则按报名审核通过日的次日 + 课程有效期月数自动计算。'
            : '限课次不限课时：总课次由报名时课程默认课次初始化，已上课次在教师打卡后自动 +1，不受有效期约束。'}
        </Typography.Paragraph>
        <Form form={lessonForm} layout="vertical" preserve={false}>
          {isTimeCourse(lessonEdit?.record) ? (
            <Form.Item label="总课次数"><Input value="不限" disabled style={{ width: '100%' }} /></Form.Item>
          ) : (
            <Form.Item label="总课次数" name="total_lessons" rules={[{ required: true, message: '请输入总课次数' }, nonNegativeInt('总课次数')]}>
              <InputNumber min={0} precision={0} style={{ width: '100%' }} />
            </Form.Item>
          )}
          <Form.Item label="已上课次数" name="used_lessons" rules={[{ required: true, message: '请输入已上课次数' }, nonNegativeInt('已上课次数')]}>
            <InputNumber min={0} precision={0} style={{ width: '100%' }} />
          </Form.Item>
          {isTimeCourse(lessonEdit?.record) && (
            <Form.Item label="有效期截止日期" name="valid_until" extra="限课时不限课次的课程可手动指定；留空则自动计算，清空表示不再使用手动日期">
              <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" allowClear placeholder="自动计算" />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </>
  );
}
