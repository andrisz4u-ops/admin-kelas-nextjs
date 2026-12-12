-- Sprint 9: Perpustakaan Sirkulasi, Aset KIB Lifecycle & Distributed Rate Limit Bucket
CREATE TABLE IF NOT EXISTS "PeminjamanBuku" (
  "id" TEXT NOT NULL,
  "bukuId" TEXT NOT NULL,
  "siswaId" TEXT,
  "namaPeminjam" TEXT NOT NULL,
  "kelas" INTEGER,
  "tanggalPinjam" DATE NOT NULL,
  "jatuhTempo" DATE NOT NULL,
  "tanggalKembali" DATE,
  "jumlah" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'dipinjam',
  "denda" INTEGER NOT NULL DEFAULT 0,
  "catatan" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PeminjamanBuku_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PeminjamanBuku_bukuId_fkey" FOREIGN KEY ("bukuId") REFERENCES "Buku"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PeminjamanBuku_siswaId_fkey" FOREIGN KEY ("siswaId") REFERENCES "Siswa"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PeminjamanBuku_bukuId_status_idx" ON "PeminjamanBuku"("bukuId", "status");
CREATE INDEX IF NOT EXISTS "PeminjamanBuku_siswaId_idx" ON "PeminjamanBuku"("siswaId");
CREATE INDEX IF NOT EXISTS "PeminjamanBuku_status_jatuhTempo_idx" ON "PeminjamanBuku"("status", "jatuhTempo");

ALTER TABLE "Aset"
  ADD COLUMN IF NOT EXISTS "kodeBarang" TEXT,
  ADD COLUMN IF NOT EXISTS "nomorRegister" TEXT,
  ADD COLUMN IF NOT EXISTS "umurEkonomis" INTEGER,
  ADD COLUMN IF NOT EXISTS "statusAset" TEXT NOT NULL DEFAULT 'aktif';

CREATE INDEX IF NOT EXISTS "Aset_kodeBarang_idx" ON "Aset"("kodeBarang");
CREATE INDEX IF NOT EXISTS "Aset_statusAset_idx" ON "Aset"("statusAset");

CREATE TABLE IF NOT EXISTS "MutasiAset" (
  "id" TEXT NOT NULL,
  "asetId" TEXT NOT NULL,
  "jenis" TEXT NOT NULL,
  "tanggal" DATE NOT NULL,
  "lokasiLama" TEXT,
  "lokasiBaru" TEXT,
  "kondisiLama" TEXT,
  "kondisiBaru" TEXT,
  "nomorBeritaAcara" TEXT,
  "keterangan" TEXT,
  "userId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MutasiAset_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MutasiAset_asetId_fkey" FOREIGN KEY ("asetId") REFERENCES "Aset"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "MutasiAset_asetId_tanggal_idx" ON "MutasiAset"("asetId", "tanggal");
CREATE INDEX IF NOT EXISTS "MutasiAset_jenis_idx" ON "MutasiAset"("jenis");

CREATE TABLE IF NOT EXISTS "RateLimitBucket" (
  "key" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 1,
  "resetAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

CREATE INDEX IF NOT EXISTS "RateLimitBucket_resetAt_idx" ON "RateLimitBucket"("resetAt");
