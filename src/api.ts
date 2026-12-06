import type { AnyRecord, ApiError, User } from './types';

// 后端 API 封装。接口统一在 /goldenkey/api 下（页面在 /goldenkeyadmin/，两者前缀不同）。
const BASE = '/goldenkey/api';

// 401 时清除失效 token 并回到登录页（自愈，避免卡在"已登录但接口全 401"）
function clearSessionAndRedirect() {
  localStorage.removeItem('gk_token');
  localStorage.removeItem('gk_user');
  // 回站点根（跟着 Vite base 走，避免写死路径）
  window.location.href = import.meta.env.BASE_URL || '/goldenkeyadmin/';
}

async function request(path: string, options: RequestInit = {}): Promise<any> {
  const token = localStorage.getItem('gk_token');
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...((options.headers as AnyRecord) || {}) };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(BASE + path, { ...options, headers });
  if (res.status === 401) {
    clearSessionAndRedirect();
    throw new Error('登录已失效，请重新登录');
  }
  const data = await res.json().catch(() => ({}));
  // 后端 5xx 自动上报，管理员能在「错误日志」里看到接口异常
  if (res.status >= 500) {
    // 带上服务端返回的内部错误摘要（data.detail），上报日志里能直接看到真实原因，不必翻服务端日志
    const detail = data.detail || '';
    reportFrontendError({
      message: `接口 ${path} 返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`,
      // 服务端调用栈随 500 响应返回，写入日志的 stack 字段，后台「错误日志」可直接看到出错位置。
      stack: data.stack || '',
      url: `${BASE}${path}`,
      details: JSON.stringify({ status: res.status, method: options.method || 'GET', error: data.error || '', detail }),
    });
  }
  if (!res.ok) {
    const err = new Error(data.error || '请求失败') as ApiError;
    err.status = res.status;
    // 把服务端返回的排障信息挂到 Error 上，页面才能把脚本输出展示出来
    err.detail = data.detail || '';
    err.output = data.output || '';
    throw err;
  }
  return data;
}

// 前端错误上报：独立 fetch，不走 request()，避免上报失败时递归触发自己的错误捕获
const reported = new Map<string, number>();
export function reportFrontendError({
  message, stack, url, details, level = 'error',
}: {
  message?: unknown; stack?: unknown; url?: string; details?: unknown; level?: string;
}) {
  try {
    const now = Date.now();
    const text = String(message || '');
    if (!text) return;
    // 同一错误 8 秒内只报一次，避免循环报错刷屏
    if (now - (reported.get(text) || 0) < 8000) return;
    reported.set(text, now);
    if (reported.size > 200) reported.clear();
    const user = currentUser();
    fetch(`${BASE}/logs/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'admin', level, message: text.slice(0, 2000),
        stack: String(stack || '').slice(0, 8000),
        url: url || window.location.href,
        details: details == null ? '' : details,
        role: user?.role || '', userId: user?.username || '',
      }),
    }).catch(() => {});
  } catch { /* 上报失败绝不能影响页面 */ }
}

function qs(obj: AnyRecord): string {
  const p = new URLSearchParams();
  for (const k in obj) if (obj[k] !== '' && obj[k] != null) p.set(k, obj[k]);
  const s = p.toString();
  return s ? '?' + s : '';
}

// 轻量埋点上报：直接 fetch，不走 request()，避免埋点失败触发错误上报造成递归
export function trackEvent(event: string, props: AnyRecord = {}): void {
  try {
    const user = currentUser();
    let sid = sessionStorage.getItem('gk_sid');
    if (!sid) {
      sid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem('gk_sid', sid);
    }
    fetch(`${BASE}/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: String(event || '').slice(0, 64), source: 'admin',
        page: `${window.location.pathname}${window.location.search}`,
        sessionId: sid, role: user?.role || '', userId: user?.username || '',
        props,
      }),
    }).catch(() => {});
  } catch { /* 埋点失败绝不影响页面 */ }
}

// 读取当前登录用户（角色 / teacherId）
export function currentUser(): User | null {
  try { return JSON.parse(localStorage.getItem('gk_user') || 'null'); } catch { return null; }
}

// 教师端统一补 teacherId：令牌里的身份由后端校验，这里显式带上便于接口按本人过滤 / 放行。
// 管理员不带头 teacherId，保持原有全量视图。gk_user 在应用启动时由 /me 的服务端结果覆盖。
function withTeacherScope(payload: AnyRecord = {}): AnyRecord {
  const u = currentUser();
  if (u && u.role === 'teacher' && u.teacherId != null) return { ...payload, teacherId: u.teacherId };
  return payload;
}

// 接口返回均为后端动态 JSON；satisfies 给参数提供 any 上下文，同时保留精确的方法名（不会因索引签名变成可能 undefined）
export const api = {
  login: (username: any, password: any) => request('/admin/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  me: () => request('/me'),

  // 概览
  stats: () => request('/admin/stats'),
  charts: () => request('/admin/charts'),
  teacherStats: () => request('/teacher/stats'),
  teacherCharts: () => request('/teacher/charts'),

  teachers: () => request('/teachers'),

  // 教师本人资料（侧边栏头像弹窗用；与小程序共用 /teacher/profile）
  teacherProfile: () => request('/teacher/profile'),
  updateTeacherProfile: (body: any) => request('/teacher/profile', { method: 'PUT', body: JSON.stringify(body) }),

  // 教师管理（管理员）：档案 + 登录账号
  listAdminTeachers: (q = {}) => request('/admin/teachers' + qs(q)),
  // 单条详情：含履历与照片（列表为控制体积不含 base64 照片）
  adminTeacherDetail: (id: any) => request(`/admin/teachers/${id}`),
  createTeacher: (body: any) => request('/admin/teachers', { method: 'POST', body: JSON.stringify(body) }),
  updateTeacher: (id: any, body: any) => request(`/admin/teachers/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  resetTeacherPassword: (id: any, password: any) =>
    request(`/admin/teachers/${id}/password`, { method: 'PUT', body: JSON.stringify({ password }) }),
  deleteTeacher: (id: any) => request(`/admin/teachers/${id}`, { method: 'DELETE' }),

  // 课程
  listCourses: () => request('/admin/courses'),
  teacherCourses: () => request('/teacher/courses'),
  createCourse: (body: any) => request('/admin/courses', { method: 'POST', body: JSON.stringify(body) }),
  applyCourse: (body: any) => request('/teacher/courses', { method: 'POST', body: JSON.stringify(body) }),
  // 教师编辑本人课程基本信息（与小程序共用 /teacher/courses/:id，无删除接口）
  updateTeacherCourse: (id: any, body: any) => request(`/teacher/courses/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  updateCourse: (id: any, body: any) => request(`/admin/courses/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteCourse: (id: any) => request(`/admin/courses/${id}`, { method: 'DELETE' }),
  reviewCourse: (id: any, action: any) => request(`/admin/courses/${id}/review`, { method: 'PUT', body: JSON.stringify({ action }) }),
  courseDetail: (id: any) => request(`/admin/courses/${id}/detail`),
  teacherCourseDetail: (id: any) => request(`/teacher/courses/${id}/detail`),

  // 学生
  listMembers: () => request('/admin/members'),
  teacherStudents: () => request('/teacher/students'),
  studentDetail: (id: any) => request(`/admin/members/${id}/detail`),
  teacherStudentDetail: (id: any) => request(`/teacher/students/${id}/detail`),
  // 学员账号管理（仅管理员）
  setMemberStatus: (id: any, status: any) =>
    request(`/admin/members/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }) }),
  resetMemberPassword: (id: any) => request(`/admin/members/${id}/password`, { method: 'PUT', body: '{}' }),
  deleteMember: (id: any) => request(`/admin/members/${id}`, { method: 'DELETE' }),

  // 课程报名审核（管理员看全部 / 教师限自己名下课程）
  enrollments: (q = {}) => request('/admin/enrollments' + qs(q)),
  enrollmentStats: () => request('/admin/enrollments/stats'),
  reviewEnrollment: (id: any, action: any, note: any) =>
    request(`/admin/enrollments/${id}/review`, { method: 'PUT', body: JSON.stringify({ action, note }) }),

  // 预约审核（与报名审核同页；id 为课次 id，审核必须带 memberId）
  bookings: (q = {}) => request('/admin/bookings' + qs(q)),
  bookingsStats: () => request('/admin/bookings/stats'),
  reviewBooking: (lessonId: any, memberId: any, action: any, note: any) =>
    request(`/admin/bookings/${lessonId}/review`, {
      method: 'PUT', body: JSON.stringify({ memberId, action, note }),
    }),

  // 上课记录
  listRecords: (q = {}) => request('/admin/records' + qs(q)),
  teacherRecords: (q = {}) => request('/teacher/records' + qs(q)),

  // 学期（管理员创建，指定日期范围；学员端取当前学期标签）
  semesters: () => request('/admin/semesters'),
  publicSemesters: () => request('/semesters'),
  currentSemester: () => request('/semesters/current'),
  createSemester: (body: any) => request('/admin/semesters', { method: 'POST', body: JSON.stringify(body) }),
  updateSemester: (id: any, body: any) => request(`/admin/semesters/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  setCurrentSemester: (id: any) => request(`/admin/semesters/${id}/current`, { method: 'POST' }),
  deleteSemester: (id: any) => request(`/admin/semesters/${id}`, { method: 'DELETE' }),

  // 学生课程课次台账（对外口径为课次数；小时仅供教师总体时长统计）
  // 教师请求显式带 teacherId（管理员不必传），后端仍按令牌身份做最终权限校验
  courseHours: (q = {}) => request('/admin/course-hours' + qs(withTeacherScope(q))),
  updateCourseHours: (memberId: any, courseId: any, body: any) =>
    request(`/admin/course-hours/${memberId}/${courseId}`, {
      method: 'PUT', body: JSON.stringify(withTeacherScope(body)),
    }),

  // 错误日志（仅管理员）
  // 消息推送：模板 / 可选学员 / 发送
  pushTemplates: () => request('/admin/push/templates'),
  pushStudents: () => request('/admin/push/students'),
  savePushTemplateConfig: (body: any) => request('/admin/push/template-config', { method: 'PUT', body: JSON.stringify(body) }),
  sendPush: (body: any) => request('/admin/push/send', { method: 'POST', body: JSON.stringify(body) }),

  errorLogs: (q = {}) => request('/admin/logs' + qs(q)),
  clearErrorLogs: (before: any) => request('/admin/logs' + (before ? `?before=${before}` : ''), { method: 'DELETE' }),

  // 运维监控（仅管理员）
  opsOverview: () => request('/admin/ops/overview'),
  opsApiStats: (q = {}) => request('/admin/ops/api-stats' + qs(q)),
  opsApiTrend: (q = {}) => request('/admin/ops/api-trend' + qs(q)),
  opsSlowRequests: (q = {}) => request('/admin/ops/slow-requests' + qs(q)),
  opsTracks: (q = {}) => request('/admin/ops/tracks' + qs(q)),
  opsTrackStats: (q = {}) => request('/admin/ops/track-stats' + qs(q)),
  opsAudit: (q = {}) => request('/admin/ops/audit' + qs(q)),
  opsBackups: () => request('/admin/ops/backups'),
  opsCreateBackup: () => request('/admin/ops/backups', { method: 'POST', body: '{}' }),
  opsDeleteBackup: (name: any) => request(`/admin/ops/backups/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  opsDownloadBackup: async (name: any) => {
    const token = localStorage.getItem('gk_token');
    const res = await fetch(`${BASE}/admin/ops/backups/${encodeURIComponent(name)}/download`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) { clearSessionAndRedirect(); throw new Error('登录已失效，请重新登录'); }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '备份下载失败');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // 教师课程打卡
  checkinLessons: (q = {}) => request('/checkins/lessons' + qs(q)),
  // 切换本节课学员名单（不触发打卡）；已打卡课程需先撤销打卡
  setLessonStudents: (lessonId: any, memberIds: any, teacherId: any) =>
    request(`/checkins/lessons/${lessonId}/students`, {
      method: 'POST', body: JSON.stringify({ memberIds, teacherId }),
    }),
  doCheckin: (lessonId: any, type: any, note = '') =>
    request('/checkins', { method: 'POST', body: JSON.stringify({ lessonId, type, note }) }),
  undoCheckin: (lessonId: any) => request(`/checkins/${lessonId}`, { method: 'DELETE' }),
  checkinStats: (q = {}) => request('/checkins/stats' + qs(q)),

  // 排课管理：课程实例（独立于可约时段，支持学生/备注/状态/循环系列）
  // 教师的一切读写都显式带 teacherId，后端按令牌身份放行并限制为本人
  lessons: (query = {}) => request('/admin/lessons' + qs(withTeacherScope(query))),
  createLesson: (body: any) => request('/admin/lessons', { method: 'POST', body: JSON.stringify(withTeacherScope(body)) }),
  // 批量排课：一次请求/一次事务写入整段重复课程，避免逐节串行 HTTP
  batchCreateLessons: (body: any) => request('/admin/lessons/batch', { method: 'POST', body: JSON.stringify(withTeacherScope(body)) }),
  updateLesson: (id: any, body: any) => request(`/admin/lessons/${id}`, {
    method: 'PUT', body: JSON.stringify(withTeacherScope(body)),
  }),
  deleteLesson: (id: any) => request(`/admin/lessons/${id}` + qs(withTeacherScope()), { method: 'DELETE' }),
  duplicateLesson: (id: any) => request(`/admin/lessons/${id}/duplicate` + qs(withTeacherScope()), { method: 'POST' }),
  restoreLessons: (body: any) => request('/admin/lessons/restore', {
    method: 'POST', body: JSON.stringify(withTeacherScope(body)),
  }),
  // 批量删除：复用 restore 的「空快照」语义（只给 ids、不传 lessons，事务内删除课程及学生关联）
  deleteLessons: (ids: any) => request('/admin/lessons/restore', {
    method: 'POST', body: JSON.stringify(withTeacherScope({ ids, lessons: [] })),
  }),
  // 一键重置：按学期或日期范围清空课程（服务端即时生效，不需要再走完成编辑）
  resetLessons: (body: any) => request('/admin/lessons/reset', {
    method: 'POST', body: JSON.stringify(withTeacherScope(body)),
  }),
  exportLessons: async (query = {}) => {
    const token = localStorage.getItem('gk_token');
    const res = await fetch(`${BASE}/admin/lessons/export${qs(query)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) { clearSessionAndRedirect(); throw new Error('登录已失效，请重新登录'); }
    if (!res.ok) throw new Error('导出失败');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `课表_${query.from || ''}_${query.to || ''}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },

  // 教室 / 琴房
  classrooms: () => request('/admin/classrooms'),
  createClassroom: (body: any) => request('/admin/classrooms', { method: 'POST', body: JSON.stringify(body) }),
  updateClassroom: (id: any, body: any) => request(`/admin/classrooms/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteClassroom: (id: any) => request(`/admin/classrooms/${id}`, { method: 'DELETE' }),
} satisfies Record<string, (...args: any[]) => any>;
