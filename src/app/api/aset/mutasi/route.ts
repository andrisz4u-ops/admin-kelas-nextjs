import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { hasActiveSession } from "@/lib/security"
import { parseToUTCMidnight } from "@/lib/dateUtils"
import { logActivity, extractRequestIp } from "@/lib/activityLog"
import { computeAssetDepreciation } from "@/lib/assetDepreciation"

const VALID_JENIS = new Set(["MUTASI_LOKASI", "UBAH_KONDISI", "PEMELIHARAAN", "PENGHAPUSAN"])
const VALID_KONDISI = new Set(["Baik", "Rusak Ringan", "Rusak Berat"])

const JENIS_LABEL: Record<string, string> = {
    MUTASI_LOKASI: "Mutasi Lokasi",
    UBAH_KONDISI: "Perubahan Kondisi",
    PEMELIHARAAN: "Pemeliharaan",
    PENGHAPUSAN: "Berita Acara Penghapusan",
}

class MutasiHttpError extends Error {
    status: number
    constructor(status: number, message: string) {
        super(message)
        this.status = status
    }
}

function isOwnClassLocation(lokasi: string | null | undefined, userKelas: number | null | undefined): boolean {
    if (!userKelas || !lokasi) return false
    const norm = lokasi.trim().toLowerCase().replace(/\s+/g, " ")
    return norm === `kelas ${userKelas}` || norm === `ruang kelas ${userKelas}`
}

// GET - List riwayat mutasi aset (optional ?asetId=)
export async function GET(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role === "guru_mapel") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const { searchParams } = new URL(request.url)
        const asetId = searchParams.get("asetId")?.trim() || undefined
        const jenis = searchParams.get("jenis")?.trim().toUpperCase() || undefined

        const where: Prisma.MutasiAsetWhereInput = {}
        if (asetId) where.asetId = asetId
        if (jenis && VALID_JENIS.has(jenis)) where.jenis = jenis

        const mutasiList = await prisma.mutasiAset.findMany({
            where,
            orderBy: [{ tanggal: "desc" }, { createdAt: "desc" }],
            include: {
                aset: {
                    select: {
                        id: true,
                        namaAset: true,
                        kodeBarang: true,
                        kib: true,
                    },
                },
            },
        })

        return NextResponse.json(mutasiList)
    } catch (error) {
        console.error("Error fetching mutasi aset:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}

// POST - Record mutasi/pemeliharaan/penghapusan aset atomically
export async function POST(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        if (session.user.role === "guru_mapel") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        if (session.user.role !== "admin" && session.user.role !== "guru") {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }

        const body = await request.json()
        const {
            asetId,
            jenis,
            tanggal,
            lokasiBaru,
            kondisiBaru,
            nomorBeritaAcara,
            keterangan,
        } = body

        const cleanAsetId = typeof asetId === "string" ? asetId.trim() : ""
        if (!cleanAsetId) {
            return NextResponse.json({ error: "asetId wajib diisi" }, { status: 400 })
        }

        const cleanJenis = typeof jenis === "string" ? jenis.trim().toUpperCase() : ""
        if (!VALID_JENIS.has(cleanJenis)) {
            return NextResponse.json(
                { error: "Jenis mutasi harus MUTASI_LOKASI, UBAH_KONDISI, PEMELIHARAAN, atau PENGHAPUSAN" },
                { status: 400 }
            )
        }

        if (cleanJenis === "PENGHAPUSAN" && session.user.role !== "admin") {
            return NextResponse.json(
                { error: "Hanya admin yang dapat menerbitkan Berita Acara Penghapusan aset" },
                { status: 403 }
            )
        }

        const cleanLokasiBaru = typeof lokasiBaru === "string" ? lokasiBaru.trim().slice(0, 150) : ""
        const cleanKondisiBaru = typeof kondisiBaru === "string" ? kondisiBaru.trim() : ""
        const cleanNomorBA = typeof nomorBeritaAcara === "string" ? nomorBeritaAcara.trim().slice(0, 150) : ""
        const cleanKeterangan = typeof keterangan === "string" ? keterangan.trim().slice(0, 500) : ""

        if (cleanJenis === "PENGHAPUSAN" && !cleanNomorBA) {
            return NextResponse.json(
                { error: "Nomor Berita Acara wajib diisi untuk penghapusan aset" },
                { status: 400 }
            )
        }

        if (cleanJenis === "MUTASI_LOKASI" && !cleanLokasiBaru) {
            return NextResponse.json(
                { error: "Lokasi baru wajib diisi untuk mutasi lokasi" },
                { status: 400 }
            )
        }

        if (cleanJenis === "UBAH_KONDISI" && !VALID_KONDISI.has(cleanKondisiBaru)) {
            return NextResponse.json(
                { error: "Kondisi baru harus Baik, Rusak Ringan, atau Rusak Berat" },
                { status: 400 }
            )
        }

        let parsedTanggal: Date
        if (tanggal !== undefined && tanggal !== null && String(tanggal).trim() !== "") {
            const dt = parseToUTCMidnight(String(tanggal))
            if (Number.isNaN(dt.getTime())) {
                return NextResponse.json({ error: "Format tanggal mutasi tidak valid" }, { status: 400 })
            }
            parsedTanggal = dt
        } else {
            parsedTanggal = parseToUTCMidnight()
        }

        const result = await prisma.$transaction(async (tx) => {
            const existing = await tx.aset.findUnique({ where: { id: cleanAsetId } })
            if (!existing) {
                return null
            }

            if (existing.statusAset === "dihapuskan") {
                throw new MutasiHttpError(
                    409,
                    "Aset ini sudah berstatus dihapuskan dan tidak dapat dimutasi lagi."
                )
            }

            if (session.user.role !== "admin" && !isOwnClassLocation(existing.lokasi, session.user.kelas)) {
                throw new MutasiHttpError(
                    403,
                    "Akses ditolak: Anda hanya dapat mencatat mutasi untuk aset yang berada di ruang kelas Anda sendiri."
                )
            }

            const mutasi = await tx.mutasiAset.create({
                data: {
                    asetId: existing.id,
                    jenis: cleanJenis,
                    tanggal: parsedTanggal,
                    lokasiLama: existing.lokasi ?? null,
                    lokasiBaru: cleanJenis === "MUTASI_LOKASI" ? cleanLokasiBaru : (cleanLokasiBaru || null),
                    kondisiLama: existing.kondisi ?? null,
                    kondisiBaru: cleanJenis === "UBAH_KONDISI" ? cleanKondisiBaru : (VALID_KONDISI.has(cleanKondisiBaru) ? cleanKondisiBaru : null),
                    nomorBeritaAcara: cleanNomorBA || null,
                    keterangan: cleanKeterangan || null,
                    userId: session.user.id,
                },
                include: {
                    aset: {
                        select: {
                            id: true,
                            namaAset: true,
                            kodeBarang: true,
                            kib: true,
                        },
                    },
                },
            })

            const asetUpdateData: Prisma.AsetUpdateInput = {}
            if (cleanJenis === "MUTASI_LOKASI") {
                asetUpdateData.lokasi = cleanLokasiBaru
            } else if (cleanJenis === "UBAH_KONDISI") {
                asetUpdateData.kondisi = cleanKondisiBaru
            } else if (cleanJenis === "PENGHAPUSAN") {
                asetUpdateData.statusAset = "dihapuskan"
            }

            const updatedAset =
                Object.keys(asetUpdateData).length > 0
                    ? await tx.aset.update({
                          where: { id: existing.id },
                          data: asetUpdateData,
                      })
                    : existing

            return { mutasi, aset: updatedAset }
        })

        if (!result) {
            return NextResponse.json({ error: "Aset tidak ditemukan" }, { status: 404 })
        }

        const detailParts = [
            `${JENIS_LABEL[cleanJenis] || cleanJenis} aset: ${result.aset.namaAset}`,
            cleanJenis === "MUTASI_LOKASI" ? `(${result.mutasi.lokasiLama || "-"} -> ${cleanLokasiBaru})` : "",
            cleanJenis === "UBAH_KONDISI" ? `(${result.mutasi.kondisiLama || "-"} -> ${cleanKondisiBaru})` : "",
            cleanNomorBA ? `BA: ${cleanNomorBA}` : "",
        ].filter(Boolean)

        await logActivity({
            userId: session.user.id,
            action: cleanJenis === "PENGHAPUSAN" ? "DELETE" : "UPDATE",
            details: detailParts.join(" "),
            metadata: {
                mutasiId: result.mutasi.id,
                asetId: result.aset.id,
                jenis: cleanJenis,
                nomorBeritaAcara: cleanNomorBA || null,
            },
            ipAddress: extractRequestIp(request.headers),
        })

        return NextResponse.json(
            {
                mutasi: result.mutasi,
                aset: {
                    ...result.aset,
                    depreciation: computeAssetDepreciation(result.aset),
                },
            },
            { status: 201 }
        )
    } catch (error) {
        if (error instanceof MutasiHttpError) {
            return NextResponse.json({ error: error.message }, { status: error.status })
        }
        console.error("Error recording mutasi aset:", error)
        return NextResponse.json({ error: "Internal server error" }, { status: 500 })
    }
}
