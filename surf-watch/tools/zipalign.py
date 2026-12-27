import zipfile, sys, os
out, *pairs = sys.argv[1:]
z = zipfile.ZipFile(out, 'w')
for p in pairs:
    src, name = p.split('=', 1)
    data = open(src, 'rb').read()
    zi = zipfile.ZipInfo(name, date_time=(2026, 12, 16, 0, 0, 0))
    store = name == 'resources.arsc' or name.endswith('.png')
    zi.compress_type = zipfile.ZIP_STORED if store else zipfile.ZIP_DEFLATED
    if store:
        off = z.fp.tell() + 30 + len(name.encode())
        pad = (-off) % 4
        zi.extra = b'\0' * pad if pad else b''
    z.writestr(zi, data)
z.close()
