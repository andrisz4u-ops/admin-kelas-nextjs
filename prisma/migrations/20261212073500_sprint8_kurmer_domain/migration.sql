-- Sprint 8: Kurikulum Merdeka Domain Upgrades (Bobot Penilaian, KKTP per Mapel, TujuanPembelajaran, JadwalPelajaran.tahunAjaran)
ALTER TABLE "SchoolSettings"
  ADD COLUMN IF NOT EXISTS "bobotFormatif" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS "bobotSts" INTEGER NOT NULL DEFAULT 20,
  ADD COLUMN IF NOT EXISTS "bobotSas" INTEGER NOT NULL DEFAULT 20;

ALTER TABLE "MapelKelas"
  ADD COLUMN IF NOT EXISTS "kkm" INTEGER;

CREATE TABLE IF NOT EXISTS "TujuanPembelajaran" (
  "id" TEXT NOT NULL,
  "kelas" INTEGER NOT NULL,
  "mapel" TEXT NOT NULL,
  "semester" INTEGER NOT NULL DEFAULT 1,
  "kode" TEXT NOT NULL,
  "deskripsi" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TujuanPembelajaran_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TujuanPembelajaran_kelas_mapel_semester_kode_key"
  ON "TujuanPembelajaran"("kelas", "mapel", "semester", "kode");
CREATE INDEX IF NOT EXISTS "TujuanPembelajaran_kelas_mapel_semester_idx"
  ON "TujuanPembelajaran"("kelas", "mapel", "semester");

ALTER TABLE "JadwalPelajaran"
  ADD COLUMN IF NOT EXISTS "tahunAjaran" TEXT NOT NULL DEFAULT '2026/2027';

DROP INDEX IF EXISTS "JadwalPelajaran_kelas_hari_jamKe_semester_key";
DROP INDEX IF EXISTS "JadwalPelajaran_kelas_semester_idx";

CREATE UNIQUE INDEX IF NOT EXISTS "JadwalPelajaran_kelas_hari_jamKe_tahunAjaran_semester_key"
  ON "JadwalPelajaran"("kelas", "hari", "jamKe", "tahunAjaran", "semester");
CREATE INDEX IF NOT EXISTS "JadwalPelajaran_kelas_tahunAjaran_semester_idx"
  ON "JadwalPelajaran"("kelas", "tahunAjaran", "semester");
CREATE INDEX IF NOT EXISTS "JadwalPelajaran_tahunAjaran_semester_hari_jamKe_idx"
  ON "JadwalPelajaran"("tahunAjaran", "semester", "hari", "jamKe");
