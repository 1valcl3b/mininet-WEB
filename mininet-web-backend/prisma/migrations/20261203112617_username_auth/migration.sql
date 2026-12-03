/*
  Warnings:

  - You are about to drop the column `email` on the `User` table. All the data in the column will be lost.
  - Added the required column `username` to the `User` table.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_User" ("createdAt", "id", "name", "username", "passwordHash")
SELECT
  "createdAt",
  "id",
  "name",
  CASE
    WHEN (
      SELECT COUNT(*)
      FROM "User" AS duplicate
      WHERE lower(replace(substr(duplicate."email", 1, instr(duplicate."email", '@') - 1), '+', '_')) =
        lower(replace(substr("User"."email", 1, instr("User"."email", '@') - 1), '+', '_'))
    ) > 1
    THEN lower(replace(substr("email", 1, instr("email", '@') - 1), '+', '_')) || '-' || replace("id", '-', '')
    ELSE lower(replace(substr("email", 1, instr("email", '@') - 1), '+', '_'))
  END,
  "passwordHash"
FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
