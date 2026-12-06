import { useState } from 'react';
import { App as AntApp, Avatar, Button, Image as AntImage, Typography, Upload } from 'antd';

/** 图片压缩为 base64 data URL：限制边长与体积，避免照片 base64 过大塞爆数据库/接口 */
export function compressToDataUrl(file: File, maxSide = 1200, quality = 0.82): Promise<string> {
  return new Promise((resolve: any, reject: any) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片解析失败'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        // 画布上下文不可用时直接失败，避免下面 fillRect/drawImage 崩溃
        if (!ctx) { reject(new Error('画布不可用')); return; }
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

// 服务端详情接口返回数组、列表接口与本地表单值仍是 JSON 数组字符串，两种都要读
export function parsePhotos(v: unknown): any[] {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  try {
    const arr = JSON.parse(v as string);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

/** 教师照片选择器：本地压缩后以 base64 data URL 存入表单（值 = JSON 数组字符串） */
export function PhotoPicker({ value, onChange, hint = '最多建议 3 张，会展示在学员端教师介绍页。' }: {
  value?: string; onChange?: (value: string) => void; hint?: string;
}) {
  const { message } = AntApp.useApp();
  const [busy, setBusy] = useState(false);
  const list = parsePhotos(value);

  const beforeUpload = (file: any) => {
    const isImg = file.type && file.type.indexOf('image/') === 0;
    if (!isImg) { message.error('只能上传图片'); return Upload.LIST_IGNORE; }
    if (file.size > 8 * 1024 * 1024) { message.error('单张图片请小于 8MB'); return Upload.LIST_IGNORE; }
    setBusy(true);
    compressToDataUrl(file)
      .then((dataUrl: any) => onChange?.(JSON.stringify(list.concat(dataUrl))))
      .catch((e: any) => message.error(e.message || '处理图片失败'))
      .finally(() => setBusy(false));
    return Upload.LIST_IGNORE;
  };

  const remove = (idx: any) => onChange?.(JSON.stringify(list.filter((_: any, i: any) => i !== idx)));

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {list.map((src: any, i: any) => (
          <div key={i} style={{ position: 'relative', width: 96, height: 96 }}>
            <AntImage src={src} width={96} height={96} style={{ objectFit: 'cover', borderRadius: 8 }} />
            <Button
              size="small" danger type="primary"
              style={{ position: 'absolute', top: 2, right: 2, padding: '0 6px', lineHeight: '18px' }}
              onClick={() => remove(i)}
            >×</Button>
          </div>
        ))}
        <Upload
          accept="image/*" listType="picture-card" showUploadList={false}
          beforeUpload={beforeUpload} disabled={busy}
        >
          <div style={{ fontSize: 12, color: '#888' }}>{busy ? '处理中…' : '+ 添加照片'}</div>
        </Upload>
      </div>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {hint}
      </Typography.Text>
    </div>
  );
}

/** 教师头像选择器：单张图片压缩为 base64 data URL（压缩到小尺寸，避免头像过大） */
export function AvatarPicker({ value, onChange }: {
  value?: string; onChange?: (value: string) => void;
}) {
  const { message } = AntApp.useApp();
  const [busy, setBusy] = useState(false);

  const beforeUpload = (file: any) => {
    const isImg = file.type && file.type.indexOf('image/') === 0;
    if (!isImg) { message.error('只能上传图片'); return Upload.LIST_IGNORE; }
    if (file.size > 8 * 1024 * 1024) { message.error('图片请小于 8MB'); return Upload.LIST_IGNORE; }
    setBusy(true);
    compressToDataUrl(file, 400, 0.82)
      .then((dataUrl: any) => onChange?.(dataUrl))
      .catch((e: any) => message.error(e.message || '处理图片失败'))
      .finally(() => setBusy(false));
    return Upload.LIST_IGNORE;
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <Avatar src={value || undefined} size={72} style={{ background: '#c9a24b', fontSize: 28 }}>
        {String('师').slice(0, 1)}
      </Avatar>
      <Upload accept="image/*" listType="picture-card" showUploadList={false} beforeUpload={beforeUpload} disabled={busy}>
        <div style={{ fontSize: 12, color: '#888' }}>{busy ? '处理中…' : '+ 上传头像'}</div>
      </Upload>
      {value && (
        <Button size="small" danger onClick={() => onChange?.('')}>移除头像</Button>
      )}
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>选填，上传后展示在教师列表与学员端</Typography.Text>
    </div>
  );
}
