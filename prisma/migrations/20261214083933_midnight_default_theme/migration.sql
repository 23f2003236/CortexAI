-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "customInstructions" TEXT,
    "memoryEnabled" BOOLEAN NOT NULL DEFAULT true,
    "appearance" TEXT NOT NULL DEFAULT 'midnight',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_User" ("appearance", "createdAt", "customInstructions", "email", "id", "memoryEnabled", "name", "passwordHash", "updatedAt") SELECT "appearance", "createdAt", "customInstructions", "email", "id", "memoryEnabled", "name", "passwordHash", "updatedAt" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

UPDATE "User" SET "appearance" = 'midnight' WHERE "appearance" = 'system';
