-- Sprint 4: Sync all models/columns added since initial 2026-01-22 migration,
-- add configurable SchoolSettings fields (alamatSekolah, kabupaten, kecamatan, kkm),
-- and enforce FK AbsensiGuru.userId -> User.id.
-- Written idempotently so it succeeds on both existing databases and fresh installs.

-- AlterTable User
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "nip" TEXT;

-- AlterTable SchoolSettings
ALTER TABLE "SchoolSettings" ADD COLUMN IF NOT EXISTS "semesterAktif" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "SchoolSettings" ADD COLUMN IF NOT EXISTS "alamatSekolah" TEXT DEFAULT 'Kp. Peuntas Rt 08/03 Desa Nangerang Kec. Wanayasa Kab. Purwakarta 41174';
ALTER TABLE "SchoolSettings" ADD COLUMN IF NOT EXISTS "kabupaten" TEXT DEFAULT 'Purwakarta';
ALTER TABLE "SchoolSettings" ADD COLUMN IF NOT EXISTS "kecamatan" TEXT DEFAULT 'Wanayasa';
ALTER TABLE "SchoolSettings" ADD COLUMN IF NOT EXISTS "kkm" INTEGER NOT NULL DEFAULT 70;

-- AlterTable Siswa
ALTER TABLE "Siswa" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'aktif';
ALTER TABLE "Siswa" ADD COLUMN IF NOT EXISTS "tahunLulus" TEXT;

-- AlterTable Absensi
ALTER TABLE "Absensi" ADD COLUMN IF NOT EXISTS "kelas" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Absensi" ADD COLUMN IF NOT EXISTS "tahunAjaran" TEXT NOT NULL DEFAULT '2026/2027';
ALTER TABLE "Absensi" ADD COLUMN IF NOT EXISTS "semester" INTEGER NOT NULL DEFAULT 1;

-- AlterTable Nilai
ALTER TABLE "Nilai" ADD COLUMN IF NOT EXISTS "kelas" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Nilai" ADD COLUMN IF NOT EXISTS "tahunAjaran" TEXT NOT NULL DEFAULT '2026/2027';
ALTER TABLE "Nilai" ADD COLUMN IF NOT EXISTS "semester" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Nilai" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Nilai" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable Jurnal
ALTER TABLE "Jurnal" ADD COLUMN IF NOT EXISTS "kategori" TEXT DEFAULT 'KBM';
ALTER TABLE "Jurnal" ADD COLUMN IF NOT EXISTS "jmlSakit" INTEGER DEFAULT 0;
ALTER TABLE "Jurnal" ADD COLUMN IF NOT EXISTS "jmlIzin" INTEGER DEFAULT 0;
ALTER TABLE "Jurnal" ADD COLUMN IF NOT EXISTS "jmlAlpha" INTEGER DEFAULT 0;
ALTER TABLE "Jurnal" ADD COLUMN IF NOT EXISTS "jmlHadir" INTEGER;
ALTER TABLE "Jurnal" ADD COLUMN IF NOT EXISTS "jmlTdkHadir" INTEGER DEFAULT 0;
ALTER TABLE "Jurnal" ADD COLUMN IF NOT EXISTS "paraf" TEXT;
ALTER TABLE "Jurnal" ADD COLUMN IF NOT EXISTS "tahunAjaran" TEXT NOT NULL DEFAULT '2026/2027';
ALTER TABLE "Jurnal" ADD COLUMN IF NOT EXISTS "semester" INTEGER NOT NULL DEFAULT 1;

-- CreateTable RiwayatKelas
CREATE TABLE IF NOT EXISTS "RiwayatKelas" (
    "id" TEXT NOT NULL,
    "siswaId" TEXT NOT NULL,
    "kelas" INTEGER NOT NULL,
    "tahunAjaran" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'aktif',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiwayatKelas_pkey" PRIMARY KEY ("id")
);

-- CreateTable Buku
CREATE TABLE IF NOT EXISTS "Buku" (
    "id" TEXT NOT NULL,
    "judul" TEXT NOT NULL,
    "penulis" TEXT NOT NULL,
    "penerbit" TEXT,
    "tahunTerbit" INTEGER,
    "isbn" TEXT,
    "kategori" TEXT NOT NULL,
    "kelas" INTEGER,
    "jumlahCopy" INTEGER NOT NULL DEFAULT 1,
    "lokasi" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Buku_pkey" PRIMARY KEY ("id")
);

-- CreateTable Aset
CREATE TABLE IF NOT EXISTS "Aset" (
    "id" TEXT NOT NULL,
    "namaAset" TEXT NOT NULL,
    "kib" TEXT NOT NULL,
    "kategori" TEXT NOT NULL,
    "jumlah" INTEGER NOT NULL DEFAULT 1,
    "kondisi" TEXT NOT NULL,
    "lokasi" TEXT,
    "tahunPerolehan" INTEGER NOT NULL,
    "sumberDana" TEXT NOT NULL,
    "hargaPerolehan" DOUBLE PRECISION NOT NULL,
    "nilaiPerUnit" DOUBLE PRECISION,
    "buktiKepemilikan" TEXT,
    "tanggalBeli" DATE,
    "keterangan" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Aset_pkey" PRIMARY KEY ("id")
);

-- CreateTable JadwalPelajaran
CREATE TABLE IF NOT EXISTS "JadwalPelajaran" (
    "id" TEXT NOT NULL,
    "kelas" INTEGER NOT NULL,
    "hari" TEXT NOT NULL,
    "jamKe" INTEGER NOT NULL,
    "waktu" TEXT NOT NULL,
    "mapel" TEXT NOT NULL,
    "guru" TEXT,
    "semester" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JadwalPelajaran_pkey" PRIMARY KEY ("id")
);

-- CreateTable ActivityLog
CREATE TABLE IF NOT EXISTS "ActivityLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "details" TEXT,
    "metadata" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable KalenderConfig
CREATE TABLE IF NOT EXISTS "KalenderConfig" (
    "id" TEXT NOT NULL,
    "tahunAjaran" TEXT NOT NULL,
    "semester1Mulai" DATE NOT NULL,
    "semester1Selesai" DATE NOT NULL,
    "semester2Mulai" DATE NOT NULL,
    "semester2Selesai" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KalenderConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable KalenderEvent
CREATE TABLE IF NOT EXISTS "KalenderEvent" (
    "id" TEXT NOT NULL,
    "tahunAjaran" TEXT NOT NULL,
    "semester" INTEGER,
    "tanggalMulai" DATE NOT NULL,
    "tanggalSelesai" DATE,
    "judul" TEXT NOT NULL,
    "deskripsi" TEXT,
    "tipe" TEXT NOT NULL DEFAULT 'event',
    "isLibur" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KalenderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable NilaiAuditLog
CREATE TABLE IF NOT EXISTS "NilaiAuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "siswaId" TEXT NOT NULL,
    "kelas" INTEGER NOT NULL,
    "tahunAjaran" TEXT NOT NULL,
    "semester" INTEGER NOT NULL,
    "mapel" TEXT NOT NULL,
    "jenisNilai" TEXT NOT NULL,
    "nilaiLama" DOUBLE PRECISION,
    "nilaiBaru" DOUBLE PRECISION NOT NULL,
    "action" TEXT NOT NULL DEFAULT 'UPDATE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NilaiAuditLog_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE INDEX IF NOT EXISTS "Absensi_tahunAjaran_semester_idx" ON "Absensi"("tahunAjaran", "semester");
CREATE INDEX IF NOT EXISTS "Absensi_kelas_tahunAjaran_semester_idx" ON "Absensi"("kelas", "tahunAjaran", "semester");

DROP INDEX IF EXISTS "Nilai_siswaId_mapel_jenisNilai_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Nilai_siswaId_kelas_tahunAjaran_mapel_jenisNilai_semester_key" ON "Nilai"("siswaId", "kelas", "tahunAjaran", "mapel", "jenisNilai", "semester");
CREATE INDEX IF NOT EXISTS "Nilai_siswaId_kelas_tahunAjaran_idx" ON "Nilai"("siswaId", "kelas", "tahunAjaran");

CREATE INDEX IF NOT EXISTS "Jurnal_tahunAjaran_semester_idx" ON "Jurnal"("tahunAjaran", "semester");

CREATE INDEX IF NOT EXISTS "AbsensiGuru_userId_idx" ON "AbsensiGuru"("userId");

CREATE UNIQUE INDEX IF NOT EXISTS "RiwayatKelas_siswaId_tahunAjaran_key" ON "RiwayatKelas"("siswaId", "tahunAjaran");
CREATE INDEX IF NOT EXISTS "RiwayatKelas_kelas_tahunAjaran_idx" ON "RiwayatKelas"("kelas", "tahunAjaran");
CREATE INDEX IF NOT EXISTS "RiwayatKelas_siswaId_idx" ON "RiwayatKelas"("siswaId");

CREATE UNIQUE INDEX IF NOT EXISTS "JadwalPelajaran_kelas_hari_jamKe_semester_key" ON "JadwalPelajaran"("kelas", "hari", "jamKe", "semester");
CREATE INDEX IF NOT EXISTS "JadwalPelajaran_kelas_semester_idx" ON "JadwalPelajaran"("kelas", "semester");

CREATE INDEX IF NOT EXISTS "ActivityLog_userId_idx" ON "ActivityLog"("userId");
CREATE INDEX IF NOT EXISTS "ActivityLog_action_idx" ON "ActivityLog"("action");
CREATE INDEX IF NOT EXISTS "ActivityLog_createdAt_idx" ON "ActivityLog"("createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "KalenderConfig_tahunAjaran_key" ON "KalenderConfig"("tahunAjaran");
CREATE INDEX IF NOT EXISTS "KalenderConfig_tahunAjaran_idx" ON "KalenderConfig"("tahunAjaran");

CREATE INDEX IF NOT EXISTS "KalenderEvent_tahunAjaran_idx" ON "KalenderEvent"("tahunAjaran");
CREATE INDEX IF NOT EXISTS "KalenderEvent_tanggalMulai_idx" ON "KalenderEvent"("tanggalMulai");
CREATE INDEX IF NOT EXISTS "KalenderEvent_tipe_idx" ON "KalenderEvent"("tipe");

CREATE INDEX IF NOT EXISTS "NilaiAuditLog_siswaId_tahunAjaran_idx" ON "NilaiAuditLog"("siswaId", "tahunAjaran");
CREATE INDEX IF NOT EXISTS "NilaiAuditLog_userId_idx" ON "NilaiAuditLog"("userId");
CREATE INDEX IF NOT EXISTS "NilaiAuditLog_kelas_tahunAjaran_mapel_idx" ON "NilaiAuditLog"("kelas", "tahunAjaran", "mapel");
CREATE INDEX IF NOT EXISTS "NilaiAuditLog_createdAt_idx" ON "NilaiAuditLog"("createdAt");

-- Foreign Keys (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AbsensiGuru_userId_fkey') THEN
        ALTER TABLE "AbsensiGuru" ADD CONSTRAINT "AbsensiGuru_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RiwayatKelas_siswaId_fkey') THEN
        ALTER TABLE "RiwayatKelas" ADD CONSTRAINT "RiwayatKelas_siswaId_fkey" FOREIGN KEY ("siswaId") REFERENCES "Siswa"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityLog_userId_fkey') THEN
        ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NilaiAuditLog_userId_fkey') THEN
        ALTER TABLE "NilaiAuditLog" ADD CONSTRAINT "NilaiAuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NilaiAuditLog_siswaId_fkey') THEN
        ALTER TABLE "NilaiAuditLog" ADD CONSTRAINT "NilaiAuditLog_siswaId_fkey" FOREIGN KEY ("siswaId") REFERENCES "Siswa"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
