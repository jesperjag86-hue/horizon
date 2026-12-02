export const AI_APPS = ["HIRO", "HIPPO", "HORSE"] as const;
export type AiAppName = (typeof AI_APPS)[number];

/**
 * Everything that can send tasks to Horizon: the AI apps, plus the mail
 * handler (MAIL), which sends a "Needs routing" task for a mail it cannot route.
 */
export const TASK_APPS = [...AI_APPS, "MAIL"] as const;
export type TaskAppName = (typeof TASK_APPS)[number];

export const TASK_STATUSES = ["RUNNING", "READY", "DONE"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const ROLES = ["ADMIN", "EMPLOYEE"] as const;
export type Role = (typeof ROLES)[number];
