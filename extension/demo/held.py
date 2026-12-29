"""Lists moments where the picture is held unusually long."""
import struct
d = open("../demo/LearnLayer-final.mp4", "rb").read()
i = d.index(b"stts"); n = struct.unpack_from(">I", d, i + 8)[0]
j = d.index(b"mdhd"); ts = struct.unpack_from(">I", d, j + (24 if d[j + 4] else 16))[0]
t, held = 0, []
for k in range(n):
    count, dur = struct.unpack_from(">II", d, i + 12 + 8 * k)
    for _ in range(count):
        if dur / ts > 0.15:
            held.append((round(t / ts, 2), round(dur / ts, 2)))
        t += dur
print("held over 0.15s:", held[:25], "total", len(held))
