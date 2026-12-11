-- Sprint 6: Additive operational upgrades
-- 1. Soft-delete & JWT revocation fields on User (isActive, tokenVersion)
-- 2. Dynamic NPSN & school/pemda logos on SchoolSettings
-- 3. Attendance status (H/S/I/DL/C/A) & keterangan on AbsensiGuru
-- Written idempotently for zero-downtime deployment.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "SchoolSettings" ADD COLUMN IF NOT EXISTS "npsn" TEXT;
ALTER TABLE "SchoolSettings" ADD COLUMN IF NOT EXISTS "logoSekolahUrl" TEXT;
ALTER TABLE "SchoolSettings" ADD COLUMN IF NOT EXISTS "logoPemdaUrl" TEXT;

ALTER TABLE "AbsensiGuru" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'H';
ALTER TABLE "AbsensiGuru" ADD COLUMN IF NOT EXISTS "keterangan" TEXT;
