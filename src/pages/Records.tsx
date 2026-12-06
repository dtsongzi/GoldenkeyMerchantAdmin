import { useEffect, useMemo, useState } from 'react';
import { Select, Table, Tag, Space, Typography, Card } from 'antd';
import { api, currentUser } from '../api.ts';
import { CalendarHeat } from '../components/Heat.tsx';
import type { User } from '../types.ts';

export default function Records({ user }: { user?: User | null }) {
  // fail-closed：取不到角色时按最小权限 teacher 处理
  const role = user?.role || currentUser()?.role || 'teacher';
  const isAdmin = role === 'admin';
  const [list, setList] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [f, setF] = useState<Record<string, any>>({ courseId: '', teacherId: '', memberId: '' });
  const [selectedDate, setSelectedDate] = useState('');

  useEffect(() => {
    api.teachers().then(setTeachers).catch(() => {});
    (isAdmin ? api.listCourses() : api.teacherCourses()).then(setCourses).catch(() => {});
    (isAdmin ? api.listMembers() : api.teacherStudents()).then(setStudents).catch(() => {});
  }, []);

  const load = (nextF = f) => {
    const q: Record<string, any> = {};
    if (nextF.courseId) q.courseId = nextF.courseId;
    if (nextF.memberId) q.memberId = nextF.memberId;
    if (isAdmin && nextF.teacherId) q.teacherId = nextF.teacherId;
    const p = isAdmin ? api.listRecords(q) : api.teacherRecords(q);
    p.then(setList).catch(() => setList([]));
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  // 选定筛选项后立即查询，无需再点「查询」
  const set = (k: any, v: any) => {
    const next = { ...f, [k]: v };
    setF(next);
    setSelectedDate(''); // 切换筛选条件时清除日期，与打卡统计一致
    load(next);
  };

  // 日历与下方列表共用同一份已筛选记录：一节课一次打卡只算一个课次，取消不计入
  const distribution = useMemo(() => {
    const seen = new Set<any>();
    const map: Record<string, number> = {};
    list.forEach((r: any) => {
      if (r.checkin_type === 'student_cancel' || r.checkin_type === 'teacher_cancel') return;
      const key = r.checkin_id ?? r.record_key;
      if (seen.has(key)) return;
      seen.add(key);
      if (!r.class_date) return;
      map[r.class_date] = (map[r.class_date] || 0) + 1;
    });
    return Object.entries(map).map(([date, count]) => ({ date, count }));
  }, [list]);

  // 日历点选日期只过滤列表，日历本身仍展示当前筛选下的完整分布
  const filteredList = useMemo(
    () => (selectedDate ? list.filter((r: any) => r.class_date === selectedDate) : list),
    [list, selectedDate],
  );

  const columns: any[] = [
    { title: '日期', dataIndex: 'class_date', key: 'class_date' },
    { title: '时间', key: 'time', render: (_: any, r: any) => `${r.start_time} - ${r.end_time}` },
    { title: '学员', dataIndex: 'member_name', key: 'member_name', render: (v: any) => v || '-' },
    { title: '课程', dataIndex: 'course_title', key: 'course_title', render: (v: any) => v || '-' },
    { title: '教师', dataIndex: 'teacher_name', key: 'teacher_name', render: (v: any) => v || '-' },
    {
      title: '状态', dataIndex: 'checkin_type', key: 'status',
      render: (v: any) => {
        if (v === 'student_cancel') return <Tag>学员取消</Tag>;
        if (v === 'teacher_cancel') return <Tag>教师取消</Tag>;
        return v === 'makeup' ? <Tag color="gold">已补打卡</Tag> : <Tag color="green">已上课</Tag>;
      },
    },
  ];

  return (
    <>
      <Typography.Title level={4} style={{ marginTop: 0 }}>上课记录</Typography.Title>
      <Typography.Paragraph type="secondary">
        课次分布日历与下方记录列表共用课程、教师、学生筛选，数据均来自课程打卡；取消记录只在列表中展示，不计入日历。选择筛选项后立即生效，点击日历日期可进一步筛选当天记录，再次点击取消日期筛选。
      </Typography.Paragraph>

      <Card size="small" style={{ marginBottom: 14 }}>
        <Space wrap>
          <Select style={{ width: 240 }} showSearch optionFilterProp="label" placeholder="全部课程" allowClear value={f.courseId || undefined}
            onChange={(v: any) => set('courseId', v || '')} options={courses.map((c: any) => ({ value: c.id, label: c.title }))} />
          {isAdmin && (
            <Select style={{ width: 220 }} showSearch optionFilterProp="label" placeholder="全部教师" allowClear value={f.teacherId || undefined}
              onChange={(v: any) => set('teacherId', v || '')} options={teachers.map((t: any) => ({ value: t.id, label: t.name }))} />
          )}
          <Select style={{ width: 220 }} showSearch optionFilterProp="label" placeholder="全部学生" allowClear value={f.memberId || undefined}
            onChange={(v: any) => set('memberId', v || '')} options={students.map((m: any) => ({ value: m.id, label: m.name }))} />
        </Space>
      </Card>

      <Card size="small" title="课次分布（日历）" style={{ marginBottom: 14 }}
        extra={selectedDate ? <Typography.Link onClick={() => setSelectedDate('')}>清除日期筛选</Typography.Link> : null}>
        <CalendarHeat distribution={distribution} selectedDate={selectedDate} onSelectDate={setSelectedDate} />
      </Card>

      <Card size="small" title={`记录明细${selectedDate ? ' · ' + selectedDate : ''}`}>
        <Table rowKey="record_key" dataSource={filteredList} columns={columns}
          pagination={{ pageSize: 12, showSizeChanger: false }}
          locale={{ emptyText: selectedDate ? `${selectedDate} 暂无记录` : '暂无记录' }} />
      </Card>
    </>
  );
}
