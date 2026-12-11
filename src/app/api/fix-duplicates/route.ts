import { NextResponse } from "next/server"

export const dynamic = "force-dynamic"

// Endpoint ini telah dinonaktifkan permanen demi keamanan produksi.
// Deduplikasi user kini ditangani melalui endpoint admin POST /api/settings/database.
export async function GET() {
    return NextResponse.json(
        { error: "Endpoint ini telah dinonaktifkan demi keamanan." },
        { status: 410 }
    )
}

export async function POST() {
    return NextResponse.json(
        { error: "Endpoint ini telah dinonaktifkan demi keamanan." },
        { status: 410 }
    )
}
