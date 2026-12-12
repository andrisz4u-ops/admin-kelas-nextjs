import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { getCalendar } from "@/lib/schoolCalendar"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { formatUTCDateString, parseToUTCMidnight } from "@/lib/dateUtils"
import { sanitizeFilename, sanitizeExcelCell, hasActiveSession } from "@/lib/security"
import ExcelJS from "exceljs"
import fs from "fs"
import path from "path"

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (!["admin", "kepsek", "pengawas"].includes(session.user.role)) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { tanggal, bulan, type } = await request.json()

        // 1. Fetch Users, Settings, & Wali Kelas Data
        const [teachersRaw, schoolSettings, waliKelasList] = await Promise.all([
            prisma.user.findMany({
                where: {
                    role: { in: ["guru", "guru_mapel", "kepsek"] },
                    isActive: true,
                },
                select: { id: true, name: true, role: true, kelas: true, nip: true },
            }),
            prisma.schoolSettings.findUnique({ where: { id: "main" } }),
            prisma.waliKelas.findMany()
        ])

        const currentTahunAjaran = schoolSettings?.tahunAjaran || getDefaultAcademicYear()
        const dbHolidayEvents = await prisma.kalenderEvent.findMany({
            where: {
                tahunAjaran: currentTahunAjaran,
                OR: [{ isLibur: true }, { tipe: "holiday" }],
            },
        })

        const holidaySet = new Set<string>()
        const staticCalendar = getCalendar(currentTahunAjaran)
        staticCalendar.holidays.forEach(h => holidaySet.add(h))
        dbHolidayEvents.forEach(ev => {
            const cur = parseToUTCMidnight(ev.tanggalMulai)
            const stop = ev.tanggalSelesai ? parseToUTCMidnight(ev.tanggalSelesai) : new Date(cur.getTime())
            let guard = 0
            while (cur <= stop && guard < 400) {
                holidaySet.add(formatUTCDateString(cur))
                cur.setUTCDate(cur.getUTCDate() + 1)
                guard++
            }
        })

        const kepsekUser = teachersRaw.find(t => t.role === "kepsek")
        const kepsekName = schoolSettings?.kepalaSekolah || kepsekUser?.name || "Kepala Sekolah"
        const kepsekNip = schoolSettings?.nipKepsek || kepsekUser?.nip || "-"
        const schoolName = schoolSettings?.namaSekolah || "SDN 2 Nangerang"
        const schoolAddress = schoolSettings?.alamatSekolah || "Kp. Peuntas Rt 08/03 Desa Nangerang Kec. Wanayasa Kab. Purwakarta 41174"
        const schoolKabupaten = (schoolSettings?.kabupaten || "Purwakarta").toUpperCase()
        const schoolKecamatan = schoolSettings?.kecamatan || "Wanayasa"

        // 2. Sort Logic dinamis: Kepala Sekolah -> Wali Kelas (Kelas 1..6) -> Guru Mapel -> lainnya (alfabetis)
        const teachers = teachersRaw.sort((a, b) => {
            const isKepsekA = a.role === "kepsek" || (schoolSettings?.kepalaSekolah && a.name.toLowerCase().includes(schoolSettings.kepalaSekolah.toLowerCase()))
            const isKepsekB = b.role === "kepsek" || (schoolSettings?.kepalaSekolah && b.name.toLowerCase().includes(schoolSettings.kepalaSekolah.toLowerCase()))
            if (isKepsekA && !isKepsekB) return -1
            if (!isKepsekA && isKepsekB) return 1

            const roleRank = (role: string) => (role === "guru" ? 1 : role === "guru_mapel" ? 2 : 3)
            const rankDiff = roleRank(a.role) - roleRank(b.role)
            if (rankDiff !== 0) return rankDiff

            if (a.role === "guru" && b.role === "guru") {
                const kelasDiff = (a.kelas ?? 99) - (b.kelas ?? 99)
                if (kelasDiff !== 0) return kelasDiff
            }

            return a.name.localeCompare(b.name, "id")
        })

        const getNipLabel = (t: { name: string, role: string, kelas: number | null, nip?: string | null }) => {
            if (t.nip) return t.nip
            if (t.role === 'kepsek') return kepsekNip
            if (t.role === 'guru' && t.kelas) {
                const wk = waliKelasList.find(w => w.kelas === t.kelas)
                return wk?.nip || "-"
            }
            return "-"
        }

        const workbook = new ExcelJS.Workbook()
        let fileName = "";

        // Helper: Load Logo dynamically from SchoolSettings (base64 data URL or public/ relative path) with static fallback
        const publicDir = path.resolve(process.cwd(), "public")
        const logoDir = path.join(publicDir, "logo")

        const resolveExcelExtension = (filePathOrMime: string): "png" | "jpeg" | "gif" | null => {
            const lower = filePathOrMime.toLowerCase()
            if (lower.endsWith(".png") || lower === "png" || lower === "image/png") return "png"
            if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower === "jpg" || lower === "jpeg" || lower === "image/jpeg" || lower === "image/jpg") return "jpeg"
            if (lower.endsWith(".gif") || lower === "gif" || lower === "image/gif") return "gif"
            return null
        }

        const loadLogoToWorkbook = (configuredUrl: string | null | undefined, fallbackPaths: string[]): number | null => {
            if (configuredUrl && typeof configuredUrl === "string") {
                const trimmed = configuredUrl.trim()
                // 1. Base64 data URL
                const dataMatch = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|gif));base64,([A-Za-z0-9+/=\s]+)$/i)
                if (dataMatch) {
                    const ext = resolveExcelExtension(dataMatch[1])
                    if (ext) {
                        const cleanBase64 = dataMatch[2].replace(/\s+/g, "")
                        return workbook.addImage({ base64: cleanBase64, extension: ext })
                    }
                }
                // 2. Relative path under public/
                if (trimmed.startsWith("/") && !trimmed.includes("..") && !trimmed.startsWith("//")) {
                    const rel = trimmed.replace(/^\/+/, "")
                    const resolved = path.resolve(publicDir, rel)
                    if (resolved.startsWith(publicDir + path.sep) && fs.existsSync(resolved)) {
                        const ext = resolveExcelExtension(resolved)
                        if (ext) {
                            return workbook.addImage({ filename: resolved, extension: ext })
                        }
                    }
                }
            }

            // 3. Fallback static files
            for (const fb of fallbackPaths) {
                if (fs.existsSync(fb)) {
                    const ext = resolveExcelExtension(fb)
                    if (ext) {
                        return workbook.addImage({ filename: fb, extension: ext })
                    }
                }
            }
            return null
        }

        let logoPemdaId: number | null = null
        let logoSekolahId: number | null = null

        try {
            logoPemdaId = loadLogoToWorkbook(schoolSettings?.logoPemdaUrl, [
                path.join(logoDir, "LOGO-KABUPATEN-PURWAKARTA.png"),
            ])
            logoSekolahId = loadLogoToWorkbook(schoolSettings?.logoSekolahUrl, [
                path.join(logoDir, "Logo SDN 2 Nangerang.png"),
                path.join(publicDir, "logo-sekolah.png"),
            ])
        } catch (e) {
            console.error("Failed to load logos:", e)
        }

        // Helper to add logos to Sheet
        const addLogosToSheet = (worksheet: ExcelJS.Worksheet, rightCol: number) => {
            // rightCol is 1-based total columns count (e.g. 8)
            // We want to place logo at right, so index is rightCol - 1 (e.g. 7)

            if (logoPemdaId !== null) {
                worksheet.addImage(logoPemdaId, {
                    tl: { col: 0.2, row: 0.2 }, // Offset slightly inside A1
                    ext: { width: 60, height: 75 },
                    editAs: 'oneCell' // Anchor to cell A1 but free size
                });
            }
            if (logoSekolahId !== null) {
                // Place in the last column area
                worksheet.addImage(logoSekolahId, {
                    // Adjust horizontal offset to move it more to the right
                    // rightCol is base 1, so index is rightCol-1.
                    // Using rightCol - 0.8 moves it closer to the right edge than -1.2
                    tl: { col: rightCol - 0.7, row: 0.2 },
                    ext: { width: 75, height: 75 },
                    editAs: 'oneCell'
                });
            }
        }

        // Helper to Create Daily Sheet (Pure UTC Date to avoid WIB/UTC 1-day shift)
        const STATUS_LABEL_MAP: Record<string, string> = {
            H: "",
            S: "Sakit",
            I: "Izin",
            DL: "Dinas Luar",
            C: "Cuti",
            A: "Alpha",
        }
        const createDailySheet = (
            dateObj: Date,
            attendanceMap: Map<string, { status: string; keterangan: string | null; waktuDatang: string | null; ttdDatang: string | null; waktuPulang: string | null; ttdPulang: string | null }>
        ) => {
            const formattedDate = dateObj.toLocaleDateString("id-ID", {
                weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
            })
            const sheetName = dateObj.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" })

            const worksheet = workbook.addWorksheet(sheetName, {
                pageSetup: {
                    orientation: 'landscape',
                    paperSize: 5, // Legal
                    fitToPage: true, // Force fit to page
                    fitToWidth: 1,
                    fitToHeight: 0, // Auto height
                    margins: {
                        left: 0.5, right: 0.5, top: 0.5, bottom: 0.5,
                        header: 0.3, footer: 0.3
                    }
                }
            })

            // Columns Setup - Adjusted for Legal Paper width (approx 14 inches printable?)
            // Increased widths to fill the space better
            worksheet.columns = [
                { width: 6 },  // No
                { width: 45 }, // Nama Guru (Wider)
                { width: 25 }, // NIP
                { width: 18 }, // Waktu Datang
                { width: 18 }, // Tanda Tangan
                { width: 18 }, // Waktu Pulang
                { width: 18 }, // Tanda Tangan
                { width: 15 }  // Ket
            ]

            // Title Rows
            const titles = [
                `PEMERINTAH KABUPATEN ${schoolKabupaten}`,
                "DINAS PENDIDIKAN",
                schoolName.toUpperCase(),
                `Alamat: ${schoolAddress}`,
                "",
                "DAFTAR HADIR GURU",
                `Tanggal: ${formattedDate}`,
                ""
            ]

            titles.forEach((title, index) => {
                const row = worksheet.addRow([title])
                worksheet.mergeCells(row.number, 1, row.number, 8)
                row.font = { bold: true, size: 12, name: 'Arial' }
                row.alignment = { horizontal: 'center', vertical: 'middle' }

                if (index === 2) { // SD NEGERI...
                    row.font = { bold: true, size: 14, name: 'Arial' }
                }
                if (index === 3) { // Alamat
                    row.font = { bold: false, size: 9, name: 'Arial', italic: true }
                    // Move border here
                    row.getCell(1).border = { bottom: { style: 'double' } }
                }
                if (index === 5 || index === 6) { // Title Body
                    row.font = { bold: true, size: 12, name: 'Times New Roman' }
                }
            })

            // Add Logos
            addLogosToSheet(worksheet, 8); // Rightmost is col 8

            // Header Data
            const headerRow = worksheet.addRow(["No", "Nama Guru", "NIP", "Waktu Datang", "Tanda Tangan", "Waktu Pulang", "Tanda Tangan", "Ket"])
            headerRow.font = { bold: true, size: 12, name: 'Times New Roman' }
            headerRow.alignment = { horizontal: 'center', vertical: 'middle' }
            headerRow.eachCell((cell) => {
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FFE0E0E0' }
                }
                cell.border = {
                    top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' }
                }
            })

            // Data Rows
            const dateStr = formatUTCDateString(dateObj)
            teachers.forEach((teacher, idx) => {
                const att = attendanceMap.get(`${teacher.id}_${dateStr}`)

                const statusNote = att?.status && att.status !== "H" ? (STATUS_LABEL_MAP[att.status] || att.status) : ""
                const ketCombined = [statusNote, att?.keterangan].filter(Boolean).join(" - ")
                const row = worksheet.addRow([
                    idx + 1,
                    sanitizeExcelCell(teacher.name),
                    sanitizeExcelCell(getNipLabel(teacher)),
                    sanitizeExcelCell(att?.waktuDatang || ""),
                    att?.ttdDatang ? "✓" : "",
                    sanitizeExcelCell(att?.waktuPulang || ""),
                    att?.ttdPulang ? "✓" : "",
                    sanitizeExcelCell(ketCombined)
                ])

                row.height = 25 // Increase row height for spacing
                row.font = { size: 12, name: 'Times New Roman' }

                row.eachCell((cell, colNumber) => {
                    cell.border = {
                        top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' }
                    }
                    if (colNumber !== 2) { // Center all except Name
                        cell.alignment = { horizontal: 'center', vertical: 'middle' }
                    } else {
                        cell.alignment = { horizontal: 'left', vertical: 'middle' }
                    }
                })
            })

            // Signer
            worksheet.addRow([])
            worksheet.addRow([])

            const sheetDateStr = dateObj.toLocaleDateString("id-ID", { month: "long", year: "numeric", timeZone: "UTC" })
            const dateRow = worksheet.addRow(["", "", "", "", "", `${schoolKecamatan}, ${sheetDateStr}`])
            worksheet.mergeCells(dateRow.number, 6, dateRow.number, 8)
            dateRow.getCell(6).alignment = { horizontal: 'center' }
            dateRow.getCell(6).font = { name: 'Times New Roman', size: 12 }

            const titleRow = worksheet.addRow(["", "", "", "", "", `Kepala ${schoolSettings?.namaSekolah || "Sekolah"}`])
            worksheet.mergeCells(titleRow.number, 6, titleRow.number, 8)
            titleRow.getCell(6).alignment = { horizontal: 'center' }
            titleRow.getCell(6).font = { name: 'Times New Roman', size: 12 }

            worksheet.addRow([])
            worksheet.addRow([])
            worksheet.addRow([])

            const nameRow = worksheet.addRow(["", "", "", "", "", kepsekName])
            worksheet.mergeCells(nameRow.number, 6, nameRow.number, 8)
            nameRow.getCell(6).alignment = { horizontal: 'center' }
            nameRow.getCell(6).font = { bold: true, underline: true, name: 'Times New Roman', size: 12 }

            const formattedNip = kepsekNip && kepsekNip !== "-" ? (kepsekNip.startsWith("NIP") ? kepsekNip : `NIP. ${kepsekNip}`) : "NIP. -"
            const nipRow = worksheet.addRow(["", "", "", "", "", formattedNip])
            worksheet.mergeCells(nipRow.number, 6, nipRow.number, 8)
            nipRow.getCell(6).alignment = { horizontal: 'center' }
            nipRow.getCell(6).font = { name: 'Times New Roman', size: 12 }
        }


        if (type === "daily" && tanggal) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(String(tanggal))) {
                return NextResponse.json({ error: "Format tanggal harus YYYY-MM-DD" }, { status: 400 })
            }
            const selectedDate = parseToUTCMidnight(tanggal)
            const year = selectedDate.getUTCFullYear()
            const month = selectedDate.getUTCMonth()

            const startDate = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0))
            const queryEndDate = new Date(selectedDate.getTime() + 24 * 60 * 60 * 1000 - 1)

            const attendance = await prisma.absensiGuru.findMany({
                where: {
                    tanggal: { gte: startDate, lte: queryEndDate }
                },
                select: {
                    userId: true,
                    tanggal: true,
                    status: true,
                    keterangan: true,
                    waktuDatang: true,
                    ttdDatang: true,
                    waktuPulang: true,
                    ttdPulang: true,
                }
            })

            const attendanceMap = new Map<string, { status: string; keterangan: string | null; waktuDatang: string | null; ttdDatang: string | null; waktuPulang: string | null; ttdPulang: string | null }>()
            for (const a of attendance) {
                attendanceMap.set(`${a.userId}_${formatUTCDateString(a.tanggal)}`, a)
            }

            let createdSheets = 0
            const current = new Date(startDate)
            while (current <= selectedDate) {
                const day = current.getUTCDay()
                const dateStr = formatUTCDateString(current)
                const isHoliday = holidaySet.has(dateStr)

                if (day !== 0 && day !== 6 && !isHoliday) { // Skip Sunday & Saturday AND Holidays
                    createDailySheet(new Date(current), attendanceMap)
                    createdSheets++
                }
                current.setUTCDate(current.getUTCDate() + 1)
            }
            // Guard against corrupt 0-sheet workbook if start of month was all weekends/holidays
            if (createdSheets === 0) {
                createDailySheet(selectedDate, attendanceMap)
            }

            fileName = `${sanitizeFilename(`absensi-harian-${tanggal}`, "absensi-harian")}.xlsx`

        } else if (type === "monthly" && bulan) {
            const [year, month] = String(bulan).split("-").map(Number)
            if (Number.isNaN(year) || Number.isNaN(month) || month < 1 || month > 12) {
                return NextResponse.json({ error: "Format bulan harus YYYY-MM" }, { status: 400 })
            }
            const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0))
            const endDate = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999))
            const daysInMonth = endDate.getUTCDate()

            const attendance = await prisma.absensiGuru.findMany({
                where: { tanggal: { gte: startDate, lte: endDate } },
                select: { userId: true, tanggal: true, status: true, waktuDatang: true, ttdDatang: true }
            })
            const monthlyAttendanceMap = new Map<string, string>()
            for (const a of attendance) {
                const key = `${a.userId}_${formatUTCDateString(a.tanggal)}`
                if (a.status && a.status !== "H") {
                    monthlyAttendanceMap.set(key, a.status)
                } else if (a.status === "H" || a.ttdDatang || a.waktuDatang) {
                    monthlyAttendanceMap.set(key, "✓")
                }
            }
            const monthName = startDate.toLocaleDateString("id-ID", { month: "long", year: "numeric", timeZone: "UTC" })
            fileName = `${sanitizeFilename(`absensi-bulanan-${bulan}`, "absensi-bulanan")}.xlsx`

            const worksheet = workbook.addWorksheet("Rekap Bulanan", {
                pageSetup: {
                    orientation: 'landscape',
                    paperSize: 5,
                    fitToPage: true,
                    fitToWidth: 1,
                    fitToHeight: 0,
                    margins: {
                        left: 0.5, right: 0.5, top: 0.5, bottom: 0.5,
                        header: 0.3, footer: 0.3
                    }
                }
            })

            // Columns Setup
            const cols = [{ width: 5 }, { width: 35 }]
            for (let d = 0; d < daysInMonth; d++) cols.push({ width: 4 })
            cols.push({ width: 10 })
            worksheet.columns = cols

            const totalCols = cols.length

            // Title Rows
            const titles = [
                `PEMERINTAH KABUPATEN ${schoolKabupaten}`,
                "DINAS PENDIDIKAN",
                schoolName.toUpperCase(),
                `Alamat: ${schoolAddress}`,
                "",
                "REKAP KEHADIRAN GURU",
                `Bulan: ${monthName}`,
                ""
            ]

            titles.forEach((title, index) => {
                const row = worksheet.addRow([title])
                worksheet.mergeCells(row.number, 1, row.number, totalCols)
                row.font = { bold: true, size: 12, name: 'Arial' }
                row.alignment = { horizontal: 'center', vertical: 'middle' }

                if (index === 2) {
                    row.font = { bold: true, size: 14, name: 'Arial' }
                }
                if (index === 3) {
                    row.font = { bold: false, size: 9, name: 'Arial', italic: true }
                    row.getCell(1).border = { bottom: { style: 'double' } }
                }
                if (index === 5 || index === 6) {
                    row.font = { bold: true, size: 11, name: 'Arial' }
                }
            })

            // Add Logos
            addLogosToSheet(worksheet, totalCols);

            // Header Data
            const headerVals = ["No", "Nama Guru"]
            for (let d = 1; d <= daysInMonth; d++) headerVals.push(d.toString())
            headerVals.push("Jumlah")

            const headerRow = worksheet.addRow(headerVals)
            headerRow.font = { bold: true }
            headerRow.alignment = { horizontal: 'center', vertical: 'middle' }
            headerRow.eachCell((cell, colNumber) => {
                let isHoliday = false
                if (colNumber > 2 && colNumber <= daysInMonth + 2) {
                    const day = colNumber - 2
                    // Use manual string construction to avoid timezone shifts from toISOString()
                    const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
                    const dateObj = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0))
                    const isWeekend = dateObj.getUTCDay() === 0 || dateObj.getUTCDay() === 6
                    isHoliday = isWeekend || holidaySet.has(dateStr)
                }

                if (isHoliday) {
                    cell.fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: 'FFD99694' } // Red, Accent 2, Lighter 40%
                    }
                    cell.font = {
                        bold: true,
                        color: { argb: 'FF000000' } // Black
                    }
                } else {
                    cell.fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: 'FFE0E0E0' } // Gray
                    }
                }
                cell.border = {
                    top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' }
                }
            })

            // Teachers Data
            teachers.forEach((teacher, idx) => {
                const rowVals: (string | number)[] = [idx + 1, sanitizeExcelCell(teacher.name)]
                let hadirCount = 0
                for (let d = 1; d <= daysInMonth; d++) {
                    const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`
                    const mark = monthlyAttendanceMap.get(`${teacher.id}_${dateStr}`)
                    if (mark === "✓") {
                        rowVals.push("✓")
                        hadirCount++
                    } else if (mark) {
                        rowVals.push(mark)
                    } else {
                        rowVals.push("")
                    }
                }
                rowVals.push(hadirCount)
                const row = worksheet.addRow(rowVals)
                row.eachCell((cell, colNumber) => {
                    cell.border = {
                        top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' }
                    }

                    if (colNumber > 2 && colNumber <= daysInMonth + 2) {
                        const day = colNumber - 2
                        const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
                        const dateObj = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0))
                        const isWeekend = dateObj.getUTCDay() === 0 || dateObj.getUTCDay() === 6
                        const isHoliday = isWeekend || holidaySet.has(dateStr)

                        if (isHoliday) {
                            cell.fill = {
                                type: 'pattern',
                                pattern: 'solid',
                                fgColor: { argb: 'FFD99694' } // Red, Accent 2, Lighter 40%
                            }
                            // Ensure text is black for readability if there's content
                            if (cell.value) {
                                cell.font = { color: { argb: 'FF000000' } }
                            }
                        }
                    }

                    if (colNumber !== 2) {
                        cell.alignment = { horizontal: 'center' }
                    } else {
                        cell.alignment = { horizontal: 'left' }
                    }
                })
            })

            // Signer for Monthly
            worksheet.addRow([])
            worksheet.addRow([])

            // Calculate signer position (right aligned)
            const signerWidth = 7 // spans
            const signerEndCol = totalCols - 1
            const signerStartCol = Math.max(1, signerEndCol - signerWidth + 1)

            const footerDateStr = startDate.toLocaleDateString("id-ID", { month: "long", year: "numeric", timeZone: "UTC" })
            const dateRow = worksheet.addRow(new Array(totalCols).fill(""))
            dateRow.getCell(signerStartCol).value = `${schoolKecamatan}, ${footerDateStr}`
            worksheet.mergeCells(dateRow.number, signerStartCol, dateRow.number, signerEndCol)
            dateRow.getCell(signerStartCol).alignment = { horizontal: 'center' }
            dateRow.getCell(signerStartCol).font = { name: 'Times New Roman', size: 12 }

            const titleRow = worksheet.addRow(new Array(totalCols).fill(""))
            titleRow.getCell(signerStartCol).value = `Kepala ${schoolName}`
            worksheet.mergeCells(titleRow.number, signerStartCol, titleRow.number, signerEndCol)
            titleRow.getCell(signerStartCol).alignment = { horizontal: 'center' }
            titleRow.getCell(signerStartCol).font = { name: 'Times New Roman', size: 12 }

            worksheet.addRow([])
            worksheet.addRow([])
            worksheet.addRow([])

            const nameRow = worksheet.addRow(new Array(totalCols).fill(""))
            nameRow.getCell(signerStartCol).value = kepsekName
            worksheet.mergeCells(nameRow.number, signerStartCol, nameRow.number, signerEndCol)
            nameRow.getCell(signerStartCol).alignment = { horizontal: 'center' }
            nameRow.getCell(signerStartCol).font = { bold: true, underline: true, name: 'Times New Roman', size: 12 }

            const formattedMonthlyNip = kepsekNip && kepsekNip !== "-" ? (/^NIP\.?/i.test(kepsekNip) ? kepsekNip : `NIP. ${kepsekNip}`) : "NIP. -"
            const nipRow = worksheet.addRow(new Array(totalCols).fill(""))
            nipRow.getCell(signerStartCol).value = formattedMonthlyNip
            worksheet.mergeCells(nipRow.number, signerStartCol, nipRow.number, signerEndCol)
            nipRow.getCell(signerStartCol).alignment = { horizontal: 'center' }
            nipRow.getCell(signerStartCol).font = { name: 'Times New Roman', size: 12 }

        } else {
            return NextResponse.json({ error: "Invalid parameters" }, { status: 400 })
        }

        const buffer = await workbook.xlsx.writeBuffer()

        return new NextResponse(buffer, {
            headers: {
                "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "Content-Disposition": `attachment; filename="${fileName}"`
            }
        })

    } catch (error) {
        console.error("Error exporting:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
