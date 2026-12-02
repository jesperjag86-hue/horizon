-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Task" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "appId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "result" TEXT,
    "resultUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "statusAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "readyAt" DATETIME,
    "completedAt" DATETIME,
    "completedById" TEXT,
    "completedByName" TEXT,
    CONSTRAINT "Task_appId_fkey" FOREIGN KEY ("appId") REFERENCES "AiApp" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Task_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Task" ("appId", "completedAt", "completedById", "completedByName", "createdAt", "description", "externalId", "id", "readyAt", "result", "resultUrl", "status", "title", "updatedAt") SELECT "appId", "completedAt", "completedById", "completedByName", "createdAt", "description", "externalId", "id", "readyAt", "result", "resultUrl", "status", "title", "updatedAt" FROM "Task";
DROP TABLE "Task";
ALTER TABLE "new_Task" RENAME TO "Task";
CREATE INDEX "Task_status_idx" ON "Task"("status");
CREATE UNIQUE INDEX "Task_appId_externalId_key" ON "Task"("appId", "externalId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
