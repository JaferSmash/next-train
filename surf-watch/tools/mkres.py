# Writes binary AndroidManifest.xml and resources.arsc (no aapt2 available).
import struct, sys, os
OUT = sys.argv[1]; PKG = 'au.dave.surfwatch'
def pool(strings):
    offs, data = [], b''
    for s in strings:
        offs.append(len(data)); e = s.encode('utf-16-le')
        data += struct.pack('<H', len(s)) + e + b'\0\0'
    while len(data) % 4: data += b'\0'
    hs = 28; start = hs + 4*len(strings)
    body = b''.join(struct.pack('<I', o) for o in offs) + data
    return struct.pack('<HHIIIIII', 1, hs, hs+len(body), len(strings), 0, 0, start, 0) + body

ANDROID = 'http://schemas.android.com/apk/res/android'
ATTR = {'label':0x01010001,'icon':0x01010002,'name':0x01010003,'exported':0x01010010,'configChanges':0x0101001f,
        'minSdkVersion':0x0101020c,'versionCode':0x0101021b,'versionName':0x0101021c,'targetSdkVersion':0x01010270,
        'roundIcon':0x0101052c,'maxSdkVersion':0x01010271}
S, R = [], []  # strings; attr names with res ids first
for k in ATTR: S.append(k); R.append(ATTR[k])
def si(s):
    if s not in S: S.append(s)
    return S.index(s)
# element tree: (tag, [(ns?, name, type, value)], children)
STR, INT, BOOL, REF, HEX = 3, 0x10, 0x12, 1, 0x11
tree = ('manifest', [(0,'package',STR,PKG),(1,'versionCode',INT,int(os.environ.get('VC','1'))),(1,'versionName',STR,os.environ.get('VN','1.0'))], [
  ('uses-sdk', [(1,'minSdkVersion',INT,24),(1,'targetSdkVersion',INT,34)], []),
  ('uses-permission', [(1,'name',STR,'android.permission.INTERNET')], []),
  ('uses-permission', [(1,'name',STR,'android.permission.ACCESS_FINE_LOCATION')], []),
  ('uses-permission', [(1,'name',STR,'android.permission.ACCESS_COARSE_LOCATION')], []),
  ('uses-permission', [(1,'name',STR,'android.permission.REQUEST_INSTALL_PACKAGES')], []),
  ('uses-permission', [(1,'name',STR,'android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION')], []),
  ('application', [(1,'label',STR,'Surf Watch'),(1,'icon',REF,0x7f010000),(1,'roundIcon',REF,0x7f010000)], [
    ('activity', [(1,'name',STR,PKG+'.MainActivity'),(1,'exported',BOOL,1),(1,'configChanges',HEX,0x4a0|0x100|0x200|0x800),(1,'label',STR,'Surf Watch')], [
      ('intent-filter', [], [
        ('action', [(1,'name',STR,'android.intent.action.MAIN')], []),
        ('category', [(1,'name',STR,'android.intent.category.LAUNCHER')], [])])]),
    ('receiver', [(1,'name',STR,PKG+'.InstallReceiver'),(1,'exported',BOOL,0)], [])])])
NS_PRE, NS_URI = si('android'), si(ANDROID)
chunks = []
def node(t):
    tag, attrs, kids = t
    a = []
    for ns, name, ty, v in sorted(attrs, key=lambda x: ATTR.get(x[1], 0x7fffffff) if x[0] else -1):
        n = si(name)
        if ty == STR: raw = si(v); data = raw
        else: raw = 0xffffffff; data = 0xffffffff if (ty == BOOL and v) else v
        a.append(struct.pack('<IIIHBBI', NS_URI if ns else 0xffffffff, n, raw, 8, 0, ty, data))
    body = struct.pack('<IIHHHHHH', 0xffffffff, si(tag), 20, 20, len(a), 0, 0, 0) + b''.join(a)
    chunks.append(struct.pack('<HHIII', 0x0102, 16, 16+len(body), 1, 0xffffffff) + body)
    for k in kids: node(k)
    chunks.append(struct.pack('<HHIIIII', 0x0103, 16, 24, 1, 0xffffffff, 0xffffffff, si(tag)))
node(tree)
ns_s = struct.pack('<HHIIIII', 0x0100, 16, 24, 1, 0xffffffff, NS_PRE, NS_URI)
ns_e = struct.pack('<HHIIIII', 0x0101, 16, 24, 1, 0xffffffff, NS_PRE, NS_URI)
rmap = struct.pack('<HHI', 0x0180, 8, 8+4*len(R)) + b''.join(struct.pack('<I', r) for r in R)
body = pool(S) + rmap + ns_s + b''.join(chunks) + ns_e
open(os.path.join(OUT, 'AndroidManifest.xml'), 'wb').write(struct.pack('<HHI', 3, 8, 8+len(body)) + body)

# resources.arsc: one mipmap "ic" -> res/mipmap/ic.png  (id 0x7f010000)
gp = pool(['res/mipmap/ic.png'])
tp = pool(['mipmap']); kp = pool(['ic'])
spec = struct.pack('<HHIBBHI', 0x0202, 16, 16+4, 1, 0, 0, 1) + struct.pack('<I', 0)
cfg = struct.pack('<I', 64) + b'\0'*60
entry = struct.pack('<HHI', 8, 0, 0) + struct.pack('<HBBI', 8, 0, 3, 0)
th = 20 + 64; es = th + 4
typ = struct.pack('<HHIBBHII', 0x0201, th, es+len(entry), 1, 0, 0, 1, es) + cfg + struct.pack('<I', 0) + entry
name = PKG.encode('utf-16-le').ljust(256, b'\0')
ph = 288
pkg_body_off_t = ph; pkg_body_off_k = ph + len(tp)
pk_payload = tp + kp + spec + typ
pkg = struct.pack('<HHII', 0x0200, ph, ph+len(pk_payload), 0x7f) + name + struct.pack('<IIIII', pkg_body_off_t, 1, pkg_body_off_k, 1, 0) + pk_payload
tbl_body = gp + pkg
open(os.path.join(OUT, 'resources.arsc'), 'wb').write(struct.pack('<HHII', 2, 12, 12+len(tbl_body), 1) + tbl_body)

# icon
from PIL import Image, ImageDraw
sz = 192; im = Image.new('RGBA', (sz, sz), (0,0,0,0)); d = ImageDraw.Draw(im)
big = 4; im = Image.new('RGBA', (sz*big, sz*big), (0,0,0,0)); d = ImageDraw.Draw(im)
def E(x0,y0,x1,y1,c): d.ellipse([v*big for v in (x0,y0,x1,y1)], fill=c)
d.rounded_rectangle([0,0,sz*big-1,sz*big-1], radius=44*big, fill=(0,95,115,255))
E(116,28,156,68,(255,209,102,255))   # sun
import math
def wave(y, a, l, ph, c):
    top = [(x*big, (y + a*math.sin((x+ph)/l*2*math.pi))*big) for x in range(0, sz+1)]
    m = Image.new('L', im.size, 0); ImageDraw.Draw(m).polygon(top+[(sz*big,sz*big),(0,sz*big)], fill=255)
    r = Image.new('L', im.size, 0); ImageDraw.Draw(r).rounded_rectangle([0,0,sz*big-1,sz*big-1], radius=44*big, fill=255)
    from PIL import ImageChops
    im.paste(c, (0,0), ImageChops.multiply(m, r))
wave(98, 12, 96, 0, (255,255,255,255)); wave(110, 12, 96, 0, (56,178,190,255)); wave(142, 10, 96, 48, (255,255,255,255)); wave(152, 10, 96, 48, (10,125,145,255))
im = im.resize((sz, sz), Image.LANCZOS)
os.makedirs(os.path.join(OUT, 'res/mipmap'), exist_ok=True); im.save(os.path.join(OUT, 'res/mipmap/ic.png'))
print('ok')
