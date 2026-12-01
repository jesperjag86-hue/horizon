export const AI_APPS = ["HIRO", "HIPPO", "HORSE"] as const;
export type AiAppName = (typeof AI_APPS)[number];

export const TASK_STATUSES = ["RUNNING", "READY", "DONE"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const ROLES = ["ADMIN", "EMPLOYEE"] as const;
export type Role = (typeof ROLES)[number];
