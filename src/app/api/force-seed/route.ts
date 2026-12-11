import { NextResponse } from "next/server"

export const dynamic = "force-dynamic"

// Endpoint ini telah dinonaktifkan permanen demi keamanan produksi.
// Gunakan CLI seeding (`npm run db:seed`) di lingkungan lokal/terkontrol.
export async function GET() {
    return NextResponse.json(
        { error: "Endpoint ini telah dinonaktifkan demi keamanan. Gunakan CLI seeding lokal." },
        { status: 410 }
    )
}

export async function POST() {
    return NextResponse.json(
        { error: "Endpoint ini telah dinonaktifkan demi keamanan. Gunakan CLI seeding lokal." },
        { status: 410 }
    )
}
