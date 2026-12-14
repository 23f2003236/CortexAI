-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN "summary" TEXT;
ALTER TABLE "Conversation" ADD COLUMN "summaryMessageId" TEXT;
ALTER TABLE "Conversation" ADD COLUMN "summaryUpdatedAt" DATETIME;
