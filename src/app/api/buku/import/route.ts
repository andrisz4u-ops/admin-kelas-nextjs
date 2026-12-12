import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import ExcelJS from "exceljs"
import { extractExcelCellText, parseIndonesianNumber, hasActiveSession } from "@/lib/security"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export const dynamic = "force-dynamic"

const MAX_EXCEL_BYTES = 5 * 1024 * 1024 // 5MB
const MAX_IMPORT_ROWS = 2000

function normalizeHeader(text: string): string {
    return text.toLowerCase().replace(/[^a-z0-9]/g, "")
}

function normalizeIsbn(isbn: string | null | undefined): string {
    if (!isbn) return ""
    return isbn.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()
}

function makeTitleAuthorKey(judul: string, penulis: string): string {
    return `${judul.trim().toLowerCase()}|${penulis.trim().toLowerCase()}`
}

// POST - Import buku from Excel
export async function POST(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const formData = await request.formData()
        const file = formData.get("file")

        if (!file || !(file instanceof File)) {
            return NextResponse.json({ error: "No file provided" }, { status: 400 })
        }

        if (file.size === 0 || file.size > MAX_EXCEL_BYTES) {
            return NextResponse.json({ error: "Ukuran file Excel maksimal 5MB." }, { status: 400 })
        }

        if (file.name && !file.name.toLowerCase().endsWith(".xlsx")) {
            return NextResponse.json({ error: "Format file harus .xlsx" }, { status: 400 })
        }

        // Read file buffer
        const arrayBuffer = await file.arrayBuffer()
        const uint8Array = new Uint8Array(arrayBuffer)

        // Parse Excel file
        const workbook = new ExcelJS.Workbook()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await workbook.xlsx.load(uint8Array as any)

        const worksheet = workbook.worksheets[0]
        if (!worksheet) {
            return NextResponse.json({ error: "No worksheet found" }, { status: 400 })
        }

        if (worksheet.rowCount > MAX_IMPORT_ROWS + 25) {
            return NextResponse.json(
                { error: `Maksimal ${MAX_IMPORT_ROWS} baris data per file Excel.` },
                { status: 400 }
            )
        }

        // Dynamically detect header row and build normalized header map (with fallback to positional layout)
        let headerRowNumber = 1
        const colMap: Partial<Record<string, number>> = {}
        const scanLimit = Math.min(20, worksheet.rowCount)

        for (let r = 1; r <= scanLimit; r++) {
            const row = worksheet.getRow(r)
            const candidateMap: Partial<Record<string, number>> = {}
            row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
                const norm = normalizeHeader(extractExcelCellText(cell.value))
                if (!norm) return
                if (norm === "judul" || norm === "judulbuku") candidateMap.judul = colNumber
                else if (norm === "penulis" || norm === "pengarang") candidateMap.penulis = colNumber
                else if (norm === "penerbit") candidateMap.penerbit = colNumber
                else if (norm === "tahun" || norm === "tahunterbit" || norm === "thnterbit") candidateMap.tahunTerbit = colNumber
                else if (norm === "isbn") candidateMap.isbn = colNumber
                else if (norm === "kategori") candidateMap.kategori = colNumber
                else if (norm === "kelas") candidateMap.kelas = colNumber
                else if (norm === "jumlah" || norm === "jumlahcopy" || norm === "eksemplar" || norm === "copy" || norm === "stok") candidateMap.jumlahCopy = colNumber
                else if (norm === "lokasi" || norm === "rak" || norm === "lokasirak") candidateMap.lokasi = colNumber
            })

            if (candidateMap.judul && candidateMap.penulis) {
                headerRowNumber = r
                Object.assign(colMap, candidateMap)
                break
            }
        }

        const hasHeaderMap = Object.keys(colMap).length > 0
        const getCol = (field: string, fallbackCol: number): number | null => {
            if (hasHeaderMap) {
                return colMap[field] ?? null
            }
            return fallbackCol
        }

        const bukuCandidates: {
            judul: string
            penulis: string
            penerbit: string | null
            tahunTerbit: number | null
            isbn: string | null
            kategori: string
            kelas: number | null
            jumlahCopy: number
            lokasi: string | null
        }[] = []

        worksheet.eachRow((row, rowNumber) => {
            if (rowNumber <= headerRowNumber) return

            const judulCol = getCol("judul", 2)
            const penulisCol = getCol("penulis", 3)
            const penerbitCol = getCol("penerbit", 4)
            const tahunCol = getCol("tahunTerbit", 5)
            const isbnCol = getCol("isbn", 6)
            const kategoriCol = getCol("kategori", 7)
            const kelasCol = getCol("kelas", 8)
            const jumlahCol = getCol("jumlahCopy", 9)
            const lokasiCol = getCol("lokasi", 10)

            const judul = judulCol ? extractExcelCellText(row.getCell(judulCol).value) : ""
            const penulis = penulisCol ? extractExcelCellText(row.getCell(penulisCol).value) : ""
            if (!judul || !penulis) return
            if (/^(total|jumlah|kepala sekolah|mengetahui|nip\.?)/i.test(judul.trim())) return

            const rawPenerbit = penerbitCol ? extractExcelCellText(row.getCell(penerbitCol).value) : ""
            const penerbit = rawPenerbit && rawPenerbit !== "-" ? rawPenerbit : null

            const tahunParsed = tahunCol ? parseIndonesianNumber(row.getCell(tahunCol).value) : null
            const tahunTerbit = tahunParsed && tahunParsed >= 1800 && tahunParsed <= 2100 ? Math.round(tahunParsed) : null

            const rawIsbn = isbnCol ? extractExcelCellText(row.getCell(isbnCol).value) : ""
            const isbn = rawIsbn && rawIsbn !== "-" ? rawIsbn : null

            const kategori = (kategoriCol ? extractExcelCellText(row.getCell(kategoriCol).value) : "") || "Pelajaran"

            const kelasVal = kelasCol ? extractExcelCellText(row.getCell(kelasCol).value) : ""
            let kelas: number | null = null
            if (kelasVal) {
                const kelasMatch = kelasVal.match(/\d+/)
                if (kelasMatch) {
                    const parsedK = parseInt(kelasMatch[0], 10)
                    if (parsedK >= 1 && parsedK <= 6) kelas = parsedK
                }
            }

            const jumlahParsed = jumlahCol ? parseIndonesianNumber(row.getCell(jumlahCol).value) : null
            const jumlahCopy = jumlahParsed && jumlahParsed > 0 ? Math.round(jumlahParsed) : 1

            const rawLokasi = lokasiCol ? extractExcelCellText(row.getCell(lokasiCol).value) : ""
            const lokasi = rawLokasi && rawLokasi !== "-" ? rawLokasi : null

            bukuCandidates.push({
                judul,
                penulis,
                penerbit,
                tahunTerbit,
                isbn,
                kategori,
                kelas,
                jumlahCopy,
                lokasi,
            })
        })

        if (bukuCandidates.length === 0) {
            return NextResponse.json({ error: "No valid data found in file" }, { status: 400 })
        }

        // Deduplicate against existing DB records & within batch by ISBN or normalized (judul, penulis)
        const existingBuku = await prisma.buku.findMany({
            select: { isbn: true, judul: true, penulis: true },
        })
        const existingIsbns = new Set<string>()
        const existingTitleAuthors = new Set<string>()
        for (const b of existingBuku) {
            const normIsbn = normalizeIsbn(b.isbn)
            if (normIsbn) existingIsbns.add(normIsbn)
            existingTitleAuthors.add(makeTitleAuthorKey(b.judul, b.penulis))
        }

        const bukuToImport: typeof bukuCandidates = []
        let skippedDuplicates = 0

        for (const item of bukuCandidates) {
            const normIsbn = normalizeIsbn(item.isbn)
            const taKey = makeTitleAuthorKey(item.judul, item.penulis)
            if ((normIsbn && existingIsbns.has(normIsbn)) || existingTitleAuthors.has(taKey)) {
                skippedDuplicates++
                continue
            }
            if (normIsbn) existingIsbns.add(normIsbn)
            existingTitleAuthors.add(taKey)
            bukuToImport.push(item)
        }

        let importedCount = 0
        if (bukuToImport.length > 0) {
            const result = await prisma.buku.createMany({
                data: bukuToImport,
                skipDuplicates: true,
            })
            importedCount = result.count
        }

        await logActivity({
            userId: session.user.id,
            action: "IMPORT",
            details: `Import buku dari Excel: ${importedCount} ditambahkan, ${skippedDuplicates} duplikat dilewati`,
            metadata: { imported: importedCount, skipped: skippedDuplicates, fileName: file.name || null },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({
            success: true,
            imported: importedCount,
            skipped: skippedDuplicates,
            message:
                skippedDuplicates > 0
                    ? `Berhasil import ${importedCount} buku (${skippedDuplicates} duplikat dilewati)`
                    : `Berhasil import ${importedCount} buku`,
        })
    } catch (error) {
        console.error("Error importing buku:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
