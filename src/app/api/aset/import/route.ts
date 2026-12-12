import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import ExcelJS from "exceljs"
import { extractExcelCellText, parseIndonesianNumber, hasActiveSession } from "@/lib/security"
import { getWIBDateParts, parseToUTCMidnight } from "@/lib/dateUtils"
import { logActivity, extractRequestIp } from "@/lib/activityLog"

export const dynamic = "force-dynamic"

const VALID_KIB = ["A", "B", "C", "D", "E"]
const VALID_KONDISI = ["Baik", "Rusak Ringan", "Rusak Berat"]
const VALID_SUMBER_DANA = ["BOS Reguler", "BOS Kinerja", "Hibah Pusat", "Hibah Pemda", "Komite", "Lainnya"]
const MAX_EXCEL_BYTES = 5 * 1024 * 1024 // 5MB
const MAX_IMPORT_ROWS = 2000

function normalizeHeader(text: string): string {
    return text.toLowerCase().replace(/[^a-z0-9]/g, "")
}

function makeAsetDedupKey(item: { namaAset: string; kib: string; tahunPerolehan: number; lokasi?: string | null }): string {
    return [
        item.namaAset.trim().toLowerCase(),
        item.kib.trim().toUpperCase(),
        String(item.tahunPerolehan),
        (item.lokasi || "").trim().toLowerCase(),
    ].join("|")
}

// POST - Import aset from Excel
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

        // Dynamically detect header row (supports both simple templates & exported KIB sheets with kop rows)
        let headerRowNumber = 1
        const colMap: Partial<Record<string, number>> = {}

        const scanLimit = Math.min(20, worksheet.rowCount)
        for (let r = 1; r <= scanLimit; r++) {
            const row = worksheet.getRow(r)
            const candidateMap: Partial<Record<string, number>> = {}
            row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
                const norm = normalizeHeader(extractExcelCellText(cell.value))
                if (!norm) return
                if (norm === "kib") candidateMap.kib = colNumber
                else if (norm === "namaaset" || norm === "namabarang" || norm === "nama") candidateMap.namaAset = colNumber
                else if (norm === "kategori" || norm === "subkategori") candidateMap.kategori = colNumber
                else if (norm === "jumlah" || norm === "qty" || norm === "jml" || norm === "unit") candidateMap.jumlah = colNumber
                else if (norm === "kondisi") candidateMap.kondisi = colNumber
                else if (norm === "lokasi" || norm === "ruang" || norm === "tempat") candidateMap.lokasi = colNumber
                else if (norm === "tahun" || norm === "tahunperolehan" || norm === "thn") candidateMap.tahunPerolehan = colNumber
                else if (norm === "sumberdana" || norm === "sumber" || norm === "dana") candidateMap.sumberDana = colNumber
                else if (norm === "hargaperolehan" || norm === "hargasatuan" || norm === "harga") candidateMap.hargaPerolehan = colNumber
                else if (norm === "kodebarang" || norm === "kodeaset" || norm === "kodebmd") candidateMap.kodeBarang = colNumber
                else if (norm === "nomorregister" || norm === "noregister" || norm === "register" || norm === "noreg") candidateMap.nomorRegister = colNumber
                else if (norm === "umurekonomis" || norm === "masamanfaat" || norm === "umur") candidateMap.umurEkonomis = colNumber
                else if (norm === "nilaiunit" || norm === "nilaiperunit") candidateMap.nilaiPerUnit = colNumber
                else if (norm === "tglbeli" || norm === "tanggalbeli" || norm === "tanggalpembelian") candidateMap.tanggalBeli = colNumber
                else if (norm === "buktikepemilikan" || norm === "bukti" || norm === "nobukti") candidateMap.buktiKepemilikan = colNumber
                else if (norm === "keterangan" || norm === "ket") candidateMap.keterangan = colNumber
            })

            if (candidateMap.namaAset && (candidateMap.kib || candidateMap.kategori)) {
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

        const asetCandidates: {
            namaAset: string
            kodeBarang: string | null
            nomorRegister: string | null
            kib: string
            kategori: string
            jumlah: number
            kondisi: string
            lokasi: string | null
            tahunPerolehan: number
            sumberDana: string
            hargaPerolehan: number
            nilaiPerUnit: number | null
            umurEkonomis: number | null
            tanggalBeli: Date | null
            buktiKepemilikan: string | null
            keterangan: string | null
        }[] = []

        const currentYear = getWIBDateParts().year

        worksheet.eachRow((row, rowNumber) => {
            if (rowNumber <= headerRowNumber) return // Skip kop & header rows

            const kibCol = getCol("kib", 2)
            const namaCol = getCol("namaAset", 3)
            const kategoriCol = getCol("kategori", 4)
            const jumlahCol = getCol("jumlah", 5)
            const kondisiCol = getCol("kondisi", 6)
            const lokasiCol = getCol("lokasi", 7)
            const tahunCol = getCol("tahunPerolehan", 8)
            const sumberCol = getCol("sumberDana", 9)
            const hargaCol = getCol("hargaPerolehan", 10)
            const kodeBarangCol = getCol("kodeBarang", -1)
            const nomorRegisterCol = getCol("nomorRegister", -1)
            const umurEkonomisCol = getCol("umurEkonomis", -1)
            const nilaiCol = getCol("nilaiPerUnit", 11)
            const tglBeliCol = getCol("tanggalBeli", -1)
            const buktiCol = getCol("buktiKepemilikan", 12)
            const ketCol = getCol("keterangan", 13)

            const kib = kibCol ? extractExcelCellText(row.getCell(kibCol).value).toUpperCase() : ""
            const namaAset = namaCol ? extractExcelCellText(row.getCell(namaCol).value) : ""
            const kategori = kategoriCol ? extractExcelCellText(row.getCell(kategoriCol).value) : ""

            // Skip empty, TOTAL footer, or signature block rows
            if (!namaAset || !kib || !kategori) return
            if (/^(total|jumlah|kepala sekolah|mengetahui|nip\.?)/i.test(namaAset.trim())) return
            if (!VALID_KIB.includes(kib)) return

            const jumlahParsed = jumlahCol ? parseIndonesianNumber(row.getCell(jumlahCol).value) : null
            const jumlah = jumlahParsed && jumlahParsed > 0 ? Math.round(jumlahParsed) : 1

            let kondisi = (kondisiCol ? extractExcelCellText(row.getCell(kondisiCol).value) : "") || "Baik"
            if (!VALID_KONDISI.includes(kondisi)) kondisi = "Baik"

            const rawLokasi = lokasiCol ? extractExcelCellText(row.getCell(lokasiCol).value) : ""
            const lokasi = rawLokasi && rawLokasi !== "-" ? rawLokasi : null

            const tahunParsed = tahunCol ? parseIndonesianNumber(row.getCell(tahunCol).value) : null
            const tahunPerolehan =
                tahunParsed && tahunParsed >= 1950 && tahunParsed <= currentYear + 1
                    ? Math.round(tahunParsed)
                    : currentYear

            let sumberDana = (sumberCol ? extractExcelCellText(row.getCell(sumberCol).value) : "") || "BOS Reguler"
            if (!VALID_SUMBER_DANA.includes(sumberDana)) sumberDana = "BOS Reguler"

            const hargaParsed = hargaCol ? parseIndonesianNumber(row.getCell(hargaCol).value) : null
            const hargaPerolehan = hargaParsed !== null && hargaParsed >= 0 ? hargaParsed : 0

            const nilaiParsed = nilaiCol ? parseIndonesianNumber(row.getCell(nilaiCol).value) : null
            const nilaiPerUnit = nilaiParsed !== null && nilaiParsed >= 0 ? nilaiParsed : null

            let tanggalBeli: Date | null = null
            if (tglBeliCol && tglBeliCol > 0) {
                const rawTgl = row.getCell(tglBeliCol).value
                const tglText = extractExcelCellText(rawTgl)
                if (tglText && tglText !== "-") {
                    const parsedDt = parseToUTCMidnight(rawTgl instanceof Date ? rawTgl : tglText)
                    if (!Number.isNaN(parsedDt.getTime())) {
                        tanggalBeli = parsedDt
                    }
                }
            }

            const rawKodeBarang = kodeBarangCol && kodeBarangCol > 0 ? extractExcelCellText(row.getCell(kodeBarangCol).value).trim() : ""
            const rawNomorRegister = nomorRegisterCol && nomorRegisterCol > 0 ? extractExcelCellText(row.getCell(nomorRegisterCol).value).trim() : ""

            let kodeBarang: string | null = null
            let nomorRegister: string | null = null
            if (rawKodeBarang && rawKodeBarang !== "-") {
                if (!rawNomorRegister && rawKodeBarang.includes("/")) {
                    const [kPart, rPart] = rawKodeBarang.split("/").map((s) => s.trim())
                    kodeBarang = kPart ? kPart.slice(0, 100) : null
                    nomorRegister = rPart ? rPart.slice(0, 50) : null
                } else if (!rawNomorRegister && /^reg\.?\s+/i.test(rawKodeBarang)) {
                    nomorRegister = rawKodeBarang.replace(/^reg\.?\s+/i, "").trim().slice(0, 50) || null
                } else {
                    kodeBarang = rawKodeBarang.slice(0, 100)
                }
            }
            if (rawNomorRegister && rawNomorRegister !== "-") {
                nomorRegister = rawNomorRegister.slice(0, 50)
            }

            let umurEkonomis: number | null = null
            if (umurEkonomisCol && umurEkonomisCol > 0) {
                const rawUmurVal = row.getCell(umurEkonomisCol).value
                const rawUmurText = extractExcelCellText(rawUmurVal).trim()
                if (rawUmurText && rawUmurText !== "-" && !/tidak\s*menyusut/i.test(rawUmurText)) {
                    const match = rawUmurText.match(/^(\d+)/)
                    const parsedUmur = match ? parseInt(match[1], 10) : parseIndonesianNumber(rawUmurVal)
                    if (parsedUmur !== null && Number.isFinite(parsedUmur) && parsedUmur >= 1 && parsedUmur <= 100) {
                        umurEkonomis = Math.round(parsedUmur)
                    }
                }
            }

            const rawBukti = buktiCol ? extractExcelCellText(row.getCell(buktiCol).value) : ""
            const buktiKepemilikan = rawBukti && rawBukti !== "-" ? rawBukti : null

            const rawKet = ketCol ? extractExcelCellText(row.getCell(ketCol).value) : ""
            const keterangan = rawKet && rawKet !== "-" ? rawKet : null

            asetCandidates.push({
                namaAset,
                kodeBarang,
                nomorRegister,
                kib,
                kategori,
                jumlah,
                kondisi,
                lokasi,
                tahunPerolehan,
                sumberDana,
                hargaPerolehan,
                nilaiPerUnit,
                umurEkonomis,
                tanggalBeli,
                buktiKepemilikan,
                keterangan,
            })
        })

        if (asetCandidates.length === 0) {
            return NextResponse.json({ error: "No valid data found in file" }, { status: 400 })
        }

        // Deduplicate against existing DB records & within the uploaded file using (namaAset, kib, tahunPerolehan, lokasi)
        const existingAset = await prisma.aset.findMany({
            select: { namaAset: true, kib: true, tahunPerolehan: true, lokasi: true },
        })
        const existingKeys = new Set(existingAset.map(makeAsetDedupKey))
        const asetToImport: typeof asetCandidates = []
        let skippedDuplicates = 0

        for (const item of asetCandidates) {
            const key = makeAsetDedupKey(item)
            if (existingKeys.has(key)) {
                skippedDuplicates++
                continue
            }
            existingKeys.add(key)
            asetToImport.push(item)
        }

        let importedCount = 0
        if (asetToImport.length > 0) {
            const result = await prisma.aset.createMany({
                data: asetToImport,
                skipDuplicates: true,
            })
            importedCount = result.count
        }

        await logActivity({
            userId: session.user.id,
            action: "IMPORT",
            details: `Import aset dari Excel: ${importedCount} ditambahkan, ${skippedDuplicates} duplikat dilewati`,
            metadata: { imported: importedCount, skipped: skippedDuplicates, fileName: file.name || null },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json({
            success: true,
            imported: importedCount,
            skipped: skippedDuplicates,
            message:
                skippedDuplicates > 0
                    ? `Berhasil import ${importedCount} aset (${skippedDuplicates} duplikat dilewati)`
                    : `Berhasil import ${importedCount} aset`,
        })
    } catch (error) {
        console.error("Error importing aset:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
