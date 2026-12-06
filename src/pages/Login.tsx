import { useState } from 'react';
import { Form, Input, Button, Card, Typography, App as AntApp } from 'antd';
import { UserOutlined, LockOutlined } from '@ant-design/icons';
import { api } from '../api.ts';

export default function Login({ onLogin }: { onLogin: (data: any) => void }) {
  const { message } = AntApp.useApp();
  const [loading, setLoading] = useState(false);

  const submit = async (values: any) => {
    setLoading(true);
    try {
      const data = await api.login(values.username, values.password);
      onLogin(data);
    } catch (e: any) {
      message.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-wrap">
      <Card className="login-card" styles={{ body: { padding: 34 } }}>
        <Typography.Title level={3} style={{ margin: 0 }}>后台登录</Typography.Title>
        <Typography.Paragraph type="secondary">GoldenKey 钢琴工作室管理后台 · 管理员与教师账号均可登录</Typography.Paragraph>
        <Form layout="vertical" onFinish={submit} style={{ marginTop: 20 }}>
          <Form.Item label="用户名" name="username" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input prefix={<UserOutlined />} autoComplete="username" />
          </Form.Item>
          <Form.Item label="密码" name="password" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password prefix={<LockOutlined />} autoComplete="current-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={loading}>登录</Button>
        </Form>
        {/* 演示账号只在本地开发时提示，线上不暴露 */}
        {/(^localhost$|^127\.0\.0\.1$)/.test(window.location.hostname) && (
          <Typography.Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0, fontSize: 12 }}>
            本地演示账号：admin / admin123 ｜ lin / teacher123 ｜ chen / teacher123
          </Typography.Paragraph>
        )}
      </Card>
    </div>
  );
}
