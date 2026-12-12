import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { sanitizeFilename, sanitizeExcelCell, hasActiveSession } from "@/lib/security"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import ExcelJS from "exceljs"

export const dynamic = "force-dynamic"

const ACADEMIC_YEAR_REGEX = /^\d{4}\/\d{4}$/
const DEFAULT_TAHUN_AJARAN = "2026/2027"

function formatNip(raw?: string | null): string {
    const trimmed = (raw || "").trim()
    if (!trimmed || trimmed === "-") return "NIP. -"
    return /^NIP\.?/i.test(trimmed) ? trimmed : `NIP. ${trimmed}`
}

export async function GET(request: NextRequest) {
    const session = await getServerSession(authOptions)
    if (!hasActiveSession(session)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const kelasParam = searchParams.get("kelas")
    const semesterParam = searchParams.get("semester") || "1"
    const tahunAjaranParam = searchParams.get("tahunAjaran")

    if (!kelasParam) return NextResponse.json({ error: "Kelas is required" }, { status: 400 })
    const kelasNum = parseInt(kelasParam, 10)
    const semesterNum = parseInt(semesterParam, 10)
    if (Number.isNaN(kelasNum) || kelasNum < 1 || kelasNum > 6) {
        return NextResponse.json({ error: "Kelas harus berupa angka 1-6" }, { status: 400 })
    }
    if (semesterNum !== 1 && semesterNum !== 2) {
        return NextResponse.json({ error: "Semester harus 1 atau 2" }, { status: 400 })
    }
    if (tahunAjaranParam && !ACADEMIC_YEAR_REGEX.test(tahunAjaranParam.trim())) {
        return NextResponse.json(
            { error: "Format tahunAjaran tidak valid (gunakan YYYY/YYYY)" },
            { status: 400 }
        )
    }

    const kelas = String(kelasNum)
    const semester = String(semesterNum)

    try {
        const [schoolSettings, waliKelas] = await Promise.all([
            prisma.schoolSettings.findFirst(),
            prisma.waliKelas.findUnique({ where: { kelas: kelasNum } }).catch(() => null),
        ])

        const tahunAjaran =
            tahunAjaranParam?.trim() ||
            (schoolSettings?.tahunAjaran && ACADEMIC_YEAR_REGEX.test(schoolSettings.tahunAjaran)
                ? schoolSettings.tahunAjaran
                : DEFAULT_TAHUN_AJARAN)

        const schedule = await prisma.jadwalPelajaran.findMany({
            where: {
                kelas: kelasNum,
                tahunAjaran,
                semester: semesterNum,
            },
            orderBy: [{ hari: "asc" }, { jamKe: "asc" }],
        })

        const schoolKabupaten = (schoolSettings?.kabupaten || "Purwakarta").toUpperCase()
        const schoolKecamatan = schoolSettings?.kecamatan || schoolSettings?.kabupaten || "Wanayasa"
        const schoolName = (schoolSettings?.namaSekolah || "SDN 2 Nangerang").toUpperCase()
        const schoolAddress =
            schoolSettings?.alamatSekolah ||
            "Kp. Peuntas Rt 08/03 Desa Nangerang Kec. Wanayasa Kab. Purwakarta 41174"

        const wb = new ExcelJS.Workbook()
        const ws = wb.addWorksheet(`Jadwal Kelas ${kelas} Sem ${semester}`, {
            pageSetup: {
                orientation: "landscape",
                paperSize: 9,
                fitToPage: true,
                fitToWidth: 1,
                fitToHeight: 1,
            },
        })

        // Formal Kop Sekolah (Rows 1-5)
        ws.mergeCells("A1:G1")
        const titleRow = ws.getCell("A1")
        titleRow.value = `PEMERINTAH KABUPATEN ${schoolKabupaten}`
        titleRow.alignment = { vertical: "middle", horizontal: "center" }
        titleRow.font = { name: "Arial", size: 12, bold: true }

        ws.mergeCells("A2:G2")
        const subTitleRow = ws.getCell("A2")
        subTitleRow.value = "DINAS PENDIDIKAN"
        subTitleRow.alignment = { vertical: "middle", horizontal: "center" }
        subTitleRow.font = { name: "Arial", size: 12, bold: true }

        ws.mergeCells("A3:G3")
        const schoolRow = ws.getCell("A3")
        schoolRow.value = schoolName
        schoolRow.alignment = { vertical: "middle", horizontal: "center" }
        schoolRow.font = { name: "Arial", size: 14, bold: true }

        ws.mergeCells("A4:G4")
        const addressRow = ws.getCell("A4")
        addressRow.value = `Alamat: ${schoolAddress}`
        addressRow.alignment = { vertical: "middle", horizontal: "center" }
        addressRow.font = { name: "Arial", size: 9, italic: true }

        ws.mergeCells("A5:G5")
        const separator = ws.getCell("A5")
        separator.border = { bottom: { style: "double" } }

        // Title & Academic Year Header (Rows 7-8)
        ws.mergeCells("A7:G7")
        const scheduleTitle = ws.getCell("A7")
        scheduleTitle.value = `JADWAL PELAJARAN KELAS ${kelas} (SEMESTER ${semester})`
        scheduleTitle.alignment = { vertical: "middle", horizontal: "center" }
        scheduleTitle.font = { name: "Arial", size: 12, bold: true }

        ws.mergeCells("A8:G8")
        const yearSubtitle = ws.getCell("A8")
        yearSubtitle.value = `Tahun Pelajaran ${tahunAjaran}`
        yearSubtitle.alignment = { vertical: "middle", horizontal: "center" }
        yearSubtitle.font = { name: "Arial", size: 10, bold: true }

        const HEADER_ROW = 10

        // Setup Columns
        ws.getColumn("A").width = 6   // No
        ws.getColumn("B").width = 16  // Waktu
        ws.getColumn("C").width = 21  // Senin
        ws.getColumn("D").width = 21  // Selasa
        ws.getColumn("E").width = 21  // Rabu
        ws.getColumn("F").width = 21  // Kamis
        ws.getColumn("G").width = 21  // Jumat

        // Header Row
        const headerRow = ws.getRow(HEADER_ROW)
        headerRow.values = ["NO", "WAKTU", "SENIN", "SELASA", "RABU", "KAMIS", "JUMAT"]
        headerRow.height = 24

        const headerStyle: Partial<ExcelJS.Style> = {
            font: { name: "Arial", bold: true, size: 10 },
            alignment: { vertical: "middle", horizontal: "center" },
            fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEEEEE" } },
            border: {
                top: { style: "thin" },
                left: { style: "thin" },
                bottom: { style: "thin" },
                right: { style: "thin" },
            },
        }

        headerRow.eachCell((cell) => {
            cell.style = headerStyle
        })

        // Defined PRESET_TIMES to match frontend
        const PRESET_TIMES = [
            { jam: 0, waktu: "06.25 - 07.00" },
            { jam: 1, waktu: "07.00 - 07.35" },
            { jam: 2, waktu: "07.35 - 08.10" },
            { jam: 3, waktu: "08.10 - 08.45" },
            { jam: 4, waktu: "08.45 - 09.20" },
            // Istirahat handled separately
            { jam: 5, waktu: "09.40 - 10.15" },
            { jam: 6, waktu: "10.15 - 10.50" },
            { jam: 7, waktu: "10.50 - 11.25" },
            { jam: 8, waktu: "11.25 - 12.00" },
            { jam: 9, waktu: "12.00 - 12.35" },
        ]

        const findItem = (day: string, jam: number) =>
            schedule.find((s) => s.hari === day && s.jamKe === jam)

        for (const preset of PRESET_TIMES) {
            if (preset.jam === 5) {
                const breakRow = ws.addRow(["", "09.20 - 09.40", "ISTIRAHAT", "", "", "", ""])
                ws.mergeCells(`C${breakRow.number}:G${breakRow.number}`)
                breakRow.height = 22
                breakRow.eachCell((cell) => {
                    cell.style = {
                        fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFDDDDDD" } },
                        font: { name: "Arial", bold: true, size: 10 },
                        alignment: { horizontal: "center", vertical: "middle" },
                        border: {
                            top: { style: "thin" },
                            left: { style: "thin" },
                            bottom: { style: "thin" },
                            right: { style: "thin" },
                        },
                    }
                })
            }

            const sen = findItem("Senin", preset.jam)
            const sel = findItem("Selasa", preset.jam)
            const rab = findItem("Rabu", preset.jam)
            const kam = findItem("Kamis", preset.jam)
            const jum = findItem("Jumat", preset.jam)

            const timeDisplay =
                sen?.waktu || sel?.waktu || rab?.waktu || kam?.waktu || jum?.waktu || preset.waktu

            const fmtSlot = (item: { mapel: string; guru: string | null } | undefined) => {
                if (!item) return ""
                const raw = item.guru ? `${item.mapel}\n(${item.guru})` : item.mapel
                return sanitizeExcelCell(raw)
            }

            const row = ws.addRow([
                preset.jam === 0 ? "" : preset.jam,
                sanitizeExcelCell(timeDisplay),
                fmtSlot(sen),
                fmtSlot(sel),
                fmtSlot(rab),
                fmtSlot(kam),
                fmtSlot(jum),
            ])

            row.eachCell((cell, colNumber) => {
                cell.border = {
                    top: { style: "thin" },
                    left: { style: "thin" },
                    bottom: { style: "thin" },
                    right: { style: "thin" },
                }
                cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true }
                cell.font = { name: "Arial", size: 9 }

                if (colNumber >= 3 && colNumber <= 7 && cell.value) {
                    const text = cell.value.toString().split("\n")[0]
                    const fill = getSubjectFill(text)

                    cell.fill = {
                        type: "pattern",
                        pattern: "solid",
                        fgColor: { argb: fill.argb },
                    }
                    cell.font = {
                        name: "Arial",
                        size: 9,
                        bold: true,
                        color: { argb: fill.text },
                    }
                }
            })
            row.height = 30
        }

        // Formal Blok TTD Kepala Sekolah & Wali Kelas
        ws.addRow([])
        const todayStr = new Date().toLocaleDateString("id-ID", {
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "Asia/Jakarta",
        })

        const sigRow1 = ws.addRow(["", "", "", "", "", "", ""])
        ws.mergeCells(`A${sigRow1.number}:C${sigRow1.number}`)
        ws.mergeCells(`E${sigRow1.number}:G${sigRow1.number}`)
        sigRow1.getCell("A").value = "Mengetahui,"
        sigRow1.getCell("A").alignment = { horizontal: "center", vertical: "middle" }
        sigRow1.getCell("A").font = { name: "Arial", size: 10 }
        sigRow1.getCell("E").value = `${schoolKecamatan}, ${todayStr}`
        sigRow1.getCell("E").alignment = { horizontal: "center", vertical: "middle" }
        sigRow1.getCell("E").font = { name: "Arial", size: 10 }

        const sigRow2 = ws.addRow(["", "", "", "", "", "", ""])
        ws.mergeCells(`A${sigRow2.number}:C${sigRow2.number}`)
        ws.mergeCells(`E${sigRow2.number}:G${sigRow2.number}`)
        sigRow2.getCell("A").value = "Kepala Sekolah"
        sigRow2.getCell("A").alignment = { horizontal: "center", vertical: "middle" }
        sigRow2.getCell("A").font = { name: "Arial", size: 10, bold: true }
        sigRow2.getCell("E").value = `Wali Kelas ${kelas}`
        sigRow2.getCell("E").alignment = { horizontal: "center", vertical: "middle" }
        sigRow2.getCell("E").font = { name: "Arial", size: 10, bold: true }

        ws.addRow([])
        ws.addRow([])
        ws.addRow([])

        const sigNameRow = ws.addRow(["", "", "", "", "", "", ""])
        ws.mergeCells(`A${sigNameRow.number}:C${sigNameRow.number}`)
        ws.mergeCells(`E${sigNameRow.number}:G${sigNameRow.number}`)
        sigNameRow.getCell("A").value = sanitizeExcelCell(
            schoolSettings?.kepalaSekolah || "........................................"
        )
        sigNameRow.getCell("A").alignment = { horizontal: "center", vertical: "middle" }
        sigNameRow.getCell("A").font = { name: "Arial", size: 10, bold: true, underline: true }
        sigNameRow.getCell("E").value = sanitizeExcelCell(
            waliKelas?.nama || "........................................"
        )
        sigNameRow.getCell("E").alignment = { horizontal: "center", vertical: "middle" }
        sigNameRow.getCell("E").font = { name: "Arial", size: 10, bold: true, underline: true }

        const sigNipRow = ws.addRow(["", "", "", "", "", "", ""])
        ws.mergeCells(`A${sigNipRow.number}:C${sigNipRow.number}`)
        ws.mergeCells(`E${sigNipRow.number}:G${sigNipRow.number}`)
        sigNipRow.getCell("A").value = sanitizeExcelCell(formatNip(schoolSettings?.nipKepsek))
        sigNipRow.getCell("A").alignment = { horizontal: "center", vertical: "middle" }
        sigNipRow.getCell("A").font = { name: "Arial", size: 9 }
        sigNipRow.getCell("E").value = sanitizeExcelCell(formatNip(waliKelas?.nip))
        sigNipRow.getCell("E").alignment = { horizontal: "center", vertical: "middle" }
        sigNipRow.getCell("E").font = { name: "Arial", size: 9 }

        function getSubjectFill(mapel: string) {
            const m = mapel.toLowerCase()
            if (m.includes("upacara")) return { argb: "FF4B5563", text: "FFFFFFFF" }
            if (m.includes("indonesia")) return { argb: "FF2563EB", text: "FFFFFFFF" }
            if (m.includes("ipas")) return { argb: "FF059669", text: "FFFFFFFF" }
            if (m.includes("mtk") || m.includes("matematika")) return { argb: "FFDC2626", text: "FFFFFFFF" }
            if (m.includes("pancasila")) return { argb: "FFF59E0B", text: "FF000000" }
            if (m.includes("seni") || m.includes("sbdp")) return { argb: "FFDB2777", text: "FFFFFFFF" }
            if (m.includes("sunda")) return { argb: "FF0891B2", text: "FFFFFFFF" }
            if (m.includes("pai")) return { argb: "FF16A34A", text: "FFFFFFFF" }
            if (m.includes("pjok") || m.includes("penjas") || m.includes("senam"))
                return { argb: "FFF97316", text: "FFFFFFFF" }
            if (m.includes("inggris")) return { argb: "FF4F46E5", text: "FFFFFFFF" }
            if (m.includes("p5")) return { argb: "FF65A30D", text: "FFFFFFFF" }
            if (m.includes("kaulinan")) return { argb: "FFCA8A04", text: "FFFFFFFF" }
            if (m.includes("koding")) return { argb: "FF7C3AED", text: "FFFFFFFF" }
            if (m.includes("literasi")) return { argb: "FF0284C7", text: "FFFFFFFF" }
            return { argb: "FFFFFFFF", text: "FF000000" }
        }

        const buffer = await wb.xlsx.writeBuffer()

        const safeYear = tahunAjaran.replace(/\//g, "-")
        const safeFileName = sanitizeFilename(
            `Jadwal_Kelas_${kelas}_${safeYear}_Sem_${semester}`,
            "Jadwal_Kelas"
        )
        return new NextResponse(buffer, {
            headers: {
                "Content-Type":
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "Content-Disposition": `attachment; filename="${safeFileName}.xlsx"`,
            },
        })
    } catch (error) {
        console.error("Error export jadwal:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
