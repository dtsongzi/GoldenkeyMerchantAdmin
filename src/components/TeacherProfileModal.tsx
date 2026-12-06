import { useEffect, useState } from 'react';
import { App as AntApp, Form, Input, Modal, Select, Typography } from 'antd';
import { api } from '../api.ts';
import { AvatarPicker, PhotoPicker, parsePhotos } from './teacherImages.tsx';
import type { AnyRecord } from '../types.ts';

/** 教师本人资料设置：侧边栏「金钥匙」右侧头像点击后弹出，与小程序共用 /teacher/profile */
export default function TeacherProfileModal({ open, profile, onClose, onSaved }: {
  open: boolean; profile?: AnyRecord | null; onClose?: () => void; onSaved?: () => void;
}) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !profile) return;
    form.setFieldsValue({
      name: profile.name || '',
      gender: profile.gender || '保密',
      title: profile.title || '钢琴教师',
      phone: profile.phone || '',
      email: profile.email || '',
      bio: profile.bio || '',
      resume: profile.resume || '',
      avatar: profile.avatar || '',
      photos: JSON.stringify(profile.photos || []),
    });
  }, [open, profile, form]);

  const save = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      await api.updateTeacherProfile({
        name: v.name,
        gender: v.gender,
        title: v.title,
        phone: v.phone || '',
        email: v.email || '',
        bio: v.bio || '',
        resume: v.resume || '',
        avatar: v.avatar || '',
        photos: JSON.stringify(parsePhotos(v.photos)),
      });
      message.success('个人资料已保存');
      onSaved?.();
      onClose?.();
    } catch (e: any) {
      message.error(e.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="个人资料设置"
      okText="保存" cancelText="取消" confirmLoading={saving}
      onOk={save} onCancel={onClose} forceRender width={620}
      destroyOnClose={false}
    >
      <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
        这里修改的信息会同步展示在学员端教师介绍页；登录账号与密码请联系管理员。
      </Typography.Paragraph>
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item label="头像" name="avatar">
          <AvatarPicker />
        </Form.Item>
        <Form.Item label="姓名" name="name" rules={[{ required: true, message: '请输入姓名' }]}>
          <Input maxLength={50} />
        </Form.Item>
        <Form.Item label="性别" name="gender">
          <Select options={['女', '男', '保密'].map((x: any) => ({ value: x, label: x }))} />
        </Form.Item>
        <Form.Item label="职称" name="title">
          <Input maxLength={50} placeholder="钢琴教师" />
        </Form.Item>
        <Form.Item label="手机" name="phone">
          <Input maxLength={32} />
        </Form.Item>
        <Form.Item label="邮箱" name="email">
          <Input maxLength={128} />
        </Form.Item>
        <Form.Item label="个人简介" name="bio">
          <Input.TextArea rows={3} maxLength={2000} />
        </Form.Item>
        <Form.Item label="个人履历" name="resume">
          <Input.TextArea rows={4} maxLength={20000} />
        </Form.Item>
        <Form.Item label="教师照片" name="photos">
          <PhotoPicker />
        </Form.Item>
      </Form>
    </Modal>
  );
}
