import { describe, it, expect } from "vitest"
import { getMonthRange, isHoliday, isWeekend, getSchoolDays } from "@/lib/schoolCalendar"
import { getDefaultAcademicYear } from "@/lib/academicYear"
import { formatUTCDateString } from "@/lib/dateUtils"
import { sanitizeExcelCell } from "@/lib/security"

describe("Sprint 2 Timezone WIB/UTC & Export Sanitization", () => {
    it("produces full UTC month bounds including the last day of the month (no WIB clipping)", () => {
        // October 2026 has 31 days (month index 9)
        const oct = getMonthRange(9, 2026)
        expect(oct.start.toISOString()).toBe("2026-10-01T00:00:00.000Z")
        expect(oct.end.toISOString()).toBe("2026-10-31T23:59:59.999Z")

        // February 2028 (leap year) has 29 days (month index 1)
        const febLeap = getMonthRange(1, 2028)
        expect(febLeap.start.toISOString()).toBe("2028-02-01T00:00:00.000Z")
        expect(febLeap.end.toISOString()).toBe("2028-02-29T23:59:59.999Z")
    })

    it("detects Indonesian holidays and weekends using pure UTC without 1-day shift", () => {
        const aug17_2026 = new Date(Date.UTC(2026, 7, 17, 0, 0, 0, 0)) // Monday, Independence Day
        expect(formatUTCDateString(aug17_2026)).toBe("2026-08-17")
        expect(isWeekend(aug17_2026)).toBe(false)
        expect(isHoliday(aug17_2026, "2026/2027")).toBe(true)

        const satOct3 = new Date(Date.UTC(2026, 9, 3, 0, 0, 0, 0))
        expect(isWeekend(satOct3)).toBe(true)

        // Oct 1-5, 2026: Thu(1), Fri(2), Sat(3 - off), Sun(4 - off), Mon(5) => 3 school days
        const days = getSchoolDays(
            new Date(Date.UTC(2026, 9, 1, 0, 0, 0, 0)),
            new Date(Date.UTC(2026, 9, 5, 23, 59, 59, 999)),
            "2026/2027"
        )
        expect(days.map(formatUTCDateString)).toEqual(["2026-10-01", "2026-10-02", "2026-10-05"])
    })

    it("computes default academic year strictly in WIB (Asia/Jakarta) across midnight boundary", () => {
        // 2026-06-30 16:30 UTC = 2026-06-30 23:30 WIB => still Semester 2 of 2025/2026
        expect(getDefaultAcademicYear(new Date("2026-06-30T16:30:00.000Z"))).toBe("2025/2026")
        // 2026-06-30 17:30 UTC = 2026-07-01 00:30 WIB => new academic year 2026/2027!
        expect(getDefaultAcademicYear(new Date("2026-06-30T17:30:00.000Z"))).toBe("2026/2027")
    })

    it("neutralizes Excel formula injection characters without altering normal text", () => {
        expect(sanitizeExcelCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0")
        expect(sanitizeExcelCell("+SUM(1,2)")).toBe("'+SUM(1,2)")
        expect(sanitizeExcelCell("-2+3")).toBe("'-2+3")
        expect(sanitizeExcelCell("@SUM(A1:A10)")).toBe("'@SUM(A1:A10)")
        expect(sanitizeExcelCell("Meja Siswa Kelas 5")).toBe("Meja Siswa Kelas 5")
        expect(sanitizeExcelCell(null)).toBe("")
    })
})
