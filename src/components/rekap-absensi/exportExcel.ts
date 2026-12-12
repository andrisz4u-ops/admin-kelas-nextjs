import toast from "react-hot-toast"
import { RekapSiswa, RekapMeta, MONTH_NAMES } from "./types"
import { downloadWorkbook } from "@/lib/browserExcel"
import { formatUTCDateString, parseToUTCMidnight } from "@/lib/dateUtils"
import { sanitizeExcelCell } from "@/lib/security"

const THIN_BORDER = {
    top: { style: "thin" as const, color: { argb: "FF000000" } },
    bottom: { style: "thin" as const, color: { argb: "FF000000" } },
    left: { style: "thin" as const, color: { argb: "FF000000" } },
    right: { style: "thin" as const, color: { argb: "FF000000" } },
}

export interface SchoolExportMeta {
    namaSekolah?: string
    alamatSekolah?: string
    kabupaten?: string
    kepalaSekolah?: string
    nipKepalaSekolah?: string
    waliKelasNama?: string
    waliKelasNip?: string
}

export async function exportRekapToExcel(params: {
    recap: RekapSiswa[]
    meta: RekapMeta | null
    type: "month" | "semester"
    month: number
    year: number
    semester: number
    kelas: number
    schoolInfo?: SchoolExportMeta
}): Promise<void> {
    const { recap, meta, type, month, year, semester, kelas, schoolInfo } = params

    if (recap.length === 0 || !meta) {
        toast.error("Tidak ada data untuk diexport")
        return
    }

    const formatPct = (s: RekapSiswa) => (s.totalRecorded > 0 ? `${s.percentage}%` : "-")

    const appendSignatureFooter = (ws: import("exceljs").Worksheet, totalCols: number) => {
        ws.addRow([])
        ws.addRow([])
        const todayStr = new Date().toLocaleDateString("id-ID", {
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "Asia/Jakarta",
        })
        const rightStartCol = Math.max(5, Math.min(totalCols - 2, 7))
        const leftEndCol = Math.min(3, rightStartCol - 1)
        const rightEndCol = Math.max(rightStartCol + 2, Math.min(totalCols, rightStartCol + 4))

        const r1 = ws.addRow([])
        const row1Idx = r1.number
        ws.mergeCells(row1Idx, 1, row1Idx, leftEndCol)
        ws.getCell(row1Idx, 1).value = "Mengetahui,"
        ws.getCell(row1Idx, 1).alignment = { horizontal: "center" }
        ws.mergeCells(row1Idx, rightStartCol, row1Idx, rightEndCol)
        ws.getCell(row1Idx, rightStartCol).value = `${schoolInfo?.kabupaten || "Purwakarta"}, ${todayStr}`
        ws.getCell(row1Idx, rightStartCol).alignment = { horizontal: "center" }

        const r2 = ws.addRow([])
        const row2Idx = r2.number
        ws.mergeCells(row2Idx, 1, row2Idx, leftEndCol)
        ws.getCell(row2Idx, 1).value = "Kepala Sekolah"
        ws.getCell(row2Idx, 1).alignment = { horizontal: "center" }
        ws.mergeCells(row2Idx, rightStartCol, row2Idx, rightEndCol)
        ws.getCell(row2Idx, rightStartCol).value = `Wali Kelas ${kelas}`
        ws.getCell(row2Idx, rightStartCol).alignment = { horizontal: "center" }

        ws.addRow([])
        ws.addRow([])
        ws.addRow([])

        const rName = ws.addRow([])
        const rowNameIdx = rName.number
        ws.mergeCells(rowNameIdx, 1, rowNameIdx, leftEndCol)
        ws.getCell(rowNameIdx, 1).value = sanitizeExcelCell(schoolInfo?.kepalaSekolah || "........................................")
        ws.getCell(rowNameIdx, 1).font = { bold: true, underline: true }
        ws.getCell(rowNameIdx, 1).alignment = { horizontal: "center" }
        ws.mergeCells(rowNameIdx, rightStartCol, rowNameIdx, rightEndCol)
        ws.getCell(rowNameIdx, rightStartCol).value = sanitizeExcelCell(schoolInfo?.waliKelasNama || "........................................")
        ws.getCell(rowNameIdx, rightStartCol).font = { bold: true, underline: true }
        ws.getCell(rowNameIdx, rightStartCol).alignment = { horizontal: "center" }

        const rNip = ws.addRow([])
        const rowNipIdx = rNip.number
        ws.mergeCells(rowNipIdx, 1, rowNipIdx, leftEndCol)
        ws.getCell(rowNipIdx, 1).value = schoolInfo?.nipKepalaSekolah ? `NIP. ${sanitizeExcelCell(schoolInfo.nipKepalaSekolah)}` : "NIP. -"
        ws.getCell(rowNipIdx, 1).alignment = { horizontal: "center" }
        ws.mergeCells(rowNipIdx, rightStartCol, rowNipIdx, rightEndCol)
        ws.getCell(rowNipIdx, rightStartCol).value = schoolInfo?.waliKelasNip ? `NIP. ${sanitizeExcelCell(schoolInfo.waliKelasNip)}` : "NIP. -"
        ws.getCell(rowNipIdx, rightStartCol).alignment = { horizontal: "center" }
    }

    try {
        const ExcelJSModule = await import("exceljs")
        const WorkbookCtor = ExcelJSModule.default?.Workbook || ExcelJSModule.Workbook
        const wb = new WorkbookCtor()

        const periodLabel =
            type === "month"
                ? `${MONTH_NAMES[month]} ${year}`
                : `Semester ${semester} ${meta.tahunAjaran || `${semester === 1 ? year : year - 1}/${year}`}`

        let sheetName = periodLabel.replace(/[\\/?*[\]:]/g, "-").trim()
        sheetName = sheetName.length > 30 ? sheetName.substring(0, 30) : sheetName || "Rekap"

        const ws = wb.addWorksheet(sheetName)
        const holidaySet = new Set(meta.holidaysInPeriod || [])

        if (type === "month") {
            const start = parseToUTCMidnight(meta.startDate)
            const end = parseToUTCMidnight(meta.endDate)
            const dateHeaders: string[] = []
            const dateKeys: string[] = []
            const isOffDay: boolean[] = []

            const cur = new Date(start.getTime())
            let guard = 0
            while (cur <= end && guard < 40) {
                const key = formatUTCDateString(cur)
                dateHeaders.push(String(cur.getUTCDate()))
                dateKeys.push(key)
                const dow = cur.getUTCDay()
                isOffDay.push(dow === 0 || dow === 6 || holidaySet.has(key))
                cur.setUTCDate(cur.getUTCDate() + 1)
                guard++
            }

            const totalWidth = 3 + dateHeaders.length

            // School Kop + Title rows
            const kopName = (schoolInfo?.namaSekolah || "SD NEGERI").toUpperCase()
            ws.mergeCells(1, 1, 1, totalWidth)
            ws.getCell(1, 1).value = sanitizeExcelCell(kopName)
            ws.getCell(1, 1).font = { bold: true, size: 14 }
            ws.getCell(1, 1).alignment = { horizontal: "center", vertical: "middle" }

            ws.mergeCells(2, 1, 2, totalWidth)
            ws.getCell(2, 1).value = sanitizeExcelCell(schoolInfo?.alamatSekolah || `Kabupaten ${schoolInfo?.kabupaten || "Purwakarta"}`)
            ws.getCell(2, 1).font = { size: 10, italic: true }
            ws.getCell(2, 1).alignment = { horizontal: "center", vertical: "middle" }

            ws.mergeCells(3, 1, 3, totalWidth)
            ws.getCell(3, 1).value = `REKAPITULASI KEHADIRAN SISWA KELAS ${kelas}`
            ws.getCell(3, 1).font = { bold: true, size: 12 }
            ws.getCell(3, 1).alignment = { horizontal: "center", vertical: "middle" }

            ws.mergeCells(4, 1, 4, totalWidth)
            ws.getCell(4, 1).value = `Periode: ${periodLabel} • Tahun Ajaran ${meta.tahunAjaran || "-"}`
            ws.getCell(4, 1).font = { bold: true, size: 11 }
            ws.getCell(4, 1).alignment = { horizontal: "center", vertical: "middle" }

            ws.addRow([])

            // Matrix headers (row 6)
            const headerRow = ws.addRow(["No", "NIS", "Nama Siswa", ...dateHeaders])
            headerRow.eachCell((cell, colNum) => {
                cell.border = THIN_BORDER
                cell.font = { bold: true }
                cell.alignment = { horizontal: "center", vertical: "middle" }
                const off = colNum >= 4 && isOffDay[colNum - 4]
                cell.fill = {
                    type: "pattern",
                    pattern: "solid",
                    fgColor: { argb: off ? "FFD99694" : "FFE0E0E0" },
                }
            })

            // Matrix data rows
            recap.forEach((s, i) => {
                const dailyCells = dateKeys.map((dateKey, idx) =>
                    isOffDay[idx] ? "X" : s.dailyLogs?.[dateKey] || ""
                )
                const row = ws.addRow([i + 1, sanitizeExcelCell(s.nis), sanitizeExcelCell(s.nama), ...dailyCells])
                row.eachCell((cell, colNum) => {
                    cell.border = THIN_BORDER
                    if (colNum === 1 || colNum === 2 || colNum >= 4) {
                        cell.alignment = { horizontal: "center", vertical: "middle" }
                    } else {
                        cell.alignment = { horizontal: "left", vertical: "middle" }
                    }
                    if (colNum >= 4 && isOffDay[colNum - 4]) {
                        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD99694" } }
                        cell.font = { bold: true, color: { argb: "FF000000" } }
                    }
                })
            })

            ws.addRow([])
            ws.addRow([])

            // Summary table
            const summaryHeaders = [
                "No",
                "NIS",
                "Nama Siswa",
                "Hadir (H)",
                "Sakit (S)",
                "Izin (I)",
                "Alpha (A)",
                "Hari Efektif",
                "Persentase (%)",
            ]
            const sumHeaderRow = ws.addRow(summaryHeaders)
            sumHeaderRow.eachCell((cell) => {
                cell.border = THIN_BORDER
                cell.font = { bold: true }
                cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE0E0E0" } }
                cell.alignment = { horizontal: "center", vertical: "middle" }
            })

            recap.forEach((s, i) => {
                const row = ws.addRow([
                    i + 1,
                    sanitizeExcelCell(s.nis),
                    sanitizeExcelCell(s.nama),
                    s.hadir,
                    s.sakit,
                    s.izin,
                    s.alpha,
                    s.totalSchoolDays,
                    formatPct(s),
                ])
                row.eachCell((cell, colNum) => {
                    cell.border = THIN_BORDER
                    cell.alignment = {
                        horizontal: colNum === 3 ? "left" : "center",
                        vertical: "middle",
                    }
                })
            })

            appendSignatureFooter(ws, Math.max(9, totalWidth))

            ws.columns = [
                { width: 5 },
                { width: 14 },
                { width: 30 },
                ...dateHeaders.map(() => ({ width: 4.5 })),
            ]
        } else {
            // Semester layout (Pure UTC months iteration)
            const startD = parseToUTCMidnight(meta.startDate)
            const endD = parseToUTCMidnight(meta.endDate)
            const monthsInSemester: { index: number; name: string; year: number }[] = []

            const currentM = new Date(Date.UTC(startD.getUTCFullYear(), startD.getUTCMonth(), 1))
            let guard = 0
            while (currentM <= endD && guard < 12) {
                monthsInSemester.push({
                    index: currentM.getUTCMonth(),
                    name: MONTH_NAMES[currentM.getUTCMonth()],
                    year: currentM.getUTCFullYear(),
                })
                currentM.setUTCMonth(currentM.getUTCMonth() + 1)
                guard++
            }

            const totalSemWidth = 3 + monthsInSemester.length * 4

            const kopName = (schoolInfo?.namaSekolah || "SD NEGERI").toUpperCase()
            ws.mergeCells(1, 1, 1, totalSemWidth)
            ws.getCell(1, 1).value = sanitizeExcelCell(kopName)
            ws.getCell(1, 1).font = { bold: true, size: 14 }
            ws.getCell(1, 1).alignment = { horizontal: "center", vertical: "middle" }

            ws.mergeCells(2, 1, 2, totalSemWidth)
            ws.getCell(2, 1).value = sanitizeExcelCell(schoolInfo?.alamatSekolah || `Kabupaten ${schoolInfo?.kabupaten || "Purwakarta"}`)
            ws.getCell(2, 1).font = { size: 10, italic: true }
            ws.getCell(2, 1).alignment = { horizontal: "center", vertical: "middle" }

            ws.mergeCells(3, 1, 3, totalSemWidth)
            ws.getCell(3, 1).value = `REKAPITULASI KEHADIRAN SISWA KELAS ${kelas}`
            ws.getCell(3, 1).font = { bold: true, size: 12 }
            ws.getCell(3, 1).alignment = { horizontal: "center", vertical: "middle" }

            ws.mergeCells(4, 1, 4, totalSemWidth)
            ws.getCell(4, 1).value = `Periode: ${periodLabel}`
            ws.getCell(4, 1).font = { bold: true, size: 11 }
            ws.getCell(4, 1).alignment = { horizontal: "center", vertical: "middle" }

            ws.addRow([])

            const monthHeaderRowVals: string[] = ["No", "NIS", "Nama Siswa"]
            const subHeaderRowVals: string[] = ["", "", ""]
            monthsInSemester.forEach((m) => {
                monthHeaderRowVals.push(m.name, "", "", "")
                subHeaderRowVals.push("H", "S", "I", "A")
            })

            const r6 = ws.addRow(monthHeaderRowVals)
            const r7 = ws.addRow(subHeaderRowVals)

            ws.mergeCells(6, 1, 7, 1)
            ws.mergeCells(6, 2, 7, 2)
            ws.mergeCells(6, 3, 7, 3)
            monthsInSemester.forEach((_, idx) => {
                const startCol = 4 + idx * 4
                ws.mergeCells(6, startCol, 6, startCol + 3)
            })

            ;[r6, r7].forEach((row, rIdx) => {
                row.eachCell((cell, colNum) => {
                    cell.border = THIN_BORDER
                    cell.font = { bold: true }
                    cell.alignment = { horizontal: "center", vertical: "middle" }
                    cell.fill = {
                        type: "pattern",
                        pattern: "solid",
                        fgColor: { argb: rIdx === 0 && colNum >= 4 ? "FFD1E7DD" : "FFE0E0E0" },
                    }
                })
            })

            recap.forEach((s, i) => {
                const rowVals: Array<string | number> = [i + 1, sanitizeExcelCell(s.nis), sanitizeExcelCell(s.nama)]
                monthsInSemester.forEach((m) => {
                    let h = 0,
                        sk = 0,
                        iz = 0,
                        al = 0
                    if (s.dailyLogs) {
                        for (const [dateStr, status] of Object.entries(s.dailyLogs)) {
                            const parts = dateStr.split("-").map(Number)
                            if (parts[0] === m.year && parts[1] - 1 === m.index) {
                                if (status === "H") h++
                                else if (status === "S") sk++
                                else if (status === "I") iz++
                                else if (status === "A") al++
                            }
                        }
                    }
                    rowVals.push(h, sk, iz, al)
                })
                const row = ws.addRow(rowVals)
                row.eachCell((cell, colNum) => {
                    cell.border = THIN_BORDER
                    cell.alignment = { horizontal: colNum === 3 ? "left" : "center", vertical: "middle" }
                })
            })

            ws.addRow([])
            ws.addRow([])

            const summaryHeaders = [
                "No",
                "NIS",
                "Nama Siswa",
                "Hadir (H)",
                "Sakit (S)",
                "Izin (I)",
                "Alpha (A)",
                "Total Hari Efektif",
                "Persentase (%)",
            ]
            const sumHeaderRow = ws.addRow(summaryHeaders)
            sumHeaderRow.eachCell((cell) => {
                cell.border = THIN_BORDER
                cell.font = { bold: true }
                cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE0E0E0" } }
                cell.alignment = { horizontal: "center", vertical: "middle" }
            })

            recap.forEach((s, i) => {
                const row = ws.addRow([
                    i + 1,
                    sanitizeExcelCell(s.nis),
                    sanitizeExcelCell(s.nama),
                    s.hadir,
                    s.sakit,
                    s.izin,
                    s.alpha,
                    s.totalSchoolDays,
                    formatPct(s),
                ])
                row.eachCell((cell, colNum) => {
                    cell.border = THIN_BORDER
                    cell.alignment = { horizontal: colNum === 3 ? "left" : "center", vertical: "middle" }
                })
            })

            appendSignatureFooter(ws, Math.max(9, totalSemWidth))

            const cols: { width: number }[] = [{ width: 5 }, { width: 14 }, { width: 30 }]
            monthsInSemester.forEach(() => {
                cols.push({ width: 5 }, { width: 5 }, { width: 5 }, { width: 5 })
            })
            ws.columns = cols
        }

        await downloadWorkbook(wb, `Rekap_Absensi_Kelas${kelas}_${sheetName}.xlsx`)
        toast.success("Excel berhasil didownload!")
    } catch (error) {
        console.error("Export rekap absensi error:", error)
        toast.error("Gagal mengexport Excel")
    }
}
