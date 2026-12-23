#!/usr/bin/env python3
"""Build a Line 6 Finch West Citadis Spirit-style low-floor LRV (TTC 906) and export GLB.

Usage:
    blender --python-exit-code 1 -b -P scripts/blender/build_citadis_spirit.py -- \
        --out public/models/citadis_spirit.glb --preview public/models/previews/citadis_spirit.png

Figures ESTIMATE from Wikipedia "Line 6 Finch West" and "Alstom Citadis Spirit": about 48 m long,
2.65 m wide, seven sections, double-ended (cabs at both ends), doors on both sides, pantograph.
Modern rounded nose, large windscreen, white body with dark grey window band and a coloured accent.
Original non-trademark tribute: colours only, no Metrolinx/TTC marks, logos or fleet numbers.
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

LENGTH = 48.0       # ESTIMATE: Wikipedia "Line 6 Finch West" / "Alstom Citadis Spirit"
WIDTH = 2.65        # ESTIMATE: same sources
N_MOD = 7           # ESTIMATE: seven sections
ROOF_Z = 3.45       # ESTIMATE: roof height above rail
FLOOR_Z = 0.36      # ESTIMATE: low floor
BELLOWS = 0.8       # ESTIMATE: articulation length
NOSE = 2.6          # ESTIMATE: nose length at each cab
WHEEL_R = 0.30      # ESTIMATE
GAUGE = 1.435       # ESTIMATE: Line 5/6 LRTs use standard gauge 1435 mm
TRI_BUDGET = 165_000
HW = WIDTH / 2.0


def modules():
    mod_len = (LENGTH - 2 * NOSE - (N_MOD - 1) * BELLOWS) / N_MOD
    out = []
    y = -LENGTH / 2.0 + NOSE
    for i in range(N_MOD):
        out.append((y, y + mod_len))
        y += mod_len + BELLOWS
    return out


def build():
    L.reset_scene()
    white = material("body_white", (0.88, 0.89, 0.90), rough=0.35)
    band = material("window_band_grey", (0.12, 0.13, 0.14), rough=0.3)
    accent = material("accent_orange", (0.90, 0.40, 0.08), rough=0.4)  # ESTIMATE: generic coloured accent
    glass = material("glass_dark", (0.05, 0.06, 0.08), rough=0.1)
    roof = material("roof_grey", (0.55, 0.56, 0.57), rough=0.6)
    rubber = material("bellows_rubber", (0.08, 0.08, 0.08), rough=0.9)
    steel = material("steel_dark", (0.15, 0.15, 0.16), rough=0.5, metal=0.3)
    skirt = material("skirt_grey", (0.55, 0.56, 0.58), rough=0.5)
    lamp = material("headlight", (1.0, 0.97, 0.85), rough=0.2, emit=3.0)
    tail = material("taillight", (0.7, 0.02, 0.02), rough=0.2, emit=1.5)
    sign = material("blank_sign", (0.04, 0.04, 0.04), rough=0.4)
    panto_m = material("pantograph_steel", (0.3, 0.3, 0.32), rough=0.4, metal=0.5)

    mods = modules()
    zc = (FLOOR_Z - 0.08 + ROOF_Z) / 2.0
    hh = (ROOF_Z - (FLOOR_Z - 0.08)) / 2.0
    for i, (yf, yr) in enumerate(mods):
        body_loft(f"mod{i+1}_body", [(yf, 1, 1, 0), (yr, 1, 1, 0)], HW, hh, white, cr=0.2, zc=zc)
        box(f"mod{i+1}_roof", (WIDTH - 0.7, yr - yf - 0.3, 0.06), (0.0, (yf + yr) / 2.0, ROOF_Z - 0.03), roof)
        ln = yr - yf - 0.3
        yc = (yf + yr) / 2.0
        for sx in (-1, 1):
            box(f"mod{i+1}_band_{sx}", (0.03, ln, 1.1), (sx * (HW + 0.005), yc, 2.3), band)
            box(f"mod{i+1}_accent_{sx}", (0.03, ln, 0.14), (sx * (HW + 0.006), yc, 1.62), accent)
            box(f"mod{i+1}_skirt_{sx}", (0.03, ln, 0.35), (sx * (HW + 0.004), yc, 0.5), skirt)
        if i < N_MOD - 1:
            yb = yr + BELLOWS / 2.0
            box(f"bellows_{i+1}", (WIDTH - 0.18, BELLOWS + 0.04, ROOF_Z - 0.55), (0.0, yb, (FLOOR_Z + ROOF_Z) / 2.0 - 0.05), rubber)

    # cabs at both ends: modern rounded nose, large raked windscreen
    for end, s in (("front", -1), ("rear", 1)):
        y_base = s * (LENGTH / 2.0 - NOSE)   # where the nose meets module 1 / 7
        tip = s * LENGTH / 2.0
        secs = [(0.0, 1.0, 1.0, 0.0), (0.9, 0.99, 1.0, 0.0), (1.7, 0.92, 0.97, -0.02),
                (2.25, 0.76, 0.88, -0.08), (NOSE, 0.48, 0.70, -0.22)]
        secs = [(y_base + s * d, ws, hs, zo) for d, ws, hs, zo in secs]
        if s > 0:
            secs = list(reversed(secs))
        body_loft(f"nose_{end}", secs, HW, hh, white, cr=0.25, seg=4, zc=zc)
        ws = box(f"windscreen_{end}", (1.9, 0.06, 1.45), (0.0, y_base + s * 1.35, 2.3), glass)
        ws.rotation_euler = (-s * 0.42, 0.0, 0.0)
        box(f"destination_{end}", (1.2, 0.05, 0.3), (0.0, y_base + s * 0.75, 3.15), sign)
        for sx in (-1, 1):
            cyl(f"headlight_{end}_{sx}", 0.1, 0.06, (sx * 0.7, y_base + s * 2.2, 1.0), lamp, axis="Y", verts=14)
            cyl(f"taillight_{end}_{sx}", 0.07, 0.06, (sx * 0.95, y_base + s * 2.1, 1.0), tail, axis="Y", verts=12)
        box(f"nose_accent_{end}", (1.4, 0.05, 0.16), (0.0, tip - s * 0.1, 0.75), accent)

    # roof equipment (ESTIMATE placement)
    for i in (1, 4):
        yf, yr = mods[i]
        box(f"roof_unit_{i}", (1.8, 2.8, 0.28), (0.0, (yf + yr) / 2.0, ROOF_Z + 0.18), roof)

    # trucks: under modules 1, 4 and 7 (ESTIMATE: three bogies on a seven-section LRV)
    for i in (0, 3, 6):
        yf, yr = mods[i]
        yc = (yf + yr) / 2.0
        box(f"bogie_{i+1}_frame", (WIDTH - 0.5, 2.2, 0.35), (0.0, yc, 0.42), steel)
        for ay in (-0.9, 0.9):
            for sx in (-1, 1):
                cyl(f"bogie_{i+1}_wheel_{ay}_{sx}", WHEEL_R, 0.11, (sx * (GAUGE / 2.0 + 0.05), yc + ay, WHEEL_R), steel, axis="X", verts=20)

    # doors on both sides: modules 2, 3, 5, 6 (ESTIMATE arrangement)
    n = 0
    for i in (1, 2, 4, 5):
        n += 1
        yf, yr = mods[i]
        yc = (yf + yr) / 2.0
        for sx, side in ((-1, "R"), (1, "L")):
            for leaf, dy in (("a", -0.34), ("b", 0.34)):
                nm = f"door_{side}{n}{leaf}"
                box(nm, (0.05, 0.66, 2.05), (sx * (HW + 0.01), yc + dy, FLOOR_Z + 1.02), white)
                box(nm + "_glass", (0.02, 0.48, 1.2), (sx * (HW + 0.04), yc + dy, FLOOR_Z + 1.3), glass)
                join_named([nm], nm)

    # single-arm pantograph, folded, on module 3 (ESTIMATE)
    yf, yr = mods[2]
    yc = (yf + yr) / 2.0
    root = empty("pantograph")
    base_z = ROOF_Z + 0.08
    box("panto_base", (1.3, 1.9, 0.1), (0.0, yc, base_z + 0.05), panto_m)
    for sx in (-0.45, 0.45):
        rod(f"panto_lower_{sx}", (sx, yc + 0.8, base_z + 0.12), (sx, yc - 0.9, base_z + 0.42), 0.035, panto_m)
        rod(f"panto_upper_{sx}", (sx, yc - 0.9, base_z + 0.42), (sx, yc + 0.75, base_z + 0.5), 0.03, panto_m)
    box("panto_head", (1.5, 0.25, 0.05), (0.0, yc + 0.8, base_z + 0.53), panto_m)
    panto = join_named(["panto_"], "pantograph_mesh")
    parent_keep(panto, root)

    merge_static(["door_", "pantograph"])


def main():
    args = L.parse_args()
    build()
    finish(args, TRI_BUDGET, "citadis_spirit")


if __name__ == "__main__":
    main()
