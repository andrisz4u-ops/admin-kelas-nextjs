import type ExcelJS from "exceljs"
import { extractExcelCellText, sanitizeExcelCell } from "@/lib/security"

/**
 * Triggers a browser download from an ExcelJS Workbook.
 */
export async function downloadWorkbook(workbook: ExcelJS.Workbook, fileName: string): Promise<void> {
    const buffer = await workbook.xlsx.writeBuffer()
    const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
}

/**
 * Exports an array of plain objects to a styled .xlsx file using lazy-loaded ExcelJS.
 */
export async function exportJsonToExcel(params: {
    rows: Array<Record<string, string | number>>
    sheetName: string
    fileName: string
    colWidths?: number[]
}): Promise<void> {
    const { rows, sheetName, fileName, colWidths } = params
    const ExcelJSModule = await import("exceljs")
    const WorkbookCtor = ExcelJSModule.default?.Workbook || ExcelJSModule.Workbook
    const workbook = new WorkbookCtor()

    const safeSheet = sheetName.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Sheet1"
    const ws = workbook.addWorksheet(safeSheet)

    if (rows.length > 0) {
        const headers = Object.keys(rows[0])
        ws.columns = headers.map((header, idx) => ({
            header,
            key: header,
            width: colWidths?.[idx] || Math.max(12, Math.min(35, header.length + 6)),
        }))

        const headerRow = ws.getRow(1)
        headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } }
        headerRow.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF1F2937" },
        }
        headerRow.alignment = { horizontal: "center", vertical: "middle" }

        for (const row of rows) {
            const safeRow: Record<string, string | number> = {}
            for (const key of headers) {
                const v = row[key]
                safeRow[key] = typeof v === "string" ? sanitizeExcelCell(v) : v
            }
            ws.addRow(safeRow)
        }

        ws.eachRow((row, rowNum) => {
            row.eachCell((cell) => {
                cell.border = {
                    top: { style: "thin", color: { argb: "FFD1D5DB" } },
                    left: { style: "thin", color: { argb: "FFD1D5DB" } },
                    bottom: { style: "thin", color: { argb: "FFD1D5DB" } },
                    right: { style: "thin", color: { argb: "FFD1D5DB" } },
                }
                if (rowNum > 1) {
                    cell.alignment = { vertical: "middle" }
                }
            })
        })
    }

    await downloadWorkbook(workbook, fileName)
}

/**
 * Exports an official Leger Nilai (Kop Surat + All Subjects + Ranking + KKM Status + Signatures).
 */
export async function exportLegerNilaiToExcel(params: {
    namaSekolah: string
    alamatSekolah: string
    kabupaten: string
    kecamatan: string
    kepalaSekolah: string
    nipKepsek: string
    waliNama?: string
    waliNip?: string
    kelas: number
    semester: number
    tahunAjaran: string
    kkm: number
    weights?: { bobotFormatif: number; bobotSts: number; bobotSas: number }
    kkmByMapel?: Record<string, number>
    deskripsiByMapel?: Record<string, Record<string, string>>
    mapelList: Array<{ code: string; label: string }>
    rows: Array<{
        id?: string
        nis: string
        nama: string
        mapelAverages: Record<string, number>
        deskripsiByMapel?: Record<string, string>
        overallAverage: number
    }>
}): Promise<void> {
    const ExcelJSModule = await import("exceljs")
    const WorkbookCtor = ExcelJSModule.default?.Workbook || ExcelJSModule.Workbook
    const workbook = new WorkbookCtor()
    const ws = workbook.addWorksheet(`Leger Kelas ${params.kelas} Sem ${params.semester}`, {
        pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })

    const totalCols = params.mapelList.length + 6 // No, NIS, Nama, ...mapel, Rata2, Rank, Ket

    // Kop Surat
    const kopLines: Array<{ text: string; size: number; bold: boolean; italic?: boolean }> = [
        { text: `PEMERINTAH KABUPATEN ${(params.kabupaten || "PURWAKARTA").toUpperCase()}`, size: 11, bold: true },
        { text: "DINAS PENDIDIKAN", size: 11, bold: true },
        { text: (params.namaSekolah || "SEKOLAH DASAR").toUpperCase(), size: 13, bold: true },
        { text: `Alamat: ${params.alamatSekolah || "-"}`, size: 9, bold: false, italic: true },
        { text: "", size: 8, bold: false },
        { text: `LEGER NILAI SISWA KELAS ${params.kelas} — SEMESTER ${params.semester} TAHUN AJARAN ${params.tahunAjaran}`, size: 11, bold: true },
    ]
    if (params.weights) {
        kopLines.push({
            text: `Bobot Penilaian Kurikulum Merdeka: Formatif ${params.weights.bobotFormatif}% • STS ${params.weights.bobotSts}% • SAS ${params.weights.bobotSas}% | KKTP Global: ${params.kkm}`,
            size: 9,
            bold: false,
            italic: true,
        })
    }
    kopLines.forEach((line, i) => {
        const r = ws.addRow([line.text])
        ws.mergeCells(r.number, 1, r.number, totalCols)
        r.font = { name: "Arial", size: line.size, bold: line.bold, italic: Boolean(line.italic) }
        r.alignment = { horizontal: "center", vertical: "middle" }
        if (i === 3) {
            r.getCell(1).border = { bottom: { style: "double" } }
        }
    })
    ws.addRow([])

    // Compute rankings (only for students with grades)
    const sortedScores = params.rows
        .filter((r) => Object.keys(r.mapelAverages).length > 0)
        .map((r) => r.overallAverage)
        .sort((a, b) => b - a)

    // Column widths
    const widths = [5, 14, 28, ...params.mapelList.map(() => 9), 10, 8, 14]
    ws.columns = widths.map((w) => ({ width: w }))

    // Table Header
    const headerVals = [
        "No",
        "NIS",
        "Nama Siswa",
        ...params.mapelList.map((m) => sanitizeExcelCell(m.label)),
        "Rata-rata",
        "Peringkat",
        `Status (KKM ${params.kkm})`,
    ]
    const hRow = ws.addRow(headerVals)
    hRow.font = { name: "Arial", size: 9, bold: true, color: { argb: "FFFFFFFF" } }
    hRow.alignment = { horizontal: "center", vertical: "middle", wrapText: true }
    hRow.height = 28
    hRow.eachCell((cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } }
        cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } }
    })

    // Data Rows
    params.rows.forEach((s, idx) => {
        const hasGrades = Object.keys(s.mapelAverages).length > 0
        const rank = hasGrades ? sortedScores.indexOf(s.overallAverage) + 1 : "-"
        const status = hasGrades ? (s.overallAverage >= params.kkm ? "Tuntas" : "Belum Tuntas") : "-"

        const vals: (string | number)[] = [
            idx + 1,
            sanitizeExcelCell(s.nis),
            sanitizeExcelCell(s.nama),
            ...params.mapelList.map((m) => (s.mapelAverages[m.code] !== undefined ? s.mapelAverages[m.code] : "-")),
            hasGrades ? s.overallAverage : "-",
            rank,
            status,
        ]
        const row = ws.addRow(vals)
        row.font = { name: "Arial", size: 9 }
        row.eachCell((cell, colNum) => {
            cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } }
            cell.alignment = { horizontal: colNum === 3 ? "left" : "center", vertical: "middle" }
            if (colNum > 3 && colNum <= 3 + params.mapelList.length && typeof cell.value === "number") {
                const mapelCode = params.mapelList[colNum - 4]?.code
                const effectiveKkm = (mapelCode && params.kkmByMapel?.[mapelCode] !== undefined)
                    ? params.kkmByMapel[mapelCode]
                    : params.kkm
                if (cell.value < effectiveKkm) {
                    cell.font = { name: "Arial", size: 9, bold: true, color: { argb: "FFDC2626" } }
                }
            }
        })
    })

    // Signatures
    ws.addRow([])
    const todayStr = new Date().toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
    })
    const rightCol = Math.max(4, totalCols - 3)

    const s1 = ws.addRow(new Array(totalCols).fill(""))
    s1.getCell(1).value = "Mengetahui,"
    ws.mergeCells(s1.number, 1, s1.number, 3)
    s1.getCell(1).alignment = { horizontal: "center" }
    s1.getCell(rightCol).value = `${params.kecamatan || "Wanayasa"}, ${todayStr}`
    ws.mergeCells(s1.number, rightCol, s1.number, totalCols)
    s1.getCell(rightCol).alignment = { horizontal: "center" }

    const s2 = ws.addRow(new Array(totalCols).fill(""))
    s2.getCell(1).value = "Kepala Sekolah"
    ws.mergeCells(s2.number, 1, s2.number, 3)
    s2.getCell(1).alignment = { horizontal: "center" }
    s2.getCell(1).font = { bold: true }
    s2.getCell(rightCol).value = `Wali Kelas ${params.kelas}`
    ws.mergeCells(s2.number, rightCol, s2.number, totalCols)
    s2.getCell(rightCol).alignment = { horizontal: "center" }
    s2.getCell(rightCol).font = { bold: true }

    ws.addRow([])
    ws.addRow([])
    ws.addRow([])

    const sName = ws.addRow(new Array(totalCols).fill(""))
    sName.getCell(1).value = sanitizeExcelCell(params.kepalaSekolah || "........................")
    ws.mergeCells(sName.number, 1, sName.number, 3)
    sName.getCell(1).alignment = { horizontal: "center" }
    sName.getCell(1).font = { bold: true, underline: true }
    sName.getCell(rightCol).value = sanitizeExcelCell(params.waliNama || "........................")
    ws.mergeCells(sName.number, rightCol, sName.number, totalCols)
    sName.getCell(rightCol).alignment = { horizontal: "center" }
    sName.getCell(rightCol).font = { bold: true, underline: true }

    const formatNip = (raw?: string) => {
        const trimmed = (raw || "").trim()
        if (!trimmed || trimmed === "-") return "NIP. -"
        return /^NIP\.?/i.test(trimmed) ? trimmed : `NIP. ${trimmed}`
    }

    const sNip = ws.addRow(new Array(totalCols).fill(""))
    sNip.getCell(1).value = formatNip(params.nipKepsek)
    ws.mergeCells(sNip.number, 1, sNip.number, 3)
    sNip.getCell(1).alignment = { horizontal: "center" }
    sNip.getCell(rightCol).value = formatNip(params.waliNip)
    ws.mergeCells(sNip.number, rightCol, sNip.number, totalCols)
    sNip.getCell(rightCol).alignment = { horizontal: "center" }

    // 2nd Worksheet: Deskripsi Rapor (Kurmer) when deskripsiByMapel is supplied
    const hasDeskripsi =
        Boolean(params.deskripsiByMapel && Object.keys(params.deskripsiByMapel).length > 0) ||
        params.rows.some((r) => r.deskripsiByMapel && Object.keys(r.deskripsiByMapel).length > 0)

    if (hasDeskripsi) {
        const wsDesc = workbook.addWorksheet("Deskripsi Rapor (Kurmer)", {
            pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
        })
        wsDesc.columns = [
            { width: 6 },
            { width: 14 },
            { width: 26 },
            { width: 24 },
            { width: 12 },
            { width: 10 },
            { width: 68 },
        ]

        const titleRow = wsDesc.addRow([
            `DESKRIPSI CAPAIAN KOMPETENSI RAPOR (KURIKULUM MERDEKA) — KELAS ${params.kelas} SEMESTER ${params.semester} TA ${params.tahunAjaran}`,
        ])
        wsDesc.mergeCells(titleRow.number, 1, titleRow.number, 7)
        titleRow.font = { name: "Arial", size: 11, bold: true }
        titleRow.alignment = { horizontal: "center", vertical: "middle" }

        if (params.weights) {
            const subRow = wsDesc.addRow([
                `${params.namaSekolah || "Sekolah Dasar"} • Bobot: Formatif ${params.weights.bobotFormatif}% / STS ${params.weights.bobotSts}% / SAS ${params.weights.bobotSas}%`,
            ])
            wsDesc.mergeCells(subRow.number, 1, subRow.number, 7)
            subRow.font = { name: "Arial", size: 9, italic: true }
            subRow.alignment = { horizontal: "center", vertical: "middle" }
        }
        wsDesc.addRow([])

        const dhRow = wsDesc.addRow([
            "No",
            "NIS",
            "Nama Siswa",
            "Mata Pelajaran",
            "Nilai Akhir",
            "KKTP",
            "Deskripsi Capaian Kompetensi (e-Rapor)",
        ])
        dhRow.font = { name: "Arial", size: 9, bold: true, color: { argb: "FFFFFFFF" } }
        dhRow.alignment = { horizontal: "center", vertical: "middle", wrapText: true }
        dhRow.height = 24
        dhRow.eachCell((cell) => {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } }
            cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } }
        })

        let seq = 0
        for (const student of params.rows) {
            const studentDescMap =
                student.deskripsiByMapel ||
                (student.id ? params.deskripsiByMapel?.[student.id] : undefined) ||
                params.deskripsiByMapel?.[student.nis] ||
                {}

            for (const m of params.mapelList) {
                const nilaiAkhir = student.mapelAverages[m.code]
                const desc = studentDescMap[m.code]
                if (nilaiAkhir === undefined && (!desc || desc === "-")) continue

                seq++
                const subjectKkm = params.kkmByMapel?.[m.code] ?? params.kkm
                const dRow = wsDesc.addRow([
                    seq,
                    sanitizeExcelCell(student.nis),
                    sanitizeExcelCell(student.nama),
                    sanitizeExcelCell(m.label),
                    nilaiAkhir !== undefined ? nilaiAkhir : "-",
                    subjectKkm,
                    sanitizeExcelCell(desc || "-"),
                ])
                dRow.font = { name: "Arial", size: 9 }
                dRow.eachCell((cell, colNum) => {
                    cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } }
                    cell.alignment = {
                        horizontal: colNum === 3 || colNum === 4 || colNum === 7 ? "left" : "center",
                        vertical: "middle",
                        wrapText: colNum === 7,
                    }
                    if (colNum === 5 && typeof cell.value === "number" && cell.value < subjectKkm) {
                        cell.font = { name: "Arial", size: 9, bold: true, color: { argb: "FFDC2626" } }
                    }
                })
            }
        }
    }

    const safeYear = params.tahunAjaran.replace(/\//g, "-")
    await downloadWorkbook(workbook, `Leger_Nilai_Kelas${params.kelas}_${safeYear}_Sem${params.semester}.xlsx`)
}

/**
 * Reads an uploaded .xlsx ArrayBuffer into a 2D array of strings using lazy-loaded ExcelJS.
 */
export async function readExcelRowsFromBuffer(arrayBuffer: ArrayBuffer): Promise<string[][]> {
    const ExcelJSModule = await import("exceljs")
    const WorkbookCtor = ExcelJSModule.default?.Workbook || ExcelJSModule.Workbook
    const workbook = new WorkbookCtor()
    await workbook.xlsx.load(arrayBuffer)

    const sheet = workbook.worksheets[0]
    if (!sheet) return []

    const rows: string[][] = []
    sheet.eachRow({ includeEmpty: false }, (row) => {
        const colCount = row.cellCount
        const rowValues: string[] = []
        for (let c = 1; c <= colCount; c++) {
            rowValues.push(extractExcelCellText(row.getCell(c).value))
        }
        rows.push(rowValues)
    })
    return rows
}
