"""Reads Blosc-compressed Zarr chunks (LZ4 codec, byte shuffle) with the standard library only.

Copernicus Marine serves its ocean-colour products as Zarr stores of Blosc/LZ4 chunks. The worker keeps to the
standard library, so this is a small decoder for the parts of the Blosc 1 format those stores use: LZ4 or no
compression, byte shuffle or none, split or whole blocks. Anything else raises ValueError.

Part of the ingestion worker; see ingest.py for usage."""
import struct

_DOSHUFFLE, _MEMCPYED, _DOBITSHUFFLE, _DONT_SPLIT = 0x1, 0x2, 0x4, 0x10
_LZ4 = 1                                   # compressor code in the top 3 bits of the flags byte


def lz4_block(src, size):
    """Decompress one raw LZ4 block that unpacks to `size` bytes."""
    out = bytearray()
    i, n = 0, len(src)
    while i < n:
        tok = src[i]; i += 1
        lit = tok >> 4
        if lit == 15:
            while True:
                b = src[i]; i += 1
                lit += b
                if b != 255:
                    break
        out += src[i:i + lit]; i += lit
        if i >= n:                         # the last sequence has literals only
            break
        off = src[i] | (src[i + 1] << 8); i += 2
        if off == 0 or off > len(out):
            raise ValueError("bad LZ4 offset")
        ml = tok & 15
        if ml == 15:
            while True:
                b = src[i]; i += 1
                ml += b
                if b != 255:
                    break
        ml += 4
        start = len(out) - off
        if off >= ml:
            out += out[start:start + ml]
        else:                              # overlapping copy: the match repeats the last `off` bytes
            seg = bytes(out[start:])
            out += (seg * (ml // off + 1))[:ml]
    if len(out) != size:
        raise ValueError("LZ4 block unpacked to %d bytes, expected %d" % (len(out), size))
    return out


def _unshuffle(buf, typesize):
    """Undo Blosc's byte shuffle (all first bytes, then all second bytes, ...)."""
    n = len(buf) // typesize
    if typesize <= 1 or n == 0:
        return buf
    out = bytearray(len(buf))
    for k in range(typesize):
        out[k:n * typesize:typesize] = buf[k * n:(k + 1) * n]
    out[n * typesize:] = buf[n * typesize:]          # bytes past the last whole item are not shuffled
    return out


def blosc_decode(data):
    """The bytes inside a Blosc 1 frame."""
    if len(data) < 16:
        raise ValueError("short Blosc frame")
    flags, typesize = data[2], data[3]            # bytes 0-1: format versions
    nbytes, blocksize, _cbytes = struct.unpack_from("<III", data, 4)
    if flags & _MEMCPYED:
        return bytes(data[16:16 + nbytes])
    if flags & _DOBITSHUFFLE:
        raise ValueError("bit shuffle not supported")
    codec = flags >> 5
    if codec != _LZ4:
        raise ValueError("Blosc codec %d not supported (LZ4 only)" % codec)
    if blocksize == 0:
        return b""
    nblocks = (nbytes + blocksize - 1) // blocksize
    starts = struct.unpack_from("<%di" % nblocks, data, 16)
    out = bytearray()
    for b, pos in enumerate(starts):
        bsize = min(blocksize, nbytes - b * blocksize)
        leftover = bsize < blocksize
        split = (not flags & _DONT_SPLIT) and typesize <= 16 and blocksize // typesize >= 128 and not leftover
        nsplits = typesize if split else 1
        esize = bsize // nsplits
        block = bytearray()
        for _ in range(nsplits):
            csize, = struct.unpack_from("<i", data, pos); pos += 4
            chunk = data[pos:pos + csize]; pos += csize
            block += chunk if csize == esize else lz4_block(chunk, esize)   # stored as is when it didn't shrink
        if flags & _DOSHUFFLE:
            block = _unshuffle(block, typesize)
        out += block
    if len(out) != nbytes:
        raise ValueError("Blosc frame unpacked to %d bytes, expected %d" % (len(out), nbytes))
    return bytes(out)


def floats_le(raw):
    """Little-endian float32 values."""
    return struct.unpack("<%df" % (len(raw) // 4), raw)
