import { useEffect, useState } from 'react';
import { ConfigProvider, DatePicker } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import type { AnyRecord } from '../types.ts';
dayjs.locale('zh-cn');

// 课次分布日历：布局与打卡统计月视图一致（周日起、整宽卡片格、点选日期筛选）
export function CalendarHeat({
  distribution = [], selectedDate = '', onSelectDate, month, onMonthChange,
}: {
  distribution?: AnyRecord[]; selectedDate?: string; onSelectDate?: (date: string) => void;
  month?: string; onMonthChange?: (month: string) => void;
}) {
  const map: Record<string, number> = {};
  const checkedMap: Record<string, number> = {};
  distribution.forEach((d: any) => {
    const c = Number(d.count) || 0;
    map[d.date] = (map[d.date] || 0) + c;
    const checked = Number(d.checked) || 0;
    checkedMap[d.date] = (checkedMap[d.date] || 0) + checked;
  });
  const dates = Object.keys(map).sort();
  const latest = dates.length ? dates[dates.length - 1]!.slice(0, 7) : dayjs().format('YYYY-MM');

  // hooks 必须放在任何早返回之前，避免 distribution 由空变非空时 hook 数量变化
  const [innerYm, setInnerYm] = useState(month || latest);
  useEffect(() => { setInnerYm(month || latest); }, [month, latest]);
  const ym = month || innerYm;

  const [y = 0, m = 1] = ym.split('-').map(Number);
  const lead = new Date(y, m - 1, 1).getDay(); // 0=周日，与打卡统计一致
  const daysInMonth = new Date(y, m, 0).getDate();
  const cells: any[] = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(`${ym}-${String(d).padStart(2, '0')}`);
  const monthTotal = cells.reduce((sum: any, key: any) => sum + (key ? (map[key] || 0) : 0), 0);
  const today = dayjs().format('YYYY-MM-DD');
  const selectable = typeof onSelectDate === 'function';

  return (
    <div>
      <div style={{ marginBottom: 10 }}>
        <ConfigProvider locale={zhCN} theme={{ token: { colorPrimary: '#c9a24b' } }}>
          <DatePicker
            picker="month"
            allowClear={false}
            value={dayjs(`${ym}-01`)}
            format="YYYY年M月"
            onChange={(d: any) => {
              if (!d) return;
              const next = d.format('YYYY-MM');
              setInnerYm(next);
              if (onMonthChange) onMonthChange(next);
              if (selectable) onSelectDate(''); // 切月时清除日期筛选，与打卡统计一致
            }}
          />
        </ConfigProvider>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6 }}>
        {['日', '一', '二', '三', '四', '五', '六'].map((w: any) => (
          <div key={w} style={{ textAlign: 'center', fontSize: 12, color: '#999', padding: '4px 0' }}>{w}</div>
        ))}
        {cells.map((key: any, i: any) => {
          if (!key) return <div key={'e' + i} />;
          const c = map[key] || 0;
          const checked = checkedMap[key] || 0;
          const num = Number(key.slice(-2));
          const isToday = key === today;
          const isSelected = key === selectedDate;
          return (
            <div
              key={key}
              onClick={() => { if (selectable) onSelectDate(isSelected ? '' : key); }}
              style={{
                border: isSelected ? '2px solid #bfd84f' : '1px solid #eee',
                borderRadius: 8,
                padding: 8,
                minHeight: 62,
                cursor: selectable ? 'pointer' : 'default',
                background: isToday ? '#f8fbe9' : '#fff',
              }}
              title={`${key}：${c ? `${c} 课次${checked ? `，已打卡 ${checked}` : ''}` : '无课'}${selectable ? '（点击筛选记录，再次点击取消）' : ''}`}
            >
              <div style={{ fontSize: 13, fontWeight: 600 }}>{num}</div>
              {c ? (
                <div style={{ fontSize: 11, color: '#666', marginTop: 4 }}>
                  课 {c} 次{checked ? ` · 打 ${checked}` : ''}
                  <div style={{ marginTop: 2, color: '#3f8600' }}>
                    {`占本月 ${Math.round(c * 100 / Math.max(1, monthTotal))}%`}
                  </div>
                </div>
              ) : <div style={{ fontSize: 11, color: '#ccc', marginTop: 4 }}>无课</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
