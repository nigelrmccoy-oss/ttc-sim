#!/usr/bin/env python3
"""Build a Toronto Flexity Outlook-style 5-section low-floor streetcar (TTC 901) and export GLB.

Usage:
    blender --python-exit-code 1 -b -P scripts/blender/build_flexity_outlook.py -- \
        --out public/models/flexity_outlook.glb --preview public/models/previews/flexity_outlook.png

Public figures (Wikipedia "Flexity Outlook (Toronto)"): 30.2 m long, 2.54 m wide, 100% low floor,
five articulated modules on three trucks under modules 1, 3 and 5, single-ended (cab at front),
four double doors on the right side only, pantograph on the centre module.
Original non-trademark tribute: colours only, no logos, wordmarks or fleet numbers.
"""
import math
import os
import sys

import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit as L  # noqa: E402

# ---- shared vehicle helpers (copied into each builder) ----
def material(name, rgb, rough=0.5, metal=0.0, emit=0.0):
    """Get/create a Principled material with an explicit colour (kit defaults are grey)."""
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name=name)
        m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Roughness"].default_value = rough
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = metal
        if emit > 0.0:
            key = "Emission Color" if "Emission Color" in bsdf.inputs else "Emission"
            if key in bsdf.inputs:
                bsdf.inputs[key].default_value = (*rgb, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = (*rgb, 1.0)
    return m


def assign(obj, m):
    obj.data.materials.clear()
    obj.data.materials.append(m)
    return obj


def box(name, size, loc, m):
    o = L.box(name, size, loc, "steel_grey")
    return assign(o, m)


def cyl(name, r, h, loc, m, axis="Z", verts=20):
    o = L.cyl(name, r, h, loc, "steel_grey", verts=verts)
    if axis == "X":
        o.rotation_euler = (0.0, math.pi / 2.0, 0.0)
    elif axis == "Y":
        o.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
    return assign(o, m)


def rod(name, p0, p1, r, m, verts=10):
    """Cylinder between two points."""
    a, b = Vector(p0), Vector(p1)
    d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d.length, location=(a + b) / 2.0)
    o = bpy.context.active_object
    o.name = name
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = d.to_track_quat("Z", "Y")
    return assign(o, m)


def sphere(name, r, loc, m, seg=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=max(6, seg // 2), radius=r, location=loc)
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.shade_smooth()
    return assign(o, m)


def loft(name, rings, m, cap=True, smooth=False):
    """Mesh from a list of rings; each ring is a list of (x, y, z) with the same vertex count."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vrings = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(rings[0])
    for a, b in zip(vrings, vrings[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap:
        bm.faces.new(list(reversed(vrings[0])))
        bm.faces.new(vrings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    return assign(o, m)


def rounded_rect(hw, hh, cr, seg=4):
    """Cross-section points (x, z) of a hw x hh half-size rectangle with rounded corners, centred on z=0."""
    pts = []
    corners = [(hw - cr, hh - cr, 0.0), (-(hw - cr), hh - cr, math.pi / 2), (-(hw - cr), -(hh - cr), math.pi), (hw - cr, -(hh - cr), 3 * math.pi / 2)]
    for cx, cz, a0 in corners:
        for k in range(seg + 1):
            a = a0 + (math.pi / 2) * k / seg
            pts.append((cx + cr * math.cos(a), cz + cr * math.sin(a)))
    return pts


def body_loft(name, sections, hw, hh, m, cr=0.15, seg=3, zc=0.0):
    """Loft along Y. sections: list of (y, width_scale, height_scale, z_offset)."""
    base = rounded_rect(hw, hh, min(cr, hw * 0.5, hh * 0.5), seg)
    rings = []
    for y, ws, hs, zo in sections:
        rings.append([(x * ws, y, z * hs + zc + zo) for x, z in base])
    return loft(name, rings, m)


def empty(name, parent=None):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    if parent is not None:
        e.parent = parent
    return e


def parent_keep(obj, parent):
    if parent is None:
        return obj
    mw = obj.matrix_world.copy()
    obj.parent = parent
    obj.matrix_parent_inverse = parent.matrix_world.inverted()
    obj.matrix_world = mw
    return obj


def apply_transforms():
    bpy.context.view_layer.update()
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        mw = o.matrix_world.copy()
        par = o.parent
        o.data.transform(mw)
        if par is not None:
            # vertices now hold world coords, so the world matrix must become identity
            o.matrix_parent_inverse.identity()
            o.matrix_basis = par.matrix_world.inverted()
        else:
            o.matrix_world.identity()


def join_group(objs, name):
    objs = [o for o in objs if o.name in bpy.data.objects]
    if not objs:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name
    j.data.name = name
    return j


def merge_static(keep_prefixes, group_name="body"):
    """Apply transforms, then join meshes NOT matching keep_prefixes by material.
    Kept meshes (doors, pantograph, trolley pole, wheels) stay separate named nodes."""
    apply_transforms()
    groups = {}
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        if any(o.name.startswith(p) for p in keep_prefixes):
            continue
        key = tuple(sorted(s.name for s in o.data.materials if s)) or ("none",)
        groups.setdefault(key, []).append(o)
    for key, objs in groups.items():
        join_group(objs, f"{group_name}_{key[0]}")


def join_named(prefix_or_names, name):
    """Join all meshes whose name starts with any of the given strings into one node `name`."""
    keys = prefix_or_names if isinstance(prefix_or_names, (list, tuple)) else [prefix_or_names]
    objs = [o for o in bpy.data.objects if o.type == "MESH" and any(o.name == k or o.name.startswith(k) for k in keys)]
    return join_group(objs, name)


def finish(args, budget, label):
    tris = L.tri_count()
    print(f"{label}: triangles = {tris} (budget {budget})")
    if tris > budget:
        raise RuntimeError(f"{label}: {tris} triangles exceeds budget {budget}")
    L.export_glb(args.out)
    print(f"{label}: exported {args.out}")
    if args.preview:
        L.render_preview(args.preview)
        print(f"{label}: preview {args.preview}")
# ---- end helpers ----

LENGTH = 30.2          # m, Wikipedia "Flexity Outlook (Toronto)"
WIDTH = 2.54           # m, Wikipedia "Flexity Outlook (Toronto)"
HEIGHT_PANTO_DOWN = 3.8  # ESTIMATE: spec figure, roof to rail with pantograph down
ROOF_Z = 3.45          # ESTIMATE: roof skin height above rail
FLOOR_Z = 0.36         # ESTIMATE: 100% low floor
BELLOWS = 0.75         # ESTIMATE: articulation bellows length
N_MOD = 5
WHEEL_R = 0.30         # ESTIMATE: low-floor wheel radius
GAUGE = 1.495          # documented TTC gauge 4 ft 10 7/8 in
TRI_BUDGET = 180_000

HW = WIDTH / 2.0


def modules():
    """Return (y_front, y_rear) for each module, front module first (front = -Y)."""
    mod_len = (LENGTH - (N_MOD - 1) * BELLOWS) / N_MOD
    out = []
    y = -LENGTH / 2.0
    for i in range(N_MOD):
        out.append((y, y + mod_len))
        y += mod_len + BELLOWS
    return out


def build():
    L.reset_scene()
    red = material("livery_red", (0.62, 0.05, 0.06), rough=0.35)
    band = material("window_band_black", (0.03, 0.03, 0.035), rough=0.3)
    skirt = material("skirt_grey", (0.72, 0.73, 0.74), rough=0.5)
    glass = material("glass_dark", (0.05, 0.06, 0.08), rough=0.1)
    roof = material("roof_grey", (0.55, 0.56, 0.57), rough=0.6)
    rubber = material("bellows_rubber", (0.08, 0.08, 0.08), rough=0.9)
    steel = material("steel_dark", (0.15, 0.15, 0.16), rough=0.5, metal=0.3)
    door_m = material("door_red", (0.58, 0.05, 0.06), rough=0.35)
    lamp = material("headlight", (1.0, 0.97, 0.85), rough=0.2, emit=3.0)
    tail = material("taillight", (0.7, 0.02, 0.02), rough=0.2, emit=1.5)
    sign = material("blank_sign", (0.04, 0.04, 0.04), rough=0.4)
    panto_m = material("pantograph_steel", (0.3, 0.3, 0.32), rough=0.4, metal=0.5)

    mods = modules()
    body_zc = (FLOOR_Z - 0.08 + ROOF_Z) / 2.0
    body_hh = (ROOF_Z - (FLOOR_Z - 0.08)) / 2.0

    for i, (yf, yr) in enumerate(mods):
        if i == 0:
            # rounded front: nose tip at y = -LENGTH/2, cab
            nose = yf
            secs = [
                (nose, 0.62, 0.80, -0.18),
                (nose + 0.35, 0.86, 0.93, -0.06),
                (nose + 1.1, 0.98, 1.0, 0.0),
                (nose + 2.2, 1.0, 1.0, 0.0),
                (yr, 1.0, 1.0, 0.0),
            ]
            body_loft("mod1_body", secs, HW, body_hh, red, cr=0.22, zc=body_zc)
        elif i == N_MOD - 1:
            secs = [
                (yf, 1.0, 1.0, 0.0),
                (yr - 1.2, 1.0, 1.0, 0.0),
                (yr - 0.4, 0.95, 0.98, 0.0),
                (yr, 0.82, 0.94, 0.0),
            ]
            body_loft("mod5_body", secs, HW, body_hh, red, cr=0.22, zc=body_zc)
        else:
            body_loft(f"mod{i+1}_body", [(yf, 1, 1, 0), (yr, 1, 1, 0)], HW, body_hh, red, cr=0.22, zc=body_zc)
        # roof cap
        box(f"mod{i+1}_roof", (WIDTH - 0.7, yr - yf - (1.6 if i == 0 else 0.5), 0.06),
            (0.0, (yf + yr) / 2.0 + (0.6 if i == 0 else 0.0), ROOF_Z - 0.04), roof)
        # window band and skirt bands on both sides
        inset = 0.9 if i == 0 else 0.15
        ln = (yr - yf) - inset - 0.15
        yc = yf + inset + ln / 2.0
        for sx in (-1, 1):
            box(f"mod{i+1}_band_{sx}", (0.03, ln, 1.15), (sx * (HW + 0.005), yc, 2.25), band)
            box(f"mod{i+1}_skirt_{sx}", (0.03, ln, 0.42), (sx * (HW + 0.005), yc, 0.52), skirt)
        if i < N_MOD - 1:
            yb = yr + BELLOWS / 2.0
            box(f"bellows_{i+1}", (WIDTH - 0.18, BELLOWS + 0.04, ROOF_Z - 0.55), (0.0, yb, (FLOOR_Z + ROOF_Z) / 2.0 - 0.05), rubber)
            for k in range(3):
                box(f"bellows_{i+1}_fold_{k}", (WIDTH - 0.12, 0.06, ROOF_Z - 0.5),
                    (0.0, yr + 0.18 + k * 0.2, (FLOOR_Z + ROOF_Z) / 2.0 - 0.05), rubber)

    # front: wraparound windscreen, destination panel, headlights, coupler cover
    y0 = mods[0][0]
    ws = box("windscreen", (1.95, 0.06, 1.35), (0.0, y0 + 0.62, 2.25), glass)
    ws.rotation_euler = (0.32, 0.0, 0.0)
    for sx in (-1, 1):
        box(f"windscreen_side_{sx}", (0.05, 0.9, 1.2), (sx * (HW - 0.12), y0 + 1.25, 2.25), glass)
    box("destination_front", (1.3, 0.05, 0.32), (0.0, y0 + 0.2, 3.12), sign)
    box("front_skirt", (1.7, 0.08, 0.5), (0.0, y0 + 0.12, 0.62), skirt)
    for sx in (-1, 1):
        cyl(f"headlight_{sx}", 0.11, 0.06, (sx * 0.62, y0 + 0.1, 0.98), lamp, axis="Y", verts=16)
    box("coupler_cover", (0.6, 0.06, 0.3), (0.0, y0 + 0.08, 0.42), red)
    # rear lights
    y5 = mods[-1][1]
    for sx in (-1, 1):
        cyl(f"taillight_{sx}", 0.09, 0.05, (sx * 0.7, y5 - 0.05, 1.1), tail, axis="Y", verts=12)

    # roof equipment on modules 2 and 4 (ESTIMATE placement)
    for i in (1, 3):
        yf, yr = mods[i]
        box(f"roof_unit_{i}", (1.7, 2.6, 0.28), (0.0, (yf + yr) / 2.0, ROOF_Z + 0.2), roof)

    # trucks under modules 1, 3 and 5
    for i in (0, 2, 4):
        yf, yr = mods[i]
        yc = (yf + yr) / 2.0 + (0.4 if i == 0 else 0.0)
        box(f"bogie_{i+1}_frame", (WIDTH - 0.5, 2.2, 0.35), (0.0, yc, 0.42), steel)
        for ay in (-0.9, 0.9):
            cyl(f"bogie_{i+1}_axle_{ay}", 0.05, GAUGE + 0.1, (0.0, yc + ay, WHEEL_R), steel, axis="X", verts=8)
            for sx in (-1, 1):
                cyl(f"bogie_{i+1}_wheel_{ay}_{sx}", WHEEL_R, 0.11, (sx * (GAUGE / 2.0 + 0.05), yc + ay, WHEEL_R), steel, axis="X", verts=20)

    # four double doors on the right side only (right = -X)
    door_mod = [0, 1, 3, 4]
    for n, i in enumerate(door_mod, start=1):
        yf, yr = mods[i]
        yc = (yf + yr) / 2.0 + (0.9 if i == 0 else 0.0)
        for leaf, dy in (("a", -0.33), ("b", 0.33)):
            box(f"door_R{n}{leaf}", (0.05, 0.64, 2.05), (-(HW + 0.01), yc + dy, FLOOR_Z + 1.02), door_m)
            box(f"door_R{n}{leaf}_glass", (0.02, 0.46, 1.1), (-(HW + 0.04), yc + dy, FLOOR_Z + 1.35), glass)
        for leaf in ("a", "b"):
            join_named([f"door_R{n}{leaf}"], f"door_R{n}{leaf}")

    # single-arm pantograph on the centre module, folded
    yc = sum(mods[2]) / 2.0
    p_root = empty("pantograph")
    base_z = ROOF_Z + 0.08
    parts = [box("panto_base", (1.3, 1.9, 0.1), (0.0, yc, base_z + 0.05), panto_m)]
    for sx in (-0.45, 0.45):
        parts.append(rod(f"panto_lower_{sx}", (sx, yc + 0.8, base_z + 0.12), (sx, yc - 0.9, base_z + 0.42), 0.035, panto_m))
        parts.append(rod(f"panto_upper_{sx}", (sx, yc - 0.9, base_z + 0.42), (sx, yc + 0.75, base_z + 0.5), 0.03, panto_m))
    parts.append(box("panto_head", (1.5, 0.25, 0.05), (0.0, yc + 0.8, base_z + 0.53), panto_m))
    panto = join_named(["panto_"], "pantograph_mesh")
    parent_keep(panto, p_root)

    merge_static(["door_", "pantograph"])


def main():
    args = L.parse_args()
    build()
    finish(args, TRI_BUDGET, "flexity_outlook")


if __name__ == "__main__":
    main()
