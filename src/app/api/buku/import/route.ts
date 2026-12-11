import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import ExcelJS from "exceljs"
import { extractExcelCellText, parseIndonesianNumber, hasActiveSession } from "@/lib/security"

export const dynamic = "force-dynamic"

const MAX_EXCEL_BYTES = 5 * 1024 * 1024 // 5MB
const MAX_IMPORT_ROWS = 2000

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

        if (worksheet.rowCount > MAX_IMPORT_ROWS + 1) {
            return NextResponse.json(
                { error: `Maksimal ${MAX_IMPORT_ROWS} baris data per file Excel.` },
                { status: 400 }
            )
        }

        const bukuToImport: {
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

        // Skip header row (row 1), start from row 2
        worksheet.eachRow((row, rowNumber) => {
            if (rowNumber === 1) return

            const judul = extractExcelCellText(row.getCell(2).value)
            const penulis = extractExcelCellText(row.getCell(3).value)
            if (!judul || !penulis) return

            const penerbit = extractExcelCellText(row.getCell(4).value) || null
            const tahunParsed = parseIndonesianNumber(row.getCell(5).value)
            const tahunTerbit = tahunParsed && tahunParsed >= 1800 && tahunParsed <= 2100 ? Math.round(tahunParsed) : null
            const isbn = extractExcelCellText(row.getCell(6).value) || null
            const kategori = extractExcelCellText(row.getCell(7).value) || "Pelajaran"

            const kelasVal = extractExcelCellText(row.getCell(8).value)
            let kelas: number | null = null
            if (kelasVal) {
                const kelasMatch = kelasVal.match(/\d+/)
                if (kelasMatch) {
                    const parsedK = parseInt(kelasMatch[0], 10)
                    if (parsedK >= 1 && parsedK <= 6) kelas = parsedK
                }
            }

            const jumlahParsed = parseIndonesianNumber(row.getCell(9).value)
            const jumlahCopy = jumlahParsed && jumlahParsed > 0 ? Math.round(jumlahParsed) : 1
            const lokasi = extractExcelCellText(row.getCell(10).value) || null

            bukuToImport.push({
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

        if (bukuToImport.length === 0) {
            return NextResponse.json({ error: "No valid data found in file" }, { status: 400 })
        }

        const result = await prisma.buku.createMany({
            data: bukuToImport,
            skipDuplicates: true,
        })

        return NextResponse.json({
            success: true,
            imported: result.count,
            message: `Berhasil import ${result.count} buku`,
        })
    } catch (error) {
        console.error("Error importing buku:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
