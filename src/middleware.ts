import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { getToken } from "next-auth/jwt"

// Edge Middleware: Fail-closed authentication guard across HTTP localhost & HTTPS Vercel production
export async function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl

    // Allow public GET for school settings (login page branding & academic year; PII stripped in handler)
    if (pathname === "/api/settings/school" && request.method === "GET") {
        return NextResponse.next()
    }

    try {
        const secret = process.env.NEXTAUTH_SECRET
        if (!secret) {
            console.error("Middleware Config Error: NEXTAUTH_SECRET is not configured")
            if (pathname.startsWith("/api/")) {
                return NextResponse.json(
                    { error: "Server auth configuration error" },
                    { status: 500 }
                )
            }
            if (pathname === "/login") {
                return NextResponse.next()
            }
            return NextResponse.redirect(new URL("/login", request.url))
        }

        // Dual cookie resolution:
        // Try secureCookie: true first (for production HTTPS e.g. __Secure-next-auth.session-token),
        // then fallback to false (for localhost HTTP e.g. next-auth.session-token)
        let token = await getToken({
            req: request,
            secret,
            secureCookie: true,
        })

        if (!token) {
            token = await getToken({
                req: request,
                secret,
                secureCookie: false,
            })
        }

        const isAuthenticated = Boolean(token && token.id)

        // 1. If user is at /login and already logged in -> redirect to /dashboard
        if (pathname === "/login") {
            if (isAuthenticated) {
                return NextResponse.redirect(new URL("/dashboard", request.url))
            }
            return NextResponse.next()
        }

        // 2. Dashboard pages: if not authenticated -> redirect to /login
        if (pathname.startsWith("/dashboard")) {
            if (!isAuthenticated) {
                const loginUrl = new URL("/login", request.url)
                loginUrl.searchParams.set("callbackUrl", pathname)
                return NextResponse.redirect(loginUrl)
            }
        }

        // 3. Protected API routes: if not authenticated -> return 401 JSON
        if (pathname.startsWith("/api/")) {
            if (!isAuthenticated) {
                return NextResponse.json(
                    { error: "Unauthorized: Silakan login terlebih dahulu" },
                    { status: 401 }
                )
            }
        }

        return NextResponse.next()
    } catch (error) {
        // FAIL-CLOSED: never allow unauthenticated access when token verification throws
        console.error("Middleware Edge Error:", error)
        if (pathname.startsWith("/api/")) {
            return NextResponse.json(
                { error: "Unauthorized: Token sesi tidak valid" },
                { status: 401 }
            )
        }
        if (pathname === "/login") {
            return NextResponse.next()
        }
        const loginUrl = new URL("/login", request.url)
        loginUrl.searchParams.set("callbackUrl", pathname)
        return NextResponse.redirect(loginUrl)
    }
}

export const config = {
    matcher: [
        "/login",
        "/dashboard/:path*",
        "/api/absensi/:path*",
        "/api/absensi-guru/:path*",
        "/api/activity-log/:path*",
        "/api/analytics/:path*",
        "/api/aset/:path*",
        "/api/avatar/:path*",
        "/api/buku/:path*",
        "/api/fix-duplicates/:path*",
        "/api/force-seed/:path*",
        "/api/jadwal/:path*",
        "/api/jurnal/:path*",
        "/api/kalender/:path*",
        "/api/nilai/:path*",
        "/api/principal/:path*",
        "/api/rekap/:path*",
        "/api/settings/:path*",
        "/api/siswa/:path*",
        "/api/upload/:path*",
        "/api/users/:path*",
    ],
}
