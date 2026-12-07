-- AlterTable
ALTER TABLE "Task" ADD COLUMN "shortId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Task_shortId_key" ON "Task"("shortId");

