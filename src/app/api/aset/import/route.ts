import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import ExcelJS from "exceljs"
import { extractExcelCellText, parseIndonesianNumber, hasActiveSession } from "@/lib/security"
import { getWIBDateParts } from "@/lib/dateUtils"

export const dynamic = "force-dynamic"

const VALID_KIB = ["A", "B", "C", "D", "E"]
const VALID_KONDISI = ["Baik", "Rusak Ringan", "Rusak Berat"]
const VALID_SUMBER_DANA = ["BOS Reguler", "BOS Kinerja", "Hibah Pusat", "Hibah Pemda", "Komite", "Lainnya"]
const MAX_EXCEL_BYTES = 5 * 1024 * 1024 // 5MB
const MAX_IMPORT_ROWS = 2000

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

        if (worksheet.rowCount > MAX_IMPORT_ROWS + 1) {
            return NextResponse.json(
                { error: `Maksimal ${MAX_IMPORT_ROWS} baris data per file Excel.` },
                { status: 400 }
            )
        }

        const asetToImport: {
            namaAset: string
            kib: string
            kategori: string
            jumlah: number
            kondisi: string
            lokasi: string | null
            tahunPerolehan: number
            sumberDana: string
            hargaPerolehan: number
            nilaiPerUnit: number | null
            buktiKepemilikan: string | null
            keterangan: string | null
        }[] = []

        const currentYear = getWIBDateParts().year

        // Skip header row (row 1), start from row 2
        worksheet.eachRow((row, rowNumber) => {
            if (rowNumber === 1) return // Skip header

            const kib = extractExcelCellText(row.getCell(2).value).toUpperCase()
            const namaAset = extractExcelCellText(row.getCell(3).value)
            const kategori = extractExcelCellText(row.getCell(4).value)

            if (!namaAset || !kib || !kategori) return // Skip empty rows
            if (!VALID_KIB.includes(kib)) return

            const jumlahParsed = parseIndonesianNumber(row.getCell(5).value)
            const jumlah = jumlahParsed && jumlahParsed > 0 ? Math.round(jumlahParsed) : 1

            let kondisi = extractExcelCellText(row.getCell(6).value) || "Baik"
            if (!VALID_KONDISI.includes(kondisi)) kondisi = "Baik"

            const lokasi = extractExcelCellText(row.getCell(7).value) || null

            const tahunParsed = parseIndonesianNumber(row.getCell(8).value)
            const tahunPerolehan =
                tahunParsed && tahunParsed >= 1950 && tahunParsed <= currentYear + 1
                    ? Math.round(tahunParsed)
                    : currentYear

            let sumberDana = extractExcelCellText(row.getCell(9).value) || "BOS Reguler"
            if (!VALID_SUMBER_DANA.includes(sumberDana)) sumberDana = "BOS Reguler"

            const hargaParsed = parseIndonesianNumber(row.getCell(10).value)
            const hargaPerolehan = hargaParsed !== null && hargaParsed >= 0 ? hargaParsed : 0

            const nilaiParsed = parseIndonesianNumber(row.getCell(11).value)
            const nilaiPerUnit = nilaiParsed !== null && nilaiParsed >= 0 ? nilaiParsed : null

            const buktiKepemilikan = extractExcelCellText(row.getCell(12).value) || null
            const keterangan = extractExcelCellText(row.getCell(13).value) || null

            asetToImport.push({
                namaAset,
                kib,
                kategori,
                jumlah,
                kondisi,
                lokasi,
                tahunPerolehan,
                sumberDana,
                hargaPerolehan,
                nilaiPerUnit,
                buktiKepemilikan,
                keterangan,
            })
        })

        if (asetToImport.length === 0) {
            return NextResponse.json({ error: "No valid data found in file" }, { status: 400 })
        }

        const result = await prisma.aset.createMany({
            data: asetToImport,
            skipDuplicates: true,
        })

        return NextResponse.json({
            success: true,
            imported: result.count,
            message: `Berhasil import ${result.count} aset`,
        })
    } catch (error) {
        console.error("Error importing aset:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
