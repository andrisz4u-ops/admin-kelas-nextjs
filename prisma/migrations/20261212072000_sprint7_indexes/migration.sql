-- Sprint 7: Add composite and filter indexes for frequent queries (idempotent)
CREATE INDEX IF NOT EXISTS "User_role_isActive_idx" ON "User"("role", "isActive");
CREATE INDEX IF NOT EXISTS "User_kelas_role_idx" ON "User"("kelas", "role");

CREATE INDEX IF NOT EXISTS "Siswa_kelas_status_idx" ON "Siswa"("kelas", "status");
CREATE INDEX IF NOT EXISTS "Siswa_status_tahunLulus_idx" ON "Siswa"("status", "tahunLulus");
CREATE INDEX IF NOT EXISTS "Siswa_nama_idx" ON "Siswa"("nama");

CREATE INDEX IF NOT EXISTS "Buku_kategori_idx" ON "Buku"("kategori");
CREATE INDEX IF NOT EXISTS "Buku_kelas_idx" ON "Buku"("kelas");
CREATE INDEX IF NOT EXISTS "Buku_isbn_idx" ON "Buku"("isbn");
CREATE INDEX IF NOT EXISTS "Buku_judul_idx" ON "Buku"("judul");

CREATE INDEX IF NOT EXISTS "Aset_kib_kondisi_idx" ON "Aset"("kib", "kondisi");
CREATE INDEX IF NOT EXISTS "Aset_sumberDana_idx" ON "Aset"("sumberDana");
CREATE INDEX IF NOT EXISTS "Aset_tahunPerolehan_idx" ON "Aset"("tahunPerolehan");

CREATE INDEX IF NOT EXISTS "ActivityLog_action_createdAt_idx" ON "ActivityLog"("action", "createdAt");
CREATE INDEX IF NOT EXISTS "ActivityLog_userId_createdAt_idx" ON "ActivityLog"("userId", "createdAt");
