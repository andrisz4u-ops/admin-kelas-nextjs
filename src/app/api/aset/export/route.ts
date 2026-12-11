import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import ExcelJS from "exceljs"
import { sanitizeExcelCell, hasActiveSession } from "@/lib/security"
import { formatUTCDateString } from "@/lib/dateUtils"

export const dynamic = 'force-dynamic'

const KIB_SHEETS = [
    { code: "A", title: "KIB A - Tanah" },
    { code: "B", title: "KIB B - Peralatan & Mesin" },
    { code: "C", title: "KIB C - Gedung & Bangunan" },
    { code: "D", title: "KIB D - Jalan & Jaringan" },
    { code: "E", title: "KIB E - Aset Lainnya" },
]

// GET - Export aset to Multi-Sheet Excel (Rekap + KIB A-E Resmi dengan Kop & TTD)
export async function GET() {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role === "guru_mapel") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const [asetList, schoolSettings] = await Promise.all([
            prisma.aset.findMany({
                orderBy: [{ kib: "asc" }, { namaAset: "asc" }],
            }),
            prisma.schoolSettings.findFirst(),
        ])

        const schoolName = (schoolSettings?.namaSekolah || "SDN 2 Nangerang").toUpperCase()
        const schoolAddress = schoolSettings?.alamatSekolah || "Kp. Peuntas Rt 08/03 Desa Nangerang Kec. Wanayasa Kab. Purwakarta 41174"
        const kabupaten = (schoolSettings?.kabupaten || "Purwakarta").toUpperCase()
        const kecamatan = schoolSettings?.kecamatan || "Wanayasa"
        const kepsekName = schoolSettings?.kepalaSekolah || "-"
        const kepsekNip = schoolSettings?.nipKepsek
            ? (/^NIP\.?/i.test(schoolSettings.nipKepsek.trim()) ? schoolSettings.nipKepsek.trim() : `NIP. ${schoolSettings.nipKepsek.trim()}`)
            : "NIP. -"

        const workbook = new ExcelJS.Workbook()

        const buildSheet = (sheetName: string, subtitle: string, rows: typeof asetList) => {
            const ws = workbook.addWorksheet(sheetName, {
                pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
            })
            const totalCols = 14

            const kop = [
                { text: `PEMERINTAH KABUPATEN ${kabupaten}`, size: 11, bold: true },
                { text: "DINAS PENDIDIKAN", size: 11, bold: true },
                { text: schoolName, size: 13, bold: true },
                { text: `Alamat: ${schoolAddress}`, size: 9, bold: false, italic: true },
                { text: "", size: 8, bold: false },
                { text: subtitle.toUpperCase(), size: 11, bold: true },
            ]
            kop.forEach((line, i) => {
                const r = ws.addRow([line.text])
                ws.mergeCells(r.number, 1, r.number, totalCols)
                r.font = { name: "Arial", size: line.size, bold: line.bold, italic: Boolean(line.italic) }
                r.alignment = { horizontal: "center", vertical: "middle" }
                if (i === 3) r.getCell(1).border = { bottom: { style: "double" } }
            })
            ws.addRow([])

            const colWidths = [5, 8, 32, 18, 8, 13, 16, 12, 14, 16, 15, 13, 18, 22]
            ws.columns = colWidths.map((w) => ({ width: w }))

            const headerRow = ws.addRow([
                "No",
                "KIB",
                "Nama Aset",
                "Kategori",
                "Jumlah",
                "Kondisi",
                "Lokasi",
                "Tahun",
                "Sumber Dana",
                "Harga Perolehan",
                "Nilai/Unit",
                "Tgl Beli",
                "Bukti Kepemilikan",
                "Keterangan",
            ])
            headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } }
            headerRow.font = { name: "Arial", size: 9, bold: true, color: { argb: "FFFFFFFF" } }
            headerRow.alignment = { horizontal: "center", vertical: "middle", wrapText: true }
            headerRow.height = 24
            headerRow.eachCell((cell) => {
                cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } }
            })

            let totalNilai = 0
            let totalUnit = 0
            rows.forEach((aset, idx) => {
                totalNilai += (aset.hargaPerolehan || 0) * (aset.jumlah || 1)
                totalUnit += aset.jumlah || 0
                const r = ws.addRow([
                    idx + 1,
                    sanitizeExcelCell(aset.kib),
                    sanitizeExcelCell(aset.namaAset),
                    sanitizeExcelCell(aset.kategori),
                    aset.jumlah,
                    sanitizeExcelCell(aset.kondisi),
                    sanitizeExcelCell(aset.lokasi || "-"),
                    aset.tahunPerolehan,
                    sanitizeExcelCell(aset.sumberDana),
                    aset.hargaPerolehan,
                    aset.nilaiPerUnit ?? "",
                    aset.tanggalBeli ? formatUTCDateString(aset.tanggalBeli) : "-",
                    sanitizeExcelCell(aset.buktiKepemilikan || "-"),
                    sanitizeExcelCell(aset.keterangan || "-"),
                ])
                r.font = { name: "Arial", size: 9 }
                r.getCell(10).numFmt = "#,##0"
                if (aset.nilaiPerUnit !== null && aset.nilaiPerUnit !== undefined) {
                    r.getCell(11).numFmt = "#,##0"
                }
                r.eachCell((cell, colNum) => {
                    cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } }
                    cell.alignment = {
                        horizontal: colNum === 3 || colNum === 7 || colNum === 14 ? "left" : colNum === 10 || colNum === 11 ? "right" : "center",
                        vertical: "middle",
                    }
                })
            })

            // Total Row
            const tRow = ws.addRow(["", "", "TOTAL", "", totalUnit, "", "", "", "", totalNilai, "", "", "", ""])
            tRow.font = { name: "Arial", size: 9, bold: true }
            tRow.getCell(10).numFmt = "#,##0"
            tRow.eachCell((cell) => {
                cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF6FF" } }
                cell.border = { top: { style: "medium" }, left: { style: "thin" }, bottom: { style: "medium" }, right: { style: "thin" } }
            })

            // Signature block
            ws.addRow([])
            const todayStr = new Date().toLocaleDateString("id-ID", {
                day: "numeric",
                month: "long",
                year: "numeric",
                timeZone: "Asia/Jakarta",
            })
            const s1 = ws.addRow(new Array(totalCols).fill(""))
            s1.getCell(11).value = `${kecamatan}, ${todayStr}`
            ws.mergeCells(s1.number, 11, s1.number, 14)
            s1.getCell(11).alignment = { horizontal: "center" }

            const s2 = ws.addRow(new Array(totalCols).fill(""))
            s2.getCell(11).value = "Kepala Sekolah"
            ws.mergeCells(s2.number, 11, s2.number, 14)
            s2.getCell(11).alignment = { horizontal: "center" }
            s2.getCell(11).font = { bold: true }

            ws.addRow([])
            ws.addRow([])
            ws.addRow([])

            const s3 = ws.addRow(new Array(totalCols).fill(""))
            s3.getCell(11).value = sanitizeExcelCell(kepsekName)
            ws.mergeCells(s3.number, 11, s3.number, 14)
            s3.getCell(11).alignment = { horizontal: "center" }
            s3.getCell(11).font = { bold: true, underline: true }

            const s4 = ws.addRow(new Array(totalCols).fill(""))
            s4.getCell(11).value = kepsekNip
            ws.mergeCells(s4.number, 11, s4.number, 14)
            s4.getCell(11).alignment = { horizontal: "center" }
        }

        buildSheet("Rekap Semua KIB", "Kartu Inventaris Barang (KIB A - E) — Rekap Keseluruhan", asetList)
        for (const k of KIB_SHEETS) {
            const subset = asetList.filter((a) => a.kib.toUpperCase() === k.code)
            if (subset.length > 0) {
                buildSheet(k.title.slice(0, 31), `Kartu Inventaris Barang — ${k.title}`, subset)
            }
        }

        const buffer = await workbook.xlsx.writeBuffer()
        return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
            headers: {
                "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "Content-Disposition": `attachment; filename="KIB_Aset_Sekolah.xlsx"`,
            },
        })
    } catch (error) {
        console.error("Error exporting aset:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
