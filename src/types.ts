// 跨模块共享的轻量类型：接口返回结构由后端动态决定，统一用 AnyRecord 承载
export type AnyRecord = Record<string, any>;

export interface User {
  role?: string;
  username?: string;
  teacherId?: number | string;
  [key: string]: any;
}

export interface ApiError extends Error {
  status?: number;
  detail?: string;
  output?: string;
}

export interface ScheduleSettings {
  startHour: number;
  endHour: number;
  snap: boolean;
  showStudents: boolean;
  splitByTeacher: boolean;
  showRuler: boolean;
  dense: boolean;
  showBadges: boolean;
}

export interface Lesson {
  id: number;
  slot_date: string;
  start_time: string | number;
  end_time: string | number;
  teacher_id?: number | string | null;
  classroom_id?: number | string | null;
  teacher_name?: string;
  classroom_name?: string;
  course_id?: number | string | null;
  title?: string;
  remark?: string;
  lesson_status?: string;
  series_id?: number | string | null;
  student_ids?: Array<number | string>;
  students?: AnyRecord[];
  [key: string]: any;
}
