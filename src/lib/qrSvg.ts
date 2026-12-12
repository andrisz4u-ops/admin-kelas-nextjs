// Pure TypeScript ISO/IEC 18004 QR Code Generator (Byte Mode, ECC Level L, Versions 1..6)
// Zero external dependencies, works offline in both Node and Browser for scannable KIB Asset QR Stickers.

const VERSION_SPECS = [
    // [version, size, totalCodewords, eccCodewords, dataCodewords, alignmentCenters]
    { v: 1, size: 21, total: 26, ecc: 7, data: 19, align: [] as number[] },
    { v: 2, size: 25, total: 44, ecc: 10, data: 34, align: [6, 18] },
    { v: 3, size: 29, total: 70, ecc: 15, data: 55, align: [6, 22] },
    { v: 4, size: 33, total: 100, ecc: 20, data: 80, align: [6, 26] },
    { v: 5, size: 37, total: 134, ecc: 26, data: 108, align: [6, 30] },
    { v: 6, size: 41, total: 172, ecc: 36, data: 136, align: [6, 34] }, // 2 blocks of (68 data, 18 ecc)
] as const

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
    let x = 1
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = x
        GF_LOG[x] = i
        x <<= 1
        if (x & 0x100) x ^= 0x11d
    }
    for (let i = 255; i < 512; i++) {
        GF_EXP[i] = GF_EXP[i - 255]
    }
}

function gfMul(a: number, b: number): number {
    if (a === 0 || b === 0) return 0
    return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsGeneratorPoly(degree: number): Uint8Array {
    let poly = new Uint8Array([1])
    for (let i = 0; i < degree; i++) {
        const next = new Uint8Array(poly.length + 1)
        const factor = GF_EXP[i]
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j]
            next[j + 1] ^= gfMul(poly[j], factor)
        }
        poly = next
    }
    return poly
}

function rsRemainder(data: Uint8Array, eccLen: number): Uint8Array {
    const gen = rsGeneratorPoly(eccLen)
    const msg = new Uint8Array(data.length + eccLen)
    msg.set(data)
    for (let i = 0; i < data.length; i++) {
        const coef = msg[i]
        if (coef !== 0) {
            for (let j = 0; j < gen.length; j++) {
                msg[i + j] ^= gfMul(gen[j], coef)
            }
        }
    }
    return msg.slice(data.length)
}

function encodeUtf8(str: string): Uint8Array {
    return new TextEncoder().encode(str)
}

function buildCodewords(bytes: Uint8Array): { spec: (typeof VERSION_SPECS)[number]; codewords: Uint8Array } {
    // Max payload capacity in Byte Mode ECC-L (minus 2 bytes mode+len overhead)
    let payload = bytes
    const maxDataBytes = VERSION_SPECS[VERSION_SPECS.length - 1].data - 2
    if (payload.length > maxDataBytes) {
        payload = payload.slice(0, maxDataBytes)
    }

    const spec =
        VERSION_SPECS.find((s) => payload.length + 2 <= s.data) ||
        VERSION_SPECS[VERSION_SPECS.length - 1]

    const bits: number[] = []
    const pushBits = (val: number, len: number) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1)
    }

    // Mode indicator: Byte mode = 0100
    pushBits(0b0100, 4)
    // Character count indicator (8 bits for versions 1..9)
    pushBits(payload.length, 8)
    for (const b of payload) pushBits(b, 8)

    const targetBits = spec.data * 8
    // Terminator (up to 4 zero bits)
    const term = Math.min(4, targetBits - bits.length)
    for (let i = 0; i < term; i++) bits.push(0)
    // Pad to byte boundary
    while (bits.length % 8 !== 0) bits.push(0)

    const dataBytes = new Uint8Array(spec.data)
    for (let i = 0; i < bits.length / 8; i++) {
        let v = 0
        for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b]
        dataBytes[i] = v
    }
    // Pad bytes 0xEC, 0x11
    let padIdx = bits.length / 8
    const pads = [0xec, 0x11]
    for (let p = 0; padIdx < spec.data; padIdx++, p++) {
        dataBytes[padIdx] = pads[p & 1]
    }

    // Version 6 ECC-L uses 2 equal blocks of (68 data, 18 ecc); versions 1..5 use 1 block
    if (spec.v === 6) {
        const b1 = dataBytes.slice(0, 68)
        const b2 = dataBytes.slice(68, 136)
        const e1 = rsRemainder(b1, 18)
        const e2 = rsRemainder(b2, 18)
        const out = new Uint8Array(spec.total)
        let o = 0
        for (let i = 0; i < 68; i++) {
            out[o++] = b1[i]
            out[o++] = b2[i]
        }
        for (let i = 0; i < 18; i++) {
            out[o++] = e1[i]
            out[o++] = e2[i]
        }
        return { spec, codewords: out }
    }

    const ecc = rsRemainder(dataBytes, spec.ecc)
    const out = new Uint8Array(spec.total)
    out.set(dataBytes, 0)
    out.set(ecc, dataBytes.length)
    return { spec, codewords: out }
}

function drawFinder(modules: number[][], isFunc: boolean[][], r0: number, c0: number) {
    const size = modules.length
    for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
            const r = r0 + dr
            const c = c0 + dc
            if (r < 0 || r >= size || c < 0 || c >= size) continue
            const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
            const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6
            const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
            modules[r][c] = inOuter && (onBorder || inCenter) ? 1 : 0
            isFunc[r][c] = true
        }
    }
}

function drawAlignment(modules: number[][], isFunc: boolean[][], cr: number, cc: number) {
    for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
            const r = cr + dr
            const c = cc + dc
            const dist = Math.max(Math.abs(dr), Math.abs(dc))
            modules[r][c] = dist === 2 || dist === 0 ? 1 : 0
            isFunc[r][c] = true
        }
    }
}

function writeFormatInfo(modules: number[][], isFunc: boolean[][], maskPattern: number) {
    // ECC Level L = 01
    const data = (0b01 << 3) | (maskPattern & 0b111)
    let rem = data << 10
    const poly = 0x537
    for (let i = 14; i >= 10; i--) {
        if ((rem >>> i) & 1) rem ^= poly << (i - 10)
    }
    const formatBits = ((data << 10) | rem) ^ 0x5412

    const size = modules.length
    const bit = (i: number) => (formatBits >>> i) & 1

    // Around top-left finder
    for (let i = 0; i <= 5; i++) {
        modules[8][i] = bit(14 - i)
        isFunc[8][i] = true
    }
    modules[8][7] = bit(8); isFunc[8][7] = true
    modules[8][8] = bit(7); isFunc[8][8] = true
    modules[7][8] = bit(6); isFunc[7][8] = true
    for (let i = 0; i <= 5; i++) {
        modules[5 - i][8] = bit(5 - i)
        isFunc[5 - i][8] = true
    }

    // Bottom-left and top-right copies
    for (let i = 0; i <= 6; i++) {
        modules[size - 1 - i][8] = bit(14 - i)
        isFunc[size - 1 - i][8] = true
    }
    for (let i = 0; i <= 7; i++) {
        modules[8][size - 8 + i] = bit(7 - i)
        isFunc[8][size - 8 + i] = true
    }
}

export function generateQrMatrix(text: string): number[][] {
    const bytes = encodeUtf8(text || "ADMKELAS")
    const { spec, codewords } = buildCodewords(bytes)
    const size = spec.size
    const modules: number[][] = Array.from({ length: size }, () => Array(size).fill(0))
    const isFunc: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))

    // Finder patterns
    drawFinder(modules, isFunc, 0, 0)
    drawFinder(modules, isFunc, 0, size - 7)
    drawFinder(modules, isFunc, size - 7, 0)

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
        const dark = i % 2 === 0 ? 1 : 0
        modules[6][i] = dark; isFunc[6][i] = true
        modules[i][6] = dark; isFunc[i][6] = true
    }

    // Alignment patterns
    for (const r of spec.align) {
        for (const c of spec.align) {
            if (!isFunc[r][c]) drawAlignment(modules, isFunc, r, c)
        }
    }

    // Dark module
    modules[4 * spec.v + 9][8] = 1
    isFunc[4 * spec.v + 9][8] = true

    // Reserve format areas with Mask 0 initially
    writeFormatInfo(modules, isFunc, 0)

    // Place data bits in zig-zag columns
    let bitIndex = 0
    const totalBits = codewords.length * 8
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5
        const upward = ((size - 1 - right) / 2) % 2 === 0
        for (let vert = 0; vert < size; vert++) {
            const r = upward ? size - 1 - vert : vert
            for (let j = 0; j < 2; j++) {
                const c = right - j
                if (isFunc[r][c]) continue
                let dark = 0
                if (bitIndex < totalBits) {
                    const cw = codewords[bitIndex >>> 3]
                    dark = (cw >>> (7 - (bitIndex & 7))) & 1
                    bitIndex++
                }
                // Apply Mask 0: (r + c) % 2 === 0
                if ((r + c) % 2 === 0) dark ^= 1
                modules[r][c] = dark
            }
        }
    }

    return modules
}

export function generateQrSvgDataUrl(text: string, quietZone = 2): string {
    const matrix = generateQrMatrix(text)
    const size = matrix.length
    const total = size + quietZone * 2
    const paths: string[] = []
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            if (matrix[r][c] === 1) {
                paths.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`)
            }
        }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths.join("")}" fill="#0f172a"/></svg>`
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}
