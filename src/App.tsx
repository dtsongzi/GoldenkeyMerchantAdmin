import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Layout, Menu, Button, Typography, Badge, Spin, Avatar, Tooltip } from 'antd';
import { LogoutOutlined, DashboardOutlined, BookOutlined, TeamOutlined, CalendarOutlined, FileTextOutlined, AuditOutlined, IdcardOutlined, CheckCircleOutlined, ScheduleOutlined, HomeOutlined, BugOutlined, HddOutlined, NotificationOutlined } from '@ant-design/icons';
import Login from './pages/Login.tsx';
import Dashboard from './pages/Dashboard.tsx';
import Courses from './pages/Courses.tsx';
import Students from './pages/Students.tsx';
import Schedule from './pages/Schedule.tsx';
import Records from './pages/Records.tsx';
import Enrollments from './pages/Enrollments.tsx';
import Teachers from './pages/Teachers.tsx';
import Checkins from './pages/Checkins.tsx';
import Semesters from './pages/Semesters.tsx';
import Classrooms from './pages/Classrooms.tsx';
import Logs from './pages/Logs.tsx';
import Ops from './pages/Ops.tsx';
import Push from './pages/Push.tsx';
import TeacherProfileModal from './components/TeacherProfileModal.tsx';
import { api, currentUser, trackEvent } from './api.ts';
import type { User } from './types.ts';

const { Sider, Content } = Layout;

type MenuItem = { key: string; icon?: ReactNode; label: ReactNode; adminOnly?: boolean };

function Shell({ user, onLogout, children }: {
  user: User | null; onLogout: () => void; children: ReactNode;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [pending, setPending] = useState(0);
  const [profile, setProfile] = useState<any>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  // 教师资料只在侧边栏需要头像/姓名，管理员不请求教师专属接口
  const loadProfile = () => {
    if (user?.role !== 'teacher') return;
    api.teacherProfile().then(setProfile).catch(() => {});
  };
  useEffect(loadProfile, [user?.role]);
  useEffect(() => {
    // 待审数 = 待审核报名 + 待审核预约；任一接口失败都不让另一半数字消失
    const refresh = async () => {
      const [enroll, booking] = await Promise.all([
        api.enrollmentStats().catch(() => ({ pending: 0 })),
        api.bookingsStats().catch(() => ({ pending: 0 })),
      ]);
      setPending((enroll?.pending || 0) + (booking?.pending || 0));
    };
    refresh();
    // 审核页提交后立即刷新待审数，无需切换页面
    window.addEventListener('gk:enroll-reviewed', refresh);
    return () => window.removeEventListener('gk:enroll-reviewed', refresh);
  }, [location.pathname]);
  // 页面浏览埋点：只记路径，管理员可在「运维监控 → 埋点事件」查看访问分布
  useEffect(() => { trackEvent('page_view', { path: location.pathname }); }, [location.pathname]);
  const items: MenuItem[] = [
    { key: '/dashboard', icon: <DashboardOutlined />, label: '数据概览' },
    { key: '/enrollments', icon: <AuditOutlined />, label: <span>报名 / 预约审核 {pending > 0 && <Badge count={pending} size="small" offset={[4, -2]} />}</span> },
    { key: '/teachers', icon: <IdcardOutlined />, label: '教师管理', adminOnly: true },
    { key: '/semesters', icon: <ScheduleOutlined />, label: '学期管理', adminOnly: true },
    { key: '/classrooms', icon: <HomeOutlined />, label: '教室管理', adminOnly: true },
    { key: '/courses', icon: <BookOutlined />, label: '课程管理' },
    { key: '/students', icon: <TeamOutlined />, label: '学生管理' },
    { key: '/push', icon: <NotificationOutlined />, label: '消息推送' },
    { key: '/schedule', icon: <CalendarOutlined />, label: '排课管理' },
    { key: '/records', icon: <FileTextOutlined />, label: '上课记录' },
    { key: '/checkins', icon: <CheckCircleOutlined />, label: '课程打卡' },
    { key: '/logs', icon: <BugOutlined />, label: '错误日志', adminOnly: true },
    { key: '/ops', icon: <HddOutlined />, label: '运维监控', adminOnly: true },
  ];
  return (
    <>
      <Layout style={{ minHeight: '100vh' }}>
        <Sider width={220} style={{ background: '#1f1b16' }}>
        <div style={{ position: 'relative', padding: '22px 46px 6px 18px', color: '#e9c97a', fontWeight: 700, fontSize: 18 }}>
          金钥匙
          <Typography.Text style={{ display: 'block', fontSize: 11, color: '#8a8276', fontWeight: 400, marginTop: 4 }}>
            钢琴工作室 · 管理后台
          </Typography.Text>
          <Tooltip title={user?.role === 'teacher' ? '个人资料设置' : '管理员'}>
            <Avatar
              src={user?.role === 'teacher' ? profile?.avatar || undefined : undefined}
              size={36}
              onClick={() => { if (user?.role === 'teacher') setProfileOpen(true); }}
              style={{
                position: 'absolute', right: 10, top: 20, cursor: user?.role === 'teacher' ? 'pointer' : 'default',
                background: '#6b5a35', color: '#e9c97a', fontSize: 14, border: '2px solid #a98b4a',
              }}
            >
              {user?.role === 'teacher' ? (profile?.name || '师').slice(0, 1) : '管'}
            </Avatar>
          </Tooltip>
        </div>
        <div style={{ margin: '0 14px 14px', padding: '8px 10px', background: '#2a241d', borderRadius: 8, fontSize: 12, color: '#e9c97a' }}>
          {user?.role === 'admin' ? '管理员' : '教师'} · {user?.username || ''}
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[location.pathname]}
          items={items.filter((it: any) => !it.adminOnly || user?.role === 'admin').map(({ adminOnly, ...it }) => it)}
          onClick={({ key }) => navigate(key)}
          style={{ background: 'transparent', borderRight: 0 }}
        />
        <Button
          type="text"
          icon={<LogoutOutlined />}
          onClick={onLogout}
          style={{ position: 'absolute', bottom: 18, left: 16, right: 16, color: '#b9b0a0', textAlign: 'left' }}
        >
          退出登录
        </Button>
        </Sider>
        <Layout>
          <Content style={{ padding: 26 }}>{children}</Content>
        </Layout>
      </Layout>
      {user?.role === 'teacher' && (
        <TeacherProfileModal
          open={profileOpen}
          profile={profile}
          onClose={() => setProfileOpen(false)}
          onSaved={loadProfile}
        />
      )}
    </>
  );
}

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('gk_token'));
  const [user, setUser] = useState(currentUser());
  const [authReady, setAuthReady] = useState(false);
  const verifiedTokenRef = useRef<any>(null);
  const logout = () => {
    localStorage.removeItem('gk_token');
    localStorage.removeItem('gk_user');
    verifiedTokenRef.current = null;
    window.location.reload();
  };

  // 启动身份校验：localStorage 的角色可篡改，一律以服务端 /me 为准覆盖。
  // 同一个 token 只校验一次、未登录不请求；401/403 清登录态，网络/5xx 安全降级且不重试循环。
  useEffect(() => {
    if (!token) { setAuthReady(true); return undefined; }
    if (verifiedTokenRef.current === token) { setAuthReady(true); return undefined; }
    verifiedTokenRef.current = token;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const verify = async () => {
      try {
        const me = await Promise.race([
          api.me(),
          new Promise((_: any, reject: any) => { timer = setTimeout(() => reject(new Error('身份校验超时')), 8000); }),
        ]);
        if (!alive || !me || !me.role) return;
        const next = { role: me.role, username: me.username, teacherId: me.teacherId ?? undefined };
        localStorage.setItem('gk_user', JSON.stringify(next));
        setUser(next);
      } catch (e: any) {
        if (!alive) return;
        const msg = String(e?.message || '');
        if (e?.status === 401 || e?.status === 403
          || /登录已失效|未登录|账号已被封禁|账号已停用|账号已删除/i.test(msg)) {
          localStorage.removeItem('gk_token');
          localStorage.removeItem('gk_user');
          verifiedTokenRef.current = null;
          setToken(null);
          setUser(null);
        }
        // 网络异常 / 5xx / 超时：保留本地登录态继续渲染，不重试，避免死循环
      } finally {
        if (timer) clearTimeout(timer);
        if (alive) setAuthReady(true);
      }
    };
    verify();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [token]);

  if (!token) {
    return (
      <Login
        onLogin={(data: any) => {
          const next = { role: data.role, username: data.username, teacherId: data.teacherId };
          localStorage.setItem('gk_token', data.token);
          localStorage.setItem('gk_user', JSON.stringify(next));
          verifiedTokenRef.current = data.token; // 登录响应即服务端身份，无需再校验一次
          setUser(next);
          setToken(data.token);
          setAuthReady(true);
        }}
      />
    );
  }
  if (!authReady) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin size="large" tip="正在校验身份…" />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/dashboard" element={<Shell user={user} onLogout={logout}><Dashboard user={user} /></Shell>} />
      <Route path="/enrollments" element={<Shell user={user} onLogout={logout}><Enrollments user={user} /></Shell>} />
      <Route
        path="/teachers"
        element={user?.role === 'admin'
          ? <Shell user={user} onLogout={logout}><Teachers /></Shell>
          : <Navigate to="/dashboard" replace />}
      />
      <Route
        path="/semesters"
        element={user?.role === 'admin'
          ? <Shell user={user} onLogout={logout}><Semesters /></Shell>
          : <Navigate to="/dashboard" replace />}
      />
      <Route
        path="/classrooms"
        element={user?.role === 'admin'
          ? <Shell user={user} onLogout={logout}><Classrooms /></Shell>
          : <Navigate to="/dashboard" replace />}
      />
      <Route path="/courses" element={<Shell user={user} onLogout={logout}><Courses user={user} /></Shell>} />
      <Route path="/students" element={<Shell user={user} onLogout={logout}><Students user={user} /></Shell>} />
      <Route path="/push" element={<Shell user={user} onLogout={logout}><Push /></Shell>} />
      <Route path="/schedule" element={<Shell user={user} onLogout={logout}><Schedule user={user} /></Shell>} />
      <Route path="/records" element={<Shell user={user} onLogout={logout}><Records user={user} /></Shell>} />
      <Route path="/checkins" element={<Shell user={user} onLogout={logout}><Checkins user={user} /></Shell>} />
      <Route
        path="/logs"
        element={user?.role === 'admin'
          ? <Shell user={user} onLogout={logout}><Logs /></Shell>
          : <Navigate to="/dashboard" replace />}
      />
      <Route
        path="/ops"
        element={user?.role === 'admin'
          ? <Shell user={user} onLogout={logout}><Ops /></Shell>
          : <Navigate to="/dashboard" replace />}
      />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
