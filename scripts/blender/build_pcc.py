#!/usr/bin/env python3
"""Build a heritage PCC-style streetcar (TTC 904) and export GLB.

Usage:
    blender --python-exit-code 1 -b -P scripts/blender/build_pcc.py -- \
        --out public/models/pcc.glb --preview public/models/previews/pcc.png

Figures ESTIMATE from Wikipedia "PCC streetcar" / Toronto heritage cars 4500 and 4549:
about 14.0 m long, 2.6 m wide, two trucks, trolley pole. Streamlined rounded ends, wide belt rail,
maroon/red and cream heritage colours, front folding doors, centre exit door on the right side.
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

LENGTH = 14.0      # ESTIMATE: Wikipedia "PCC streetcar" / Toronto heritage cars
WIDTH = 2.6        # ESTIMATE: same source
ROOF_Z = 3.25      # ESTIMATE: roof height above rail
FLOOR_Z = 0.85     # ESTIMATE: high floor with steps
UNDER_Z = 0.50     # ESTIMATE: bottom of skirt
WHEEL_R = 0.32     # ESTIMATE
GAUGE = 1.495      # documented TTC gauge
POLE_LEN = 4.5     # ESTIMATE
TRI_BUDGET = 90_000
HW = WIDTH / 2.0


def build():
    L.reset_scene()
    maroon = material("livery_maroon", (0.45, 0.05, 0.07), rough=0.3)
    cream = material("band_cream", (0.92, 0.86, 0.66), rough=0.4)
    glass = material("glass_dark", (0.05, 0.06, 0.08), rough=0.1)
    roof = material("roof_cream", (0.80, 0.78, 0.70), rough=0.6)
    steel = material("steel_dark", (0.15, 0.15, 0.16), rough=0.5, metal=0.3)
    trim = material("trim_silver", (0.75, 0.75, 0.76), rough=0.3, metal=0.6)
    door_m = material("door_maroon", (0.42, 0.05, 0.07), rough=0.3)
    lamp = material("headlight", (1.0, 0.97, 0.85), rough=0.2, emit=3.0)
    tail = material("taillight", (0.7, 0.02, 0.02), rough=0.2, emit=1.5)
    sign = material("blank_sign", (0.04, 0.04, 0.04), rough=0.4)
    pole_m = material("trolley_steel", (0.3, 0.3, 0.32), rough=0.4, metal=0.5)

    yf, yr = -LENGTH / 2.0, LENGTH / 2.0
    zc = (UNDER_Z + ROOF_Z) / 2.0
    hh = (ROOF_Z - UNDER_Z) / 2.0

    # streamlined body: rounded, tapered, slightly dropped nose and tail
    def end_sections(sign_):
        pts = [(0.0, 0.30, 0.55, -0.30), (0.25, 0.55, 0.72, -0.20), (0.6, 0.76, 0.85, -0.10),
               (1.1, 0.90, 0.94, -0.03), (1.8, 0.98, 0.99, 0.0), (2.6, 1.0, 1.0, 0.0)]
        out = []
        for d, ws, hs, zo in pts:
            y = (yf + d) if sign_ < 0 else (yr - d)
            out.append((y, ws, hs, zo))
        return out
    secs = end_sections(-1) + list(reversed(end_sections(1)))
    body_loft("pcc_body", secs, HW, hh, maroon, cr=0.35, seg=4, zc=zc)

    # cream window band wrapping the sides, wide belt rail below it (silver trim line)
    for sx in (-1, 1):
        box(f"win_band_{sx}", (0.03, LENGTH - 4.6, 1.0), (sx * (HW + 0.005), 0.0, 2.22), cream)
        for k in range(6):
            box(f"win_{sx}_{k}", (0.035, 1.05, 0.82), (sx * (HW + 0.012), -3.75 + k * 1.5, 2.24), glass)
        box(f"belt_rail_{sx}", (0.04, LENGTH - 3.2, 0.07), (sx * (HW + 0.006), 0.0, 1.62), trim)
        box(f"skirt_cream_{sx}", (0.03, LENGTH - 4.2, 0.18), (sx * (HW + 0.004), 0.0, 0.72), cream)

    # front: raked windscreen, blank destination, single headlight, bumper
    ws = box("windscreen", (1.55, 0.06, 0.85), (0.0, yf + 1.05, 2.3), glass)
    ws.rotation_euler = (0.45, 0.0, 0.0)
    box("destination_front", (0.9, 0.05, 0.26), (0.0, yf + 0.62, 2.92), sign)
    cyl("headlight", 0.14, 0.08, (0.0, yf + 0.42, 1.35), lamp, axis="Y", verts=16)
    box("front_bumper", (1.3, 0.12, 0.18), (0.0, yf + 0.12, 0.62), trim)
    # rear window and lights
    rw = box("rear_window", (1.4, 0.05, 0.75), (0.0, yr - 1.0, 2.3), glass)
    rw.rotation_euler = (-0.4, 0.0, 0.0)
    for sx in (-1, 1):
        cyl(f"taillight_{sx}", 0.08, 0.05, (sx * 0.55, yr - 0.3, 1.35), tail, axis="Y", verts=12)
    # roof
    box("pcc_roof", (WIDTH - 0.9, LENGTH - 4.4, 0.12), (0.0, 0.0, ROOF_Z + 0.02), roof)

    # two trucks
    for name, yc in (("bogie_front", -3.9), ("bogie_rear", 3.9)):
        box(f"{name}_frame", (WIDTH - 0.5, 2.4, 0.4), (0.0, yc, 0.5), steel)
        for ay in (-0.9, 0.9):
            for sx in (-1, 1):
                cyl(f"{name}_wheel_{ay}_{sx}", WHEEL_R, 0.11, (sx * (GAUGE / 2.0 + 0.05), yc + ay, WHEEL_R), steel, axis="X", verts=20)

    # right side (-X): front folding doors (two narrow leaves) and centre exit double door
    for leaf, dy in (("a", -0.3), ("b", 0.3)):
        box(f"door_Rfront{leaf}", (0.05, 0.58, 2.05), (-(HW + 0.0), yf + 2.2 + dy, FLOOR_Z + 0.95), door_m)
        box(f"door_Rfront{leaf}_glass", (0.02, 0.4, 1.0), (-(HW + 0.03), yf + 2.2 + dy, FLOOR_Z + 1.35), glass)
        join_named([f"door_Rfront{leaf}"], f"door_Rfront{leaf}")
        box(f"door_Rcentre{leaf}", (0.05, 0.66, 2.05), (-(HW + 0.01), 0.6 + dy, FLOOR_Z + 0.95), door_m)
        box(f"door_Rcentre{leaf}_glass", (0.02, 0.46, 1.0), (-(HW + 0.04), 0.6 + dy, FLOOR_Z + 1.35), glass)
        join_named([f"door_Rcentre{leaf}"], f"door_Rcentre{leaf}")

    # trolley pole on roof centre, angled up toward the rear
    base_y = 0.2
    base_z = ROOF_Z + 0.1
    cyl("trolley_base", 0.28, 0.2, (0.0, base_y, base_z + 0.05), pole_m, verts=16)
    root = empty("trolley_pole")
    tip = (0.0, base_y + POLE_LEN * 0.94, base_z + POLE_LEN * 0.34)
    rod("tp_pole", (0.0, base_y, base_z + 0.15), tip, 0.03, pole_m, verts=8)
    cyl("tp_shoe", 0.065, 0.15, (tip[0], tip[1] + 0.05, tip[2] + 0.03), pole_m, axis="Y", verts=10)
    pole = join_named(["tp_"], "trolley_pole_mesh")
    parent_keep(pole, root)

    merge_static(["door_", "trolley_pole"])


def main():
    args = L.parse_args()
    build()
    finish(args, TRI_BUDGET, "pcc")


if __name__ == "__main__":
    main()
