package au.dave.mozziemeter;

/** Reads one place from the Bureau's daily rainfall map, a grid of numbers in a Unix .Z file. */
class Grid {
    static Double at(byte[] z, double lat, double lon) {
        double r = (-10 - lat) / 0.05, c = (lon - 112) / 0.05; int r0 = (int) Math.floor(r), c0 = (int) Math.floor(c);
        if (r0 < 0 || r0 > 689 || c0 < 0 || c0 > 884) return null;
        String[] rows = lines(z, 6 + r0, 2); double y = r - r0, x = c - c0, sum = 0;
        for (int i = 0; i < 2; i++) {
            String[] v = rows[i].trim().split("\\s+");
            for (int k = 0; k < 2; k++) { double mm = Double.parseDouble(v[c0 + k]); if (!(mm >= 0 && mm < 5000)) return null; sum += mm * (i == 0 ? 1 - y : y) * (k == 0 ? 1 - x : x); }
        }
        return Math.round(sum * 10) / 10.0;
    }

    /** Unpacks the file only as far as the lines asked for */
    static String[] lines(byte[] b, int first, int count) {
        if (b.length < 4 || (b[0] & 255) != 0x1f || (b[1] & 255) != 0x9d) throw new IllegalArgumentException("Not a .Z file");
        int max = b[2] & 31, bits = 9, free = (b[2] & 128) != 0 ? 257 : 256, old = -1, fin = 0, line = 0; boolean block = free == 257; long pos = 24, start = 24;
        char[] pre = new char[1 << max]; byte[] suf = new byte[1 << max], stack = new byte[(1 << max) + 1]; for (int i = 0; i < 256; i++) suf[i] = (byte) i;
        StringBuilder[] out = new StringBuilder[count]; for (int i = 0; i < count; i++) out[i] = new StringBuilder();
        while (pos + bits <= b.length * 8L) {
            if (free > (1 << bits) - 1 && bits < max) { pos = align(pos, start, bits); start = pos; bits++; continue; }
            int k = (int) (pos >> 3), code = 0; for (int i = 0; i < 3 && k + i < b.length; i++) code |= (b[k + i] & 255) << (8 * i);
            code = (code >>> (int) (pos & 7)) & ((1 << bits) - 1); pos += bits;
            if (code == 256 && block) { pos = align(pos, start, bits); start = pos; bits = 9; free = 256; continue; } // table restarts; the next code fills the unused slot 256
            int n = 0, c = code;
            if (old < 0) { fin = code; stack[n++] = (byte) code; }
            else {
                if (c >= free) { stack[n++] = (byte) fin; c = old; }
                while (c >= 256) { stack[n++] = suf[c]; c = pre[c]; }
                fin = suf[c] & 255; stack[n++] = (byte) fin;
            }
            while (n > 0) { byte v = stack[--n]; if (v == 10) { if (++line == first + count) { String[] s = new String[count]; for (int i = 0; i < count; i++) s[i] = out[i].toString(); return s; } } else if (line >= first) out[line - first].append((char) v); }
            if (old >= 0 && free < 1 << max) { pre[free] = (char) old; suf[free] = (byte) fin; free++; }
            old = code;
        }
        throw new IllegalArgumentException("The map file is cut short");
    }
    private static long align(long pos, long start, int bits) { long g = bits * 8L, r = (pos - start) % g; return r == 0 ? pos : pos + g - r; } // codes come in groups of eight
}
