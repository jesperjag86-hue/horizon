export const AI_APPS = ["HIRO", "HIPPO", "HORSE", "HARE"] as const;
export type AiAppName = (typeof AI_APPS)[number];

/**
 * Everything that can send tasks to Horizon: the AI apps, plus the mail
 * handler (MAIL), which reports every mail from the moment it arrives.
 */
export const TASK_APPS = [...AI_APPS, "MAIL"] as const;
export type TaskAppName = (typeof TASK_APPS)[number];

/**
 * The pipeline, in order:
 *   RECEIVED    mail handler: the mail is in the mailbox
 *   PROCESSING  mail handler: reading the mail and choosing the AI app
 *   STAGED      AI app: the PDF has arrived, waiting to be read
 *   RUNNING     AI app: reading
 *   READY       AI app: the result is ready for an employee
 *   FAILED      mail handler: needs routing, or rejected; a person must look at it
 *   DONE        stored by an employee (or, for a mail, routed to the AI apps)
 */
export const TASK_STATUSES = ["RECEIVED", "PROCESSING", "STAGED", "RUNNING", "READY", "FAILED", "DONE"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Statuses in which the work is still under way: nothing for a person to do yet. */
export const IN_FLIGHT: readonly TaskStatus[] = ["RECEIVED", "PROCESSING", "STAGED", "RUNNING"];

export const ROLES = ["ADMIN", "EMPLOYEE"] as const;
export type Role = (typeof ROLES)[number];
