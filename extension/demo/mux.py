"""Puts the encoded picture and voice into one standard MP4. Nothing is re-encoded.

usage: mux.py picture.json voice.json out.mp4   (each .json sits next to its raw .bin / .aac data)
"""
import json
import struct
import sys

MATRIX = struct.pack(">9i", 0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)


def box(kind, *payload):
    body = b"".join(payload)
    return struct.pack(">I4s", len(body) + 8, kind) + body


def full(kind, *payload, flags=0):
    return box(kind, struct.pack(">I", flags), *payload)


def numbers(*values):
    return struct.pack(f">{len(values)}I", *values)


def descriptor(tag, payload):
    return bytes([tag, len(payload)]) + payload


def track(number, kind, entry, sizes, step, timescale, counts, offsets, keys=None, size=(0, 0)):
    length = len(sizes) * step
    groups = []
    for index, count in enumerate(counts):
        if not groups or groups[-1][1] != count:
            groups.append((index + 1, count))
    tables = [
        full(b"stsd", numbers(1), entry),
        full(b"stts", numbers(1, len(sizes), step)),
        full(b"stsc", numbers(len(groups)), *(numbers(first, count, 1) for first, count in groups)),
        full(b"stsz", numbers(0, len(sizes), *sizes)),
        full(b"stco", numbers(len(offsets), *offsets)),
    ]
    if keys:
        tables.append(full(b"stss", numbers(len(keys), *keys)))
    video = kind == b"vide"
    header = box(b"vmhd", numbers(1, 0, 0)) if video else full(b"smhd", numbers(0))
    dinf = box(b"dinf", full(b"dref", numbers(1), full(b"url ", flags=1)))
    tkhd = full(b"tkhd", numbers(0, 0, number, 0, length * 1000 // timescale), bytes(8),
                struct.pack(">4H", 0, 0, 0 if video else 0x100, 0), MATRIX, numbers(size[0] << 16, size[1] << 16), flags=3)
    mdhd = full(b"mdhd", numbers(0, 0, timescale, length), struct.pack(">2H", 0x55C4, 0))
    hdlr = full(b"hdlr", numbers(0), kind, bytes(12), b"LearnLayer\0")
    return box(b"trak", tkhd, box(b"mdia", mdhd, hdlr, box(b"minf", header, dinf, box(b"stbl", *tables))))


def chunks(data, sizes, per_chunk):
    out, at = [], 0
    for i in range(0, len(sizes), per_chunk):
        part = sizes[i:i + per_chunk]
        out.append((len(part), data[at:at + sum(part)]))
        at += sum(part)
    assert at == len(data), "sample sizes do not add up to the data"
    return out


def main(picture_path, voice_path, out):
    picture, voice = (json.load(open(p)) for p in (picture_path, voice_path))
    pictures = chunks(open(picture_path[:-5] + ".bin", "rb").read(), picture["sizes"], picture["fps"])
    sounds = chunks(open(voice_path[:-5] + ".aac", "rb").read(), voice["sizes"], round(voice["rate"] / 1024))

    # One-second chunks, picture and sound taking turns.
    media, picture_at, sound_at = bytearray(), [], []
    for i in range(max(len(pictures), len(sounds))):
        for source, places in ((pictures, picture_at), (sounds, sound_at)):
            if i < len(source):
                places.append(len(media))
                media += source[i][1]

    width, height, rate = picture["width"], picture["height"], voice["rate"]
    avc1 = box(b"avc1", bytes(6), struct.pack(">H", 1), bytes(16), struct.pack(">2H", width, height),
               numbers(0x480000, 0x480000, 0), struct.pack(">H", 1), bytes(32), struct.pack(">Hh", 24, -1),
               box(b"avcC", bytes(picture["description"])))
    config = descriptor(4, struct.pack(">BB3s", 0x40, 0x15, bytes(3)) + numbers(192000, 192000)
                        + descriptor(5, bytes(voice["description"])))
    esds = full(b"esds", descriptor(3, struct.pack(">HB", 2, 0) + config + descriptor(6, b"\x02")))
    mp4a = box(b"mp4a", bytes(6), struct.pack(">H", 1), bytes(8), struct.pack(">4H", 2, 16, 0, 0), numbers(rate << 16), esds)

    seconds = len(picture["sizes"]) / picture["fps"]
    keys = [i + 1 for i, key in enumerate(picture["keys"]) if key]
    ftyp = box(b"ftyp", b"isom", numbers(512), b"isomiso2avc1mp41")

    def movie(base):
        mvhd = full(b"mvhd", numbers(0, 0, 1000, int(seconds * 1000), 0x10000), struct.pack(">H", 0x100), bytes(10),
                    MATRIX, bytes(24), numbers(3))
        return box(b"moov", mvhd,
                   track(1, b"vide", avc1, picture["sizes"], 1000, picture["fps"] * 1000, [c for c, _ in pictures],
                         [base + o for o in picture_at], keys, (width, height)),
                   track(2, b"soun", mp4a, voice["sizes"], 1024, rate, [c for c, _ in sounds], [base + o for o in sound_at]))

    base = len(ftyp) + len(movie(0)) + 8
    open(out, "wb").write(ftyp + movie(base) + box(b"mdat", bytes(media)))
    print(f"MP4: {seconds:.1f}s, {len(picture['sizes'])} frames")


main(*sys.argv[1:])
