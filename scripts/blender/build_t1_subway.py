#!/usr/bin/env python3
"""Build a T1-style Toronto subway car (TTC 905, Line 2) and export GLB with t1_cab and t1_mid nodes.

Usage:
    blender --python-exit-code 1 -b -P scripts/blender/build_t1_subway.py -- \
        --out public/models/t1_subway.glb --preview public/models/previews/t1_subway.png

Public figures (Wikipedia "T1 (Toronto subway)"): about 23 m long, 3.14 m wide, stainless steel body
with red window band / door accents, four double doors per side, two trucks, third-rail shoes.
Height about 3.65 m (ESTIMATE). One GLB holds two variants as root nodes:
  t1_cab - cab car: flat front with centre emergency door, two windscreens, blank destination panel
  t1_mid - intermediate car without cab (flat ends with gangway doors)
Vehicles.ts picks them up by name; Train.ts uses the cab model for the end cars and mid for the rest.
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

LENGTH = 23.0       # m, Wikipedia "T1 (Toronto subway)"
WIDTH = 3.14        # m, Wikipedia "T1 (Toronto subway)"
ROOF_Z = 3.65       # ESTIMATE: roof height above rail
FLOOR_Z = 1.10      # ESTIMATE: level boarding at platform height
UNDER_Z = 0.85      # ESTIMATE: bottom of carbody
WHEEL_R = 0.355     # ESTIMATE
GAUGE = 1.495       # documented TTC gauge
TRI_BUDGET = 120_000
HW = WIDTH / 2.0

DOOR_YC = (-7.2, -2.4, 2.4, 7.2)   # ESTIMATE: four door pairs per side
DOOR_W = 1.3                       # ESTIMATE


def mats():
    return {
        "steel": material("stainless", (0.72, 0.73, 0.75), rough=0.35, metal=0.6),
        "door": material("stainless_door", (0.66, 0.67, 0.69), rough=0.35, metal=0.6),
        "red": material("red_band", (0.62, 0.05, 0.06), rough=0.4),
        "glass": material("glass_dark", (0.05, 0.06, 0.08), rough=0.1),
        "roof": material("roof_grey", (0.55, 0.56, 0.57), rough=0.6),
        "under": material("underframe", (0.12, 0.12, 0.13), rough=0.6),
        "rubber": material("black_rubber", (0.05, 0.05, 0.05), rough=0.9),
        "lamp": material("headlight", (1.0, 0.97, 0.85), rough=0.2, emit=3.0),
        "tail": material("taillight", (0.7, 0.02, 0.02), rough=0.2, emit=1.5),
        "sign": material("blank_sign", (0.04, 0.04, 0.04), rough=0.4),
    }


def build_variant(tag, cab, m):
    """Build one car. tag prefixes every object; cab=True adds the cab front at -Y."""
    yf, yr = -LENGTH / 2.0, LENGTH / 2.0
    zc = (UNDER_Z + ROOF_Z) / 2.0
    hh = (ROOF_Z - UNDER_Z) / 2.0
    if cab:
        secs = [(yf, 0.97, 0.98, 0.0), (yf + 0.6, 1.0, 1.0, 0.0), (yr - 0.3, 1.0, 1.0, 0.0), (yr, 0.98, 0.99, 0.0)]
    else:
        secs = [(yf, 0.98, 0.99, 0.0), (yf + 0.3, 1.0, 1.0, 0.0), (yr - 0.3, 1.0, 1.0, 0.0), (yr, 0.98, 0.99, 0.0)]
    body_loft(f"{tag}_body", secs, HW, hh, m["steel"], cr=0.18, zc=zc)
    box(f"{tag}_roof", (WIDTH - 0.6, LENGTH - 0.8, 0.08), (0.0, 0.0, ROOF_Z + 0.02), m["roof"])
    box(f"{tag}_underframe", (WIDTH - 0.6, LENGTH - 2.0, 0.35), (0.0, 0.0, UNDER_Z - 0.15), m["under"])
    # roof AC units (ESTIMATE placement)
    for y in (-5.0, 5.0):
        box(f"{tag}_ac_{y}", (1.9, 3.2, 0.22), (0.0, y, ROOF_Z + 0.15), m["roof"])

    for sx in (-1, 1):
        side = "L" if sx > 0 else "R"
        # red stripe below the windows along the side, broken by doors
        box(f"{tag}_stripe_{side}", (0.025, LENGTH - 0.8, 0.22), (sx * (HW + 0.004), 0.0, 1.62), m["red"])
        # windows between doors
        edges = [yf + (1.6 if cab else 0.6)] + [d for y in DOOR_YC for d in (y - DOOR_W / 2 - 0.1, y + DOOR_W / 2 + 0.1)] + [yr - 0.6]
        for k in range(0, len(edges), 2):
            a, b = edges[k], edges[k + 1]
            if b - a > 0.4:
                box(f"{tag}_win_{side}_{k}", (0.03, b - a - 0.2, 0.95), (sx * (HW + 0.006), (a + b) / 2.0, 2.3), m["glass"])
        # doors: four double doors per side, red accent strip on each leaf
        for n, yc in enumerate(DOOR_YC, start=1):
            suffix = "" if cab else "m"
            for leaf, dy in (("a", -DOOR_W / 4.0), ("b", DOOR_W / 4.0)):
                nm = f"door_{side}{n}{leaf}{suffix}"
                box(nm, (0.05, DOOR_W / 2.0 - 0.02, 1.95), (sx * (HW + 0.012), yc + dy, FLOOR_Z + 0.98), m["door"])
                box(nm + "_glass", (0.02, DOOR_W / 2.0 - 0.18, 0.9), (sx * (HW + 0.04), yc + dy, FLOOR_Z + 1.3), m["glass"])
                box(nm + "_red", (0.02, DOOR_W / 2.0 - 0.06, 0.12), (sx * (HW + 0.04), yc + dy, FLOOR_Z + 0.25), m["red"])

    # ends
    if cab:
        # flat front: centre emergency door, two windscreens, blank destination panel
        box(f"{tag}_emergency_door", (0.75, 0.04, 1.95), (0.0, yf - 0.01, FLOOR_Z + 0.98), m["door"])
        for sx in (-1, 1):
            box(f"{tag}_windscreen_{sx}", (0.85, 0.04, 0.9), (sx * 0.95, yf - 0.01, 2.35), m["glass"])
        box(f"{tag}_destination", (0.8, 0.04, 0.28), (0.0, yf - 0.01, 3.25), m["sign"])
        for sx in (-1, 1):
            cyl(f"{tag}_headlight_{sx}", 0.11, 0.05, (sx * 1.05, yf - 0.02, 1.35), m["lamp"], axis="Y", verts=14)
            cyl(f"{tag}_taillight_{sx}", 0.07, 0.05, (sx * 1.3, yf - 0.02, 1.35), m["tail"], axis="Y", verts=12)
        box(f"{tag}_anticlimber", (2.2, 0.15, 0.18), (0.0, yf - 0.05, 0.95), m["under"])
    else:
        box(f"{tag}_gangway_front", (0.9, 0.06, 2.0), (0.0, yf - 0.06, FLOOR_Z + 1.0), m["rubber"])
        box(f"{tag}_gangway_front_door", (0.7, 0.04, 1.9), (0.0, yf - 0.02, FLOOR_Z + 0.95), m["door"])
    # rear end: gangway
    box(f"{tag}_gangway_rear", (0.9, 0.06, 2.0), (0.0, yr + 0.06, FLOOR_Z + 1.0), m["rubber"])
    box(f"{tag}_gangway_rear_door", (0.7, 0.04, 1.9), (0.0, yr + 0.02, FLOOR_Z + 0.95), m["door"])

    # two trucks with third-rail shoes
    for bname, yc in (("front", -7.6), ("rear", 7.6)):
        box(f"{tag}_bogie_{bname}", (WIDTH - 0.6, 3.0, 0.45), (0.0, yc, 0.62), m["under"])
        for ay in (-1.05, 1.05):
            cyl(f"{tag}_axle_{bname}_{ay}", 0.06, GAUGE + 0.1, (0.0, yc + ay, WHEEL_R), m["under"], axis="X", verts=8)
            for sx in (-1, 1):
                cyl(f"{tag}_wheel_{bname}_{ay}_{sx}", WHEEL_R, 0.12, (sx * (GAUGE / 2.0 + 0.06), yc + ay, WHEEL_R), m["under"], axis="X", verts=20)
        for sx in (-1, 1):
            box(f"{tag}_shoe_{bname}_{sx}", (0.35, 0.5, 0.08), (sx * (HW - 0.05), yc, 0.2), m["under"])
            box(f"{tag}_shoebeam_{bname}_{sx}", (0.12, 2.6, 0.12), (sx * (HW - 0.25), yc, 0.45), m["rubber"])


def organize_variant(tag, root_name):
    """Join static meshes of this variant by material; keep door leaves separate; parent all to root."""
    objs = [o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith(tag + "_")]
    door_names = [o.name for o in bpy.data.objects if o.type == "MESH" and o.name.startswith("door_") and o.get("variant") == tag]
    groups = {}
    for o in objs:
        key = tuple(sorted(s.name for s in o.data.materials if s)) or ("none",)
        groups.setdefault(key, []).append(o)
    root = bpy.data.objects[root_name]
    made = []
    for key, grp in groups.items():
        made.append(join_group(grp, f"{root_name}_{key[0]}"))
    # doors: join each leaf with its glass and red strip (leaf name is a prefix of its details)
    leaves = sorted({n.split("_glass")[0].split("_red")[0] for n in door_names})
    for leaf in leaves:
        parts = [bpy.data.objects[n] for n in door_names if n == leaf or n.startswith(leaf + "_")]
        made.append(join_group(parts, leaf))
    for o in made:
        parent_keep(o, root)
    return root


def build():
    L.reset_scene()
    m = mats()
    empty("t1_cab")
    build_variant("cab", True, m)
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name.startswith("door_"):
            o["variant"] = "cab"
    empty("t1_mid")
    build_variant("mid", False, m)
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name.startswith("door_") and "variant" not in o:
            o["variant"] = "mid"
    apply_transforms()
    organize_variant("cab", "t1_cab")
    organize_variant("mid", "t1_mid")


def main():
    args = L.parse_args()
    build()
    finish(args, TRI_BUDGET, "t1_subway")


if __name__ == "__main__":
    main()
