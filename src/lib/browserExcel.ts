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
