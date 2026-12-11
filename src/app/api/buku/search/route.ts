import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { rateLimit } from "@/lib/rateLimit"
import { hasActiveSession } from "@/lib/security"

export const dynamic = 'force-dynamic'

// Search books using Google Books API (no API key required for basic searches)
export async function GET(request: Request) {
    try {
        const session = await getServerSession(authOptions)
        if (!hasActiveSession(session)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        const limiter = rateLimit(`buku-search:${session.user.id}`, {
            intervalMs: 60 * 1000,
            maxRequests: 30,
        })
        if (!limiter.success) {
            return NextResponse.json({ error: "Terlalu banyak pencarian buku. Coba lagi sebentar." }, { status: 429 })
        }

        const { searchParams } = new URL(request.url)
        const query = searchParams.get("q")
        const isbn = searchParams.get("isbn")

        if (!query && !isbn) {
            return NextResponse.json({ error: "Query or ISBN required" }, { status: 400 })
        }

        // Build search query
        let searchQuery = ""
        if (isbn) {
            searchQuery = `isbn:${isbn.trim()}`
        } else if (query) {
            searchQuery = query.trim()
        }

        // Do not restrict language on ISBN lookup so international ISBNs also resolve
        const langParam = isbn ? "" : "&langRestrict=id"
        const googleBooksUrl = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(searchQuery)}&maxResults=40${langParam}`

        const response = await fetch(googleBooksUrl, {
            signal: AbortSignal.timeout(8000),
        })
        if (!response.ok) {
            throw new Error("Failed to fetch from Google Books API")
        }

        const data = await response.json()

        // Transform the response to our format
        const books = (data.items || []).map((item: {
            id: string
            volumeInfo: {
                title?: string
                authors?: string[]
                publisher?: string
                publishedDate?: string
                industryIdentifiers?: { type: string; identifier: string }[]
                categories?: string[]
                imageLinks?: { thumbnail?: string }
            }
        }) => {
            const info = item.volumeInfo
            const isbn13 = info.industryIdentifiers?.find((id: { type: string }) => id.type === "ISBN_13")?.identifier
            const isbn10 = info.industryIdentifiers?.find((id: { type: string }) => id.type === "ISBN_10")?.identifier

            return {
                id: item.id,
                judul: info.title || "",
                penulis: info.authors?.join(", ") || "",
                penerbit: info.publisher || "",
                tahunTerbit: (() => {
                    if (!info.publishedDate) return null
                    const parsed = parseInt(info.publishedDate.substring(0, 4), 10)
                    return Number.isNaN(parsed) ? null : parsed
                })(),
                isbn: isbn13 || isbn10 || "",
                kategori: info.categories?.[0] || "Pelajaran",
                thumbnail: info.imageLinks?.thumbnail || null
            }
        })

        return NextResponse.json(books)
    } catch (error) {
        console.error("Error searching books:", error)
        return NextResponse.json({ error: "Failed to search books" }, { status: 500 })
    }
}
