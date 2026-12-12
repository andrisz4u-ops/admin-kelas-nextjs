import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import ExcelJS from "exceljs"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { checkAcademicWriteAccess, extractExcelCellText, hasActiveSession } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export const dynamic = "force-dynamic"

const MAX_EXCEL_BYTES = 5 * 1024 * 1024 // 5 MB
const MAX_IMPORT_ROWS = 500

type CanonicalJenisNilai = "UH1" | "UH2" | "UH3" | "UTS" | "UAS"

function normalizeHeader(text: string): string {
    return text.toLowerCase().replace(/[^a-z0-9]/g, "")
}

function mapScoreHeaderToJenisNilai(rawHeader: string): CanonicalJenisNilai | null {
    const norm = normalizeHeader(rawHeader)
    if (!norm) return null

    if (
        norm === "uh1" ||
        norm === "slm1" ||
        norm === "uh1slm1" ||
        norm === "slm1uh1" ||
        norm === "sumatif1" ||
        norm === "formatif1"
    ) {
        return "UH1"
    }
    if (
        norm === "uh2" ||
        norm === "slm2" ||
        norm === "uh2slm2" ||
        norm === "slm2uh2" ||
        norm === "sumatif2" ||
        norm === "formatif2"
    ) {
        return "UH2"
    }
    if (
        norm === "uh3" ||
        norm === "slm3" ||
        norm === "uh3slm3" ||
        norm === "slm3uh3" ||
        norm === "sumatif3" ||
        norm === "formatif3"
    ) {
        return "UH3"
    }
    if (
        norm === "uts" ||
        norm === "sts" ||
        norm === "pts" ||
        norm === "utssts" ||
        norm === "stsuts" ||
        norm === "sumatiftengahsemester"
    ) {
        return "UTS"
    }
    if (
        norm === "uas" ||
        norm === "sas" ||
        norm === "sat" ||
        norm === "pas" ||
        norm === "uassas" ||
        norm === "sasuas" ||
        norm === "uassat" ||
        norm === "satuas" ||
        norm === "sumatifakhirsemester" ||
        norm === "sumatifakhirtahun"
    ) {
        return "UAS"
    }

    return null
}

function parseScoreCell(val: unknown): number | null {
    if (val === null || val === undefined || val === "") return null
    if (typeof val === "number") {
        return Number.isFinite(val) ? val : NaN
    }
    if (typeof val === "object" && val !== null && "result" in val) {
        return parseScoreCell((val as { result: unknown }).result)
    }
    const text = extractExcelCellText(val).trim()
    if (!text || text === "-" || text === "—") return null
    const normalized = text.replace(/,/g, ".")
    if (!/^-?\d+(\.\d+)?$/.test(normalized)) return NaN
    const parsed = parseFloat(normalized)
    return Number.isFinite(parsed) ? parsed : NaN
}

// POST bulk import nilai from .xlsx FormData (file, kelas, mapel, semester, tahunAjaran)
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const formData = await request.formData()
        const file = formData.get("file")
        const kelasRaw = formData.get("kelas")
        const mapelRaw = formData.get("mapel")
        const semesterRaw = formData.get("semester")
        const tahunAjaranRaw = formData.get("tahunAjaran")

        const kelas = parseInt(String(kelasRaw ?? ""), 10)
        const mapel = typeof mapelRaw === "string" ? mapelRaw.trim() : ""
        const semester =
            semesterRaw !== null && String(semesterRaw).trim() !== ""
                ? parseInt(String(semesterRaw), 10)
                : 1

        if (Number.isNaN(kelas) || kelas < 1 || kelas > 6) {
            return NextResponse.json({ error: "Kelas harus berupa angka 1-6." }, { status: 400 })
        }
        if (!mapel || mapel.length > 100) {
            return NextResponse.json({ error: "Mata pelajaran wajib dipilih." }, { status: 400 })
        }
        if (semester !== 1 && semester !== 2) {
            return NextResponse.json({ error: "Semester harus 1 atau 2." }, { status: 400 })
        }

        const access = checkAcademicWriteAccess(session.user, kelas, mapel)
        if (!access.allowed) {
            return NextResponse.json({ error: access.error }, { status: access.status })
        }

        const settings = await prisma.schoolSettings.findFirst()
        const activeSchoolYear = settings?.tahunAjaran || getDefaultAcademicYear()
        const tahunAjaran =
            typeof tahunAjaranRaw === "string" && tahunAjaranRaw.trim() !== ""
                ? tahunAjaranRaw.trim()
                : activeSchoolYear

        if (!/^\d{4}\/\d{4}$/.test(tahunAjaran)) {
            return NextResponse.json(
                { error: "Format tahun ajaran harus TTTT/TTTT (contoh: 2026/2027)." },
                { status: 400 }
            )
        }

        if (!file || !(file instanceof Blob) || typeof file.arrayBuffer !== "function") {
            return NextResponse.json({ error: "File Excel (.xlsx) wajib diunggah." }, { status: 400 })
        }
        if (file.size === 0 || file.size > MAX_EXCEL_BYTES) {
            return NextResponse.json({ error: "Ukuran file Excel maksimal 5 MB." }, { status: 400 })
        }
        const fileName = "name" in file && typeof file.name === "string" ? file.name : ""
        if (fileName && !fileName.toLowerCase().endsWith(".xlsx")) {
            return NextResponse.json({ error: "Format file harus .xlsx." }, { status: 400 })
        }

        // Parse .xlsx workbook
        const arrayBuffer = await file.arrayBuffer()
        const uint8Array = new Uint8Array(arrayBuffer)
        const workbook = new ExcelJS.Workbook()
        try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await workbook.xlsx.load(uint8Array as any)
        } catch {
            return NextResponse.json({ error: "File Excel tidak dapat dibaca atau rusak." }, { status: 400 })
        }

        const worksheet = workbook.worksheets[0]
        if (!worksheet) {
            return NextResponse.json({ error: "Worksheet tidak ditemukan pada file Excel." }, { status: 400 })
        }
        if (worksheet.rowCount > MAX_IMPORT_ROWS + 30) {
            return NextResponse.json(
                { error: `Maksimal ${MAX_IMPORT_ROWS} baris siswa per file Excel.` },
                { status: 400 }
            )
        }

        // Dynamically detect header row (supports K13 & Kurikulum Merdeka aliases + dual headers)
        let headerRowNumber = -1
        let nisCol = -1
        const scoreColMap: Partial<Record<CanonicalJenisNilai, number>> = {}

        const scanLimit = Math.min(20, worksheet.rowCount)
        for (let r = 1; r <= scanLimit; r++) {
            const row = worksheet.getRow(r)
            let candidateNis = -1
            const candidateScores: Partial<Record<CanonicalJenisNilai, number>> = {}

            row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
                const rawText = extractExcelCellText(cell.value)
                const norm = normalizeHeader(rawText)
                if (!norm) return

                if (norm === "nis" || norm === "nisn" || norm === "noinduk" || norm === "nomorinduk") {
                    if (candidateNis === -1) candidateNis = colNumber
                    return
                }
                const mappedJenis = mapScoreHeaderToJenisNilai(rawText)
                if (mappedJenis && !candidateScores[mappedJenis]) {
                    candidateScores[mappedJenis] = colNumber
                }
            })

            if (candidateNis !== -1 && Object.keys(candidateScores).length > 0) {
                headerRowNumber = r
                nisCol = candidateNis
                Object.assign(scoreColMap, candidateScores)
                break
            }
        }

        if (headerRowNumber === -1 || nisCol === -1) {
            return NextResponse.json(
                {
                    error: "Header kolom tidak ditemukan. Pastikan terdapat kolom NIS dan minimal satu kolom nilai (UH1/SLM1, UH2/SLM2, UH3/SLM3, UTS/STS, UAS/SAS).",
                },
                { status: 400 }
            )
        }

        // Load students belonging to this class for the target academic year (active Siswa + RiwayatKelas)
        const isCurrentActiveYear = tahunAjaran === activeSchoolYear
        const [riwayatRows, activeRows] = await Promise.all([
            prisma.riwayatKelas.findMany({
                where: { kelas, tahunAjaran, status: { not: "nonaktif" } },
                include: {
                    siswa: { select: { id: true, nis: true, nama: true, status: true } },
                },
            }),
            isCurrentActiveYear
                ? prisma.siswa.findMany({
                      where: { kelas, status: "aktif" },
                      select: { id: true, nis: true, nama: true },
                  })
                : Promise.resolve([]),
        ])

        const studentByNis = new Map<string, { id: string; nis: string; nama: string }>()
        for (const r of riwayatRows) {
            if (!isCurrentActiveYear || r.siswa.status !== "nonaktif") {
                studentByNis.set(r.siswa.nis.trim(), {
                    id: r.siswa.id,
                    nis: r.siswa.nis.trim(),
                    nama: r.siswa.nama,
                })
            }
        }
        for (const s of activeRows) {
            const key = s.nis.trim()
            if (!studentByNis.has(key)) {
                studentByNis.set(key, { id: s.id, nis: key, nama: s.nama })
            }
        }
        // Fallback for historical year if RiwayatKelas has not been backfilled yet
        if (studentByNis.size === 0 && !isCurrentActiveYear) {
            const fallbackActive = await prisma.siswa.findMany({
                where: { kelas, status: "aktif" },
                select: { id: true, nis: true, nama: true },
            })
            for (const s of fallbackActive) {
                studentByNis.set(s.nis.trim(), { id: s.id, nis: s.nis.trim(), nama: s.nama })
            }
        }

        const scoreColumns = Object.entries(scoreColMap) as Array<[CanonicalJenisNilai, number]>
        const dedupedEntries = new Map<
            string,
            { siswaId: string; jenisNilai: CanonicalJenisNilai; nilai: number }
        >()
        const errors: string[] = []
        let skipped = 0

        worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
            if (rowNumber <= headerRowNumber) return

            const rawNis = extractExcelCellText(row.getCell(nisCol).value).trim()
            if (/^(total|jumlah|rata-?rata|mengetahui|kepala sekolah|wali kelas|nip\.?)/i.test(rawNis)) {
                return
            }

            // Check if row has any non-empty score cells
            const hasAnyScoreValue = scoreColumns.some(([, colIdx]) => {
                const text = extractExcelCellText(row.getCell(colIdx).value).trim()
                return text !== "" && text !== "-" && text !== "—"
            })

            if (!rawNis) {
                if (hasAnyScoreValue) {
                    skipped++
                    errors.push(`Baris ${rowNumber}: kolom NIS kosong.`)
                }
                return
            }

            const student = studentByNis.get(rawNis)
            if (!student) {
                skipped++
                errors.push(`Baris ${rowNumber}: NIS "${rawNis}" tidak terdaftar di Kelas ${kelas} (${tahunAjaran}).`)
                return
            }

            for (const [jenisNilai, colIdx] of scoreColumns) {
                const rawVal = row.getCell(colIdx).value
                const parsed = parseScoreCell(rawVal)
                if (parsed === null) continue

                if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
                    skipped++
                    errors.push(
                        `Baris ${rowNumber} (${student.nama}, ${jenisNilai}): nilai "${extractExcelCellText(rawVal)}" harus angka 0–100.`
                    )
                    continue
                }

                const rounded = Math.round(parsed * 10) / 10
                dedupedEntries.set(`${student.id}|${jenisNilai}`, {
                    siswaId: student.id,
                    jenisNilai,
                    nilai: rounded,
                })
            }
        })

        const entries = Array.from(dedupedEntries.values())
        if (entries.length === 0) {
            return NextResponse.json(
                {
                    error: errors[0] || "Tidak ada nilai valid yang dapat diimpor dari file Excel.",
                    imported: 0,
                    skipped,
                    errors: errors.slice(0, 50),
                },
                { status: 400 }
            )
        }

        const uniqueSiswaIds = Array.from(new Set(entries.map((e) => e.siswaId)))
        const uniqueJenis = Array.from(new Set(entries.map((e) => e.jenisNilai)))

        const UPSERT_CHUNK_SIZE = 20
        const AUDIT_CHUNK_SIZE = 500

        const importedCount = await prisma.$transaction(
            async (tx) => {
                const existingRows = await tx.nilai.findMany({
                    where: {
                        siswaId: { in: uniqueSiswaIds },
                        kelas,
                        tahunAjaran,
                        semester,
                        mapel,
                        jenisNilai: { in: uniqueJenis },
                    },
                    select: { siswaId: true, jenisNilai: true, nilai: true },
                })

                const existingMap = new Map<string, number>()
                for (const row of existingRows) {
                    existingMap.set(`${row.siswaId}|${row.jenisNilai}`, row.nilai)
                }

                const auditLogs: Array<{
                    userId: string
                    siswaId: string
                    kelas: number
                    tahunAjaran: string
                    semester: number
                    mapel: string
                    jenisNilai: string
                    nilaiLama: number | null
                    nilaiBaru: number
                    action: string
                }> = []

                for (let i = 0; i < entries.length; i += UPSERT_CHUNK_SIZE) {
                    const chunk = entries.slice(i, i + UPSERT_CHUNK_SIZE)
                    await Promise.all(
                        chunk.map((entry) =>
                            tx.nilai.upsert({
                                where: {
                                    siswaId_kelas_tahunAjaran_mapel_jenisNilai_semester: {
                                        siswaId: entry.siswaId,
                                        kelas,
                                        tahunAjaran,
                                        mapel,
                                        jenisNilai: entry.jenisNilai,
                                        semester,
                                    },
                                },
                                update: { nilai: entry.nilai },
                                create: {
                                    siswaId: entry.siswaId,
                                    kelas,
                                    tahunAjaran,
                                    mapel,
                                    jenisNilai: entry.jenisNilai,
                                    nilai: entry.nilai,
                                    semester,
                                },
                            })
                        )
                    )

                    for (const entry of chunk) {
                        const key = `${entry.siswaId}|${entry.jenisNilai}`
                        const prev = existingMap.get(key)
                        auditLogs.push({
                            userId: session.user.id,
                            siswaId: entry.siswaId,
                            kelas,
                            tahunAjaran,
                            semester,
                            mapel,
                            jenisNilai: entry.jenisNilai,
                            nilaiLama: prev ?? null,
                            nilaiBaru: entry.nilai,
                            action: prev === undefined ? "CREATE" : "UPDATE",
                        })
                    }
                }

                if (auditLogs.length > 0 && tx.nilaiAuditLog) {
                    for (let i = 0; i < auditLogs.length; i += AUDIT_CHUNK_SIZE) {
                        await tx.nilaiAuditLog.createMany({
                            data: auditLogs.slice(i, i + AUDIT_CHUNK_SIZE),
                        })
                    }
                }

                return entries.length
            },
            { timeout: 30000, maxWait: 10000 }
        )

        await logActivity({
            userId: session.user.id,
            action: "IMPORT",
            details: `Import nilai Excel ${mapel} Kelas ${kelas} (Sem ${semester}, TA ${tahunAjaran}): ${importedCount} nilai disimpan, ${skipped} dilewati`,
            metadata: {
                kelas,
                mapel,
                semester,
                tahunAjaran,
                imported: importedCount,
                skipped,
                errorCount: errors.length,
                fileName: fileName || null,
            },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({
            success: true,
            imported: importedCount,
            skipped,
            errors: errors.slice(0, 50),
            message:
                skipped > 0
                    ? `${importedCount} nilai berhasil diimpor (${skipped} dilewati).`
                    : `${importedCount} nilai berhasil diimpor!`,
        })
    } catch (error) {
        console.error("Error importing nilai:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
