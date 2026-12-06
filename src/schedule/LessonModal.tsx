import { useEffect, useRef, useState } from 'react';
import {
  Modal, Select, Input, DatePicker, TimePicker, Radio, Button, Space, Typography,
} from 'antd';
import dayjs from 'dayjs';
import { LESSON_STATUS, REPEAT_OPTIONS, repeatLabel, hhmm, parseTime, toTimeStr, snapHour, weekOf } from './utils.ts';
import type { AnyRecord, Lesson } from '../types.ts';

const CHECKIN_LABEL: Record<string, string> = {
  normal: '已打卡', makeup: '已补打卡', student_cancel: '学员取消', teacher_cancel: '教师取消',
};

type LessonModalProps = {
  open: boolean;
  lesson?: Lesson | null;
  initial?: AnyRecord | null;
  meta: AnyRecord;
  busy?: boolean;
  onFormChange?: (form: AnyRecord) => void;
  onCancel: () => void;
  onSubmit: (form: AnyRecord) => void;
  onDelete: (lesson: Lesson) => void;
  readOnly?: boolean;
};

function toDayjs(v: any) {
  const h = Math.floor(v), m = Math.round((v - h) * 60);
  return dayjs().hour(h).minute(m).second(0).millisecond(0);
}

function initialForm(lesson: any, initial: any, meta: any) {
  // 管理员：编辑时用课程本身的教师，新建时优先用「拖拽落点泳道」的教师，最后才回落到表单默认值
  const t = meta.isAdmin
    ? (lesson?.teacher_id ?? initial?.teacherId ?? meta.defaultTeacherId)
    : meta.myTeacherId;
  if (lesson) {
    return {
      course_id: lesson.course_id ?? undefined,
      title: lesson.title || '',
      teacher_id: t ?? undefined,
      classroom_id: lesson.classroom_id ?? undefined,
      student_ids: Array.isArray(lesson.student_ids) ? [...lesson.student_ids] : [],
      slot_date: lesson.slot_date,
      start: parseTime(lesson.start_time),
      end: parseTime(lesson.end_time),
      remark: lesson.remark || '',
      lesson_status: lesson.lesson_status || 'normal',
      semester_id: lesson.semester_id ?? undefined,
      repeat: 'none',
    };
  }
  const s = initial?.start ?? 9;
  // 新建时默认时长取课程模板预设（课程的单次时长）；拖拽出的区域优先
  const defaultDurH = Math.max(0.25, Math.min(4, Number(meta.defaultDurationMin) / 60 || 1));
  return {
    course_id: meta.defaultCourseId,
    title: meta.defaultCourseTitle || '',
    teacher_id: t ?? undefined,
    classroom_id: initial?.classroomId ?? meta.defaultClassroomId,
    student_ids: [],
    slot_date: initial?.date,
    start: s,
    end: Math.min(meta.settings?.endHour ?? 23,
      s + (initial?.end && initial.end > s ? initial.end - s : defaultDurH)),
    remark: meta.defaultRemark || '',
      lesson_status: 'normal',
      semester_id: meta.defaultSemesterId ?? initial?.semesterId ?? undefined,
      repeat: meta.defaultRepeat || 'none',
    };
  }

export default function LessonModal({
  open, lesson, initial, meta, busy, onFormChange,
  onCancel, onSubmit, onDelete, readOnly = false,
}: LessonModalProps) {
  const [f, setF] = useState(() => initialForm(lesson, initial, meta));
  const [err, setErr] = useState('');
  const set = (patch: any) => { setF((v: any) => ({ ...v, ...patch })); setErr(''); };

  // 把表单变化同步给画布：草稿轮廓与「待移除」置灰跟着教师 / 教室 / 日期 / 时段实时更新
  const changeRef = useRef(onFormChange);
  changeRef.current = onFormChange;
  useEffect(() => { changeRef.current?.(f); }, [f]);
  const settings = meta.settings || { startHour: 7, endHour: 23 };

  const courseOptions = (meta.courses || []).map((c: any) => ({
    value: c.id, label: `${c.title}${c.duration_min ? ` · ${c.duration_min}min` : ''}`,
  }));
  const teacherOptions = (meta.teachers || []).map((t: any) => ({ value: t.id, label: t.name }));
  const roomOptions = (meta.classrooms || []).filter((r: any) => r.status !== 0).map((r: any) => ({ value: r.id, label: r.name }));
  const memberOptions = (meta.members || []).map((m: any) => ({ value: m.id, label: m.name }));
  const submit = () => {
    if (!f.title?.trim()) return setErr('请填写课程名称');
    if (!f.teacher_id) return setErr('请选择上课教师');
    if (!f.slot_date) return setErr('请选择上课日期');
    if (f.end <= f.start) return setErr('结束时间需晚于开始时间');
    if (f.start < settings.startHour || f.end > settings.endHour) {
      return setErr(`上课时间需在 ${settings.startHour}:00–${settings.endHour}:00 之间`);
    }
    onSubmit({
      course_id: f.course_id ?? null,
      title: f.title.trim(),
      teacher_id: f.teacher_id,
      classroom_id: f.classroom_id ?? null,
      student_ids: f.student_ids,
      slot_date: f.slot_date,
      start_time: toTimeStr(f.start),
      end_time: toTimeStr(f.end),
      remark: f.remark || '',
      lesson_status: f.lesson_status,
      semester_id: f.semester_id ?? null,
      repeat: f.repeat,
    });
  };

  return (
    <Modal
      open={open}
      title={readOnly ? '课程详情' : (lesson ? '编辑课程' : '新建课程')}
      width={560}
      onCancel={onCancel}
      mask={{ closable: false }}
      styles={{ mask: { backgroundColor: 'rgba(30, 26, 18, .2)' } }}
      footer={
        readOnly ? (
          <div className="sc-modal-footer">
            <span />
            <Space><Button type="primary" onClick={onCancel}>关闭</Button></Space>
          </div>
        ) : (
          <div className="sc-modal-footer">
            <div>
              {lesson && (
                <Space>
                  <Button danger size="small" onClick={() => onDelete(lesson)}>删除本节</Button>
                </Space>
              )}
            </div>
            <Space>
              <Button onClick={onCancel}>取消</Button>
              <Button type="primary" loading={busy} onClick={submit}>{lesson ? '保存修改' : '创建课程'}</Button>
            </Space>
          </div>
        )
      }
    >
      {readOnly && (
        <Typography.Paragraph type="secondary" className="sc-form-tip" style={{ marginTop: 0 }}>
          {lesson?.checked
            ? '本节课程已打卡，时间、课程、教室与学员名单均已锁定，不可修改或删除。需先到「打卡管理」撤销打卡后才能变更。'
            : '当前为只读查看模式，点击课表工具栏「编辑课表」后可修改课程。'}
        </Typography.Paragraph>
      )}
      {lesson?.checked && (
        <div className="sc-checked-banner">
          <span className="sc-checked-dot" />
          打卡状态：已打卡
          {lesson.checkinType && lesson.checkinType !== 'normal' && `（${CHECKIN_LABEL[lesson.checkinType] || lesson.checkinType}）`}
          {lesson.checkedAt && ` · ${String(lesson.checkedAt).slice(0, 16).replace('T', ' ')}`}
          {lesson.checkinNote && ` · ${lesson.checkinNote}`}
        </div>
      )}
      <div className="sc-form-grid">
        <div className="sc-form-item sc-span2">
          <label>课程名称 <em>*</em></label>
          <Space.Compact style={{ width: '100%' }}>
            <Select style={{ width: '46%' }} placeholder="选择课程模板" allowClear disabled={readOnly}
              options={courseOptions} value={f.course_id}
              onChange={(v: any) => {
                const c = (meta.courses || []).find((x: any) => x.id === v);
                set({ course_id: v, title: v ? (c?.title || f.title) : f.title });
              }} />
            <Input style={{ width: '54%' }} placeholder="课程名称（可自定义）" value={f.title} disabled={readOnly}
              onChange={(e: any) => set({ title: e.target.value })} />
          </Space.Compact>
        </div>

        <div className="sc-form-item">
          <label>上课教师 <em>*</em></label>
          <Select style={{ width: '100%' }} placeholder="选择教师" options={teacherOptions}
            value={f.teacher_id} disabled={readOnly || !meta.isAdmin}
            onChange={(v: any) => set({ teacher_id: v })} />
        </div>
        <div className="sc-form-item">
          <label>教室</label>
          <Select style={{ width: '100%' }} placeholder="选择教室" allowClear options={roomOptions}
            value={f.classroom_id} disabled={readOnly} onChange={(v: any) => set({ classroom_id: v })} />
        </div>

        <div className="sc-form-item sc-span2">
          <label>上课学生（可多选、可搜索）</label>
          <Select style={{ width: '100%' }} mode="multiple" allowClear showSearch
            optionFilterProp="label" maxTagCount="responsive" placeholder="搜索并选择学生"
            options={memberOptions} value={f.student_ids} disabled={readOnly}
            onChange={(v: any) => set({ student_ids: v })} />
        </div>

        <div className="sc-form-item">
          <label>所属学期</label>
          <Select style={{ width: '100%' }} placeholder="选择学期" options={(meta.semesters || []).map((s: any) => ({ value: s.id, label: s.name }))}
            value={f.semester_id} disabled={readOnly} onChange={(v: any) => set({ semester_id: v })} />
        </div>
        {!lesson && (
          <div className="sc-form-item">
            <label>重复</label>
            <Select style={{ width: '100%' }} options={REPEAT_OPTIONS} value={f.repeat}
              disabled={readOnly} onChange={(v: any) => set({ repeat: v })} />
            {f.repeat !== 'none' && (
              <span className="sc-hint">创建后按学期范围向后顺延，不改动之前的日期</span>
            )}
          </div>
        )}
        <div className="sc-form-item">
          <label>上课日期</label>
          <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" value={f.slot_date ? dayjs(f.slot_date) : null}
            disabled={readOnly} onChange={(d: any) => set({ slot_date: d ? d.format('YYYY-MM-DD') : '' })} />
        </div>
        <div className="sc-form-item">
          <label>时段</label>
          <Space.Compact style={{ width: '100%' }}>
            <TimePicker style={{ width: '50%' }} format="HH:mm" needConfirm={false} minuteStep={30}
              value={toDayjs(f.start)} disabled={readOnly}
              disabledTime={() => ({ disabledHours: () => [
                ...Array.from({ length: settings.startHour }, (_: any, i: any) => i),
                ...Array.from({ length: 24 - settings.endHour }, (_: any, i: any) => settings.endHour + i),
              ] })}
              onChange={(d: any) => d && set({ start: snapHour(parseTime(d.format('HH:mm')), settings) })} />
            <TimePicker style={{ width: '50%' }} format="HH:mm" needConfirm={false} minuteStep={30}
              value={toDayjs(f.end)} disabled={readOnly}
              disabledTime={() => ({ disabledHours: () => [
                ...Array.from({ length: settings.startHour }, (_: any, i: any) => i),
                ...Array.from({ length: 24 - settings.endHour }, (_: any, i: any) => settings.endHour + i),
              ] })}
              onChange={(d: any) => d && set({ end: snapHour(parseTime(d.format('HH:mm')), settings) })} />
          </Space.Compact>
        </div>

        <div className="sc-form-item">
          <label>课程状态</label>
          <Radio.Group value={f.lesson_status} disabled={readOnly} onChange={(e: any) => set({ lesson_status: e.target.value })}>
            {LESSON_STATUS.map((s: any) => <Radio.Button key={s.value} value={s.value}>{s.label}</Radio.Button>)}
          </Radio.Group>
        </div>
        <div className="sc-form-item">
          <label>备注</label>
          <Input placeholder="如：带教材、需调琴" value={f.remark} disabled={readOnly}
            onChange={(e: any) => set({ remark: e.target.value })} />
        </div>
      </div>

      {f.slot_date && (
        <div className="sc-form-summary">
          {f.slot_date} {weekOf(f.slot_date)} · {hhmm(f.start)}–{hhmm(f.end)}
          {!lesson && f.repeat && f.repeat !== 'none'
            ? ` · ${repeatLabel(f.repeat)}至学期结束` : ''}
        </div>
      )}
      {err && <div className="sc-form-error">{err}</div>}
      {!readOnly && (
        <Typography.Paragraph type="secondary" className="sc-form-tip">
          规则：同一位教师的时段重叠以<b>最新改动为准</b>，旧课会被替换。
        </Typography.Paragraph>
      )}
    </Modal>
  );
}
