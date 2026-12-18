"""[ext:webui] The model of the world terminal (addon world_terminal): a desk terminal made by code, written as an OGF.

    python tools\\gen_webui_terminal_ogf.py [out.ogf]
    (default: mods\\webui\\gamedata\\meshes\\webui\\terminal.ogf)

A rigid skeleton (MT_SKELETON_RIGID, one bone "link") with two surfaces (MT_SKELETON_GEOMDEF_ST children), as the
game's small dynamic models are made (dynamics\\el_tehnika\\komp_monitor_screen_1.ogf has the same layout):
  1. the case: a box with a stand and a base plate, models\\model with a game texture (tiled metal)
  2. the screen: one quad with UV exactly 0..1 (u right, v down), models\\selflightl - the script replaces its
     texture with the page ($webui$<view>); 0.64 x 0.48 m (4:3: a 1024 x 768 page)
The model looks along -z (the screen faces -z), +y up, the base on y = 0. A skeleton because script_attachment (how
the script puts it into the world: no server object, no physics, nothing in the saves) wants IKinematics.

The format, as the engine reads it (src\\xrEngine\\Fmesh.h, Layers\\xrRender\\SkeletonCustom.cpp, SkeletonX.cpp,
FBasicVisual.cpp): chunks (u32 id, u32 size); OGF_HEADER (1): u8 version 4, u8 type, u16 shader id, bbox min/max,
bsphere centre/radius; OGF_TEXTURE (2): texture, shader (strings); OGF_VERTICES (3): u32 format (0x12071980 - one
bone a vertex), u32 count, vertices {P, N, T, B, u, v, u32 bone}; OGF_INDICES (4): u32 count, u16 indices (front
faces clockwise as seen); OGF_CHILDREN (9): numbered chunks of child visuals; OGF_S_BONE_NAMES (13): u32 count,
{name, parent, Fobb}; OGF_S_IKDATA (16): per bone u32 version, material, SBoneShape, SJointIKData, bind rotation and
position, mass, centre of mass.

Print the screen corners for configs\\mod_system_webui_world_terminal.ltx with --corners.
"""
import math
import os
import struct
import sys

CASE_TEXTURE = r"mtl\mtl_rja_green"
CASE_SHADER = r"models\model"
SCREEN_TEXTURE = r"fx\fx_komp_screen_2"   # a placeholder: the script puts the page there
SCREEN_SHADER = r"models\selflightl"
TILE = 0.5                                # metres of the case per texture tile

# the screen (metres)
SCR_W, SCR_H = 0.64, 0.48
SCR_Y0 = 0.18                             # its bottom edge
SCR_Z = -0.032                            # 2 mm in front of the case
# the case parts: (x half, y from, y to, z from, z to)
CASE = (0.36, 0.14, 0.70, -0.03, 0.05)
NECK = (0.05, 0.015, 0.14, 0.00, 0.06)
BASE = (0.20, 0.0, 0.015, -0.12, 0.14)

FVF_1L = 0x12071980
MT_SKELETON_GEOMDEF_ST = 5
MT_SKELETON_RIGID = 10


def chunk(cid, data):
    return struct.pack("<II", cid, len(data)) + data


def cstr(s):
    return s.encode("cp1251") + b"\0"


class Mesh:
    def __init__(self):
        self.verts = []   # (P, N, T, B, u, v)
        self.idx = []

    # a quad: p00 the corner at texel (u0, v0); a - along u (right as seen from outside), b - along v (down); n - out
    def quad(self, p00, a, b, n, uv0=(0.0, 0.0), uv1=(1.0, 1.0)):
        def add(p, u, v):
            self.verts.append((p, n, norm(a), norm(b), u, v))
            return len(self.verts) - 1
        p10 = vadd(p00, a)
        p01 = vadd(p00, b)
        p11 = vadd(p10, b)
        i00 = add(p00, uv0[0], uv0[1])
        i10 = add(p10, uv1[0], uv0[1])
        i01 = add(p01, uv0[0], uv1[1])
        i11 = add(p11, uv1[0], uv1[1])
        self.idx += [i00, i10, i11, i00, i11, i01]

    # a box, each face tiled by TILE
    def box(self, xh, y0, y1, z0, z1):
        x0, x1 = -xh, xh
        def tiled(p00, a, b, n):
            la, lb = vlen(a), vlen(b)
            u0, v0 = 0.0, 0.0
            self.quad(p00, a, b, n, (u0, v0), (u0 + la / TILE, v0 + lb / TILE))
        tiled((x0, y1, z0), (x1 - x0, 0, 0), (0, y0 - y1, 0), (0, 0, -1))      # front (-z)
        tiled((x1, y1, z1), (x0 - x1, 0, 0), (0, y0 - y1, 0), (0, 0, 1))       # back (+z)
        tiled((x0, y1, z1), (0, 0, z0 - z1), (0, y0 - y1, 0), (-1, 0, 0))      # left (-x)
        tiled((x1, y1, z0), (0, 0, z1 - z0), (0, y0 - y1, 0), (1, 0, 0))       # right (+x)
        tiled((x0, y1, z1), (x1 - x0, 0, 0), (0, 0, z0 - z1), (0, 1, 0))       # top (+y)
        tiled((x0, y0, z0), (x1 - x0, 0, 0), (0, 0, z1 - z0), (0, -1, 0))      # bottom (-y)

    def bounds(self):
        ps = [v[0] for v in self.verts]
        mn = tuple(min(p[k] for p in ps) for k in range(3))
        mx = tuple(max(p[k] for p in ps) for k in range(3))
        return mn, mx


def vadd(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def vlen(a):
    return math.sqrt(a[0] ** 2 + a[1] ** 2 + a[2] ** 2)


def norm(a):
    l = vlen(a)
    return (a[0] / l, a[1] / l, a[2] / l)


def header(vtype, mn, mx):
    c = tuple((mn[k] + mx[k]) / 2 for k in range(3))
    r = vlen(tuple((mx[k] - mn[k]) / 2 for k in range(3)))
    return chunk(1, struct.pack("<BBH6f4f", 4, vtype, 0, *mn, *mx, *c, r))


def child(mesh, texture, shader):
    mn, mx = mesh.bounds()
    vb = struct.pack("<II", FVF_1L, len(mesh.verts))
    for (p, n, t, b, u, v) in mesh.verts:
        vb += struct.pack("<14fI", *p, *n, *t, *b, u, v, 0)
    ib = struct.pack("<I", len(mesh.idx)) + struct.pack("<%dH" % len(mesh.idx), *mesh.idx)
    return (header(MT_SKELETON_GEOMDEF_ST, mn, mx) + chunk(2, cstr(texture) + cstr(shader)) + chunk(3, vb)
            + chunk(4, ib)), (mn, mx)


def obb(mn, mx):
    # Fobb: rotate (3x3), translate, halfsize
    c = tuple((mn[k] + mx[k]) / 2 for k in range(3))
    h = tuple((mx[k] - mn[k]) / 2 for k in range(3))
    return struct.pack("<9f3f3f", 1, 0, 0, 0, 1, 0, 0, 0, 1, *c, *h)


def ikdata(mn, mx):
    # one bone: version 1, material, SBoneShape {u16 type 0 (none), u16 flags, Fobb, Fsphere, Fcylinder},
    # SJointIKData v1 {u32 type, 3 x {limit x, y, spring, damping}, spring, damping, u32 flags, break force, torque,
    # friction}, bind rotation, bind position, mass, centre of mass
    shape = struct.pack("<HH", 0, 0) + obb(mn, mx) + struct.pack("<4f", 0, 0, 0, 0) + struct.pack("<8f", *([0.0] * 8))
    ik = struct.pack("<I", 0) + struct.pack("<12f", *([0.0] * 12)) + struct.pack("<2fI3f", 1.0, 1.0, 0, 0, 0, 0)
    tail = struct.pack("<3f3ff3f", 0, 0, 0, 0, 0, 0, 10.0, *[(mn[k] + mx[k]) / 2 for k in range(3)])
    # the material: one the game has (unused: no physics shell)
    return struct.pack("<I", 1) + cstr(r"objects\clothes") + shape + ik + tail


def build():
    case = Mesh()
    case.box(*CASE)
    case.box(*NECK)
    case.box(*BASE)
    scr = Mesh()
    x0 = -SCR_W / 2
    tl = (x0, SCR_Y0 + SCR_H, SCR_Z)
    scr.quad(tl, (SCR_W, 0, 0), (0, -SCR_H, 0), (0, 0, -1), (0.0, 0.0), (1.0, 1.0))

    c1, b1 = child(case, CASE_TEXTURE, CASE_SHADER)
    c2, b2 = child(scr, SCREEN_TEXTURE, SCREEN_SHADER)
    mn = tuple(min(b1[0][k], b2[0][k]) for k in range(3))
    mx = tuple(max(b1[1][k], b2[1][k]) for k in range(3))
    children = chunk(0, c1) + chunk(1, c2)
    bones = struct.pack("<I", 1) + cstr("link") + cstr("") + obb(mn, mx)
    data = header(MT_SKELETON_RIGID, mn, mx) + chunk(9, children) + chunk(13, bones) + chunk(16, ikdata(mn, mx))
    corners = {"tl": tl, "tr": (tl[0] + SCR_W, tl[1], tl[2]), "bl": (tl[0], tl[1] - SCR_H, tl[2])}
    return data, corners, (mn, mx), len(case.verts), len(case.idx) // 3


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    root = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    out = args[0] if args else os.path.join(root, "mods", "webui", "gamedata", "meshes", "webui", "terminal.ogf")
    data, corners, (mn, mx), nv, nt = build()
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "wb") as f:
        f.write(data)
    print("%s: %d bytes, the case %d vertices %d triangles, box %s..%s" % (out, len(data), nv, nt,
          tuple(round(v, 3) for v in mn), tuple(round(v, 3) for v in mx)))
    if "--corners" in sys.argv:
        for k in ("tl", "tr", "bl"):
            print("screen_%s = %.3f, %.3f, %.3f" % (k, *corners[k]))


if __name__ == "__main__":
    main()
