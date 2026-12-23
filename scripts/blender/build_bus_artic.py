"""Articulated 18 m low-floor bus, Nova LFS Artic and Xcelsior XDE60 styles (tribute, no trademarks). TTC b09.

Run headless:
  blender --python-exit-code 1 -b -P scripts/blender/build_bus_artic.py -- \
      --out public/models/bus_artic.glb --preview public/models/previews/bus_artic.png

One GLB with variant root nodes lfs_artic and xde60, each with child nodes section_A
(front section) and section_B (rear section) whose origins sit at the articulation joint
so the game can bend them. Front points Blender -Y (glTF +Z); origin at road level,
vehicle centre. Door side is -X.
Public figure: about 18.3 m (60 ft) long, 2.59 m wide, three axles. Everything else is ESTIMATE.
"""
import math
import os
import sys

import bpy
import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit as L

# ---- shared bus helpers (inlined: each queue step may only create its own script) ----
def material(name, color, metallic=0.0, roughness=0.5, emission=None, strength=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1.0)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = roughness
    if emission:
        b.inputs["Emission Color"].default_value = (*emission, 1.0)
        b.inputs["Emission Strength"].default_value = strength
    m.diffuse_color = (*color, 1.0)
    return m


def bus_materials():
    # Named exactly livery_ttc / livery_grt: Vehicles.ts shows the chosen one and hides the other.
    material("livery_ttc", (0.62, 0.04, 0.05), 0.1, 0.4)         # TTC-style red lower body
    material("livery_grt", (0.05, 0.10, 0.35), 0.1, 0.4)         # GRT-style dark blue lower (ESTIMATE)
    # GRT green accent (ESTIMATE) is painted with livery_grt itself: Vehicles.ts only swaps meshes whose
    # material is exactly livery_ttc or livery_grt, so a separate accent material would never hide.
    material("body_white", (0.90, 0.90, 0.88), 0.05, 0.4)
    material("window_band", (0.015, 0.015, 0.018), 0.0, 0.08)
    material("black_rubber", (0.02, 0.02, 0.02), 0.0, 0.9)
    material("tyre", (0.03, 0.03, 0.03), 0.0, 0.85)
    material("hub", (0.55, 0.56, 0.58), 0.8, 0.35)
    material("underframe", (0.08, 0.08, 0.08), 0.4, 0.7)
    material("roof_grey", (0.55, 0.56, 0.57), 0.2, 0.55)
    material("pod_grey", (0.72, 0.73, 0.74), 0.2, 0.5)
    material("blank_sign", (0.01, 0.01, 0.012), 0.0, 0.3)
    material("headlight", (1.0, 0.97, 0.88), 0.0, 0.2, (1.0, 0.95, 0.82), 5.0)
    material("taillight", (0.5, 0.02, 0.02), 0.0, 0.3, (1.0, 0.05, 0.03), 3.0)
    material("indicator", (0.8, 0.4, 0.05), 0.0, 0.3, (1.0, 0.5, 0.05), 2.0)
    material("steel_grey", (0.4, 0.4, 0.4), 0.6, 0.4)


def box(name, size, loc, mat_name, rot=(0.0, 0.0, 0.0)):
    o = L.box(name, tuple(float(s) for s in size), tuple(loc), mat_name)
    o.rotation_euler = rot
    return o


def cyl(name, r, h, loc, mat_name, axis="Z", verts=20):
    o = L.cyl(name, r=r, h=h, loc=tuple(loc), mat_name=mat_name, verts=verts)
    if axis == "X":
        o.rotation_euler = (0.0, math.pi / 2, 0.0)
    elif axis == "Y":
        o.rotation_euler = (math.pi / 2, 0.0, 0.0)
    return o


def panel(name, pts_yz, half_w, mat_name, thickness=0.03):
    """Thin panel spanning x in [-half_w, half_w] along a polyline of (y, z) points."""
    bm = bmesh.new()
    rings = [[bm.verts.new((-half_w, y, z)), bm.verts.new((half_w, y, z))] for (y, z) in pts_yz]
    for a, b in zip(rings, rings[1:]):
        bm.faces.new((a[0], b[0], b[1], a[1]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    me.materials.append(L.mat(mat_name))
    sol = o.modifiers.new("solid", "SOLIDIFY")
    sol.thickness = thickness
    return o


def empty(name, loc=(0.0, 0.0, 0.0)):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.location = loc
    e.empty_display_size = 0.5
    return e


def _select_only(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply_all(o):
    _select_only(o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.select_set(False)


def set_origin(o, loc):
    bpy.context.scene.cursor.location = loc
    _select_only(o)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    o.select_set(False)


def join(objs, name):
    objs = [o for o in objs if o is not None]
    for o in objs:
        apply_all(o)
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


def parent_keep(child, parent):
    bpy.context.view_layer.update()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()


def wheel(name, x, y, r=0.50, width=0.30):
    """One wheel node (tyre + hub); axle along X, origin at the wheel centre."""
    t = cyl(name, r, width, (x, y, r), "tyre", "X", 24)
    h = cyl(name + "_hub", r * 0.55, width + 0.02, (x, y, r), "hub", "X", 16)
    w = join([t, h], name)
    set_origin(w, (x, y, r))
    return w


def door(name, x_side, y, z0, h, w, leaves=2):
    """Right-side (-X) door node named door_R*; origin at the door centre."""
    parts = []
    lw = w / leaves
    for i in range(leaves):
        cy = y - w / 2 + lw * (i + 0.5)
        parts.append(box(name, (0.04, lw - 0.03, h), (x_side - 0.012, cy, z0 + h / 2), "window_band"))
        parts.append(box(name + "_glass", (0.045, lw - 0.14, h - 0.35), (x_side - 0.016, cy, z0 + h / 2 + 0.08), "window_band"))
    d = join(parts, name)
    set_origin(d, (x_side, y, z0 + h / 2))
    return d


def bike_rack(front_y, z=0.55):
    """Front-mounted two-position bike rack, node bike_rack."""
    y0 = front_y - 0.05
    parts = [box("br_arm", (0.05, 0.75, 0.05), (x, y0 - 0.375, z), "steel_grey") for x in (-0.45, 0.45)]
    parts.append(box("br_bar", (1.1, 0.05, 0.05), (0, y0 - 0.72, z), "steel_grey"))
    parts.append(box("br_bar2", (1.1, 0.05, 0.05), (0, y0 - 0.30, z), "steel_grey"))
    parts += [box("br_div", (0.03, 0.45, 0.12), (x, y0 - 0.5, z + 0.06), "steel_grey") for x in (-0.25, 0.25)]
    return join(parts, "bike_rack")


def merge_static(objs, prefix):
    """Join static meshes per material so each livery stays its own mesh/material."""
    groups = {}
    for o in objs:
        mname = o.data.materials[0].name if o.data.materials else "none"
        groups.setdefault(mname, []).append(o)
    return [join(lst, prefix + "_" + mname) for mname, lst in groups.items()]


def tri_count():
    return sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)


def set_visible(root, visible):
    root.hide_render = not visible
    for c in root.children_recursive:
        c.hide_render = not visible


def finish(args, roots, budget, label):
    total = tri_count()
    print(f"{label}: {total} triangles across {len(roots)} variants (budget {budget})")
    if total > budget:
        print("WARNING: over triangle budget")
    names = sorted(o.name for o in bpy.data.objects)
    print(f"{label}: nodes {names}")
    for r in roots[1:]:
        set_visible(r, False)
    if args.preview:
        L.render_preview(args.preview)
    for r in roots:
        set_visible(r, True)
    L.export_glb(args.out)
    print(f"{label}: wrote {args.out}")
# ---- end shared helpers ----
LEN = 18.3          # about 60 ft (public figure)
WID = 2.59          # public figure
ROOF_Z = 3.10       # ESTIMATE: roof height
FLOOR_Z = 0.34      # ESTIMATE: low floor
SKIRT_Z = 0.32      # ESTIMATE: body bottom
LOWER_TOP = 1.42    # ESTIMATE
BAND_TOP = 2.58     # ESTIMATE
HW = WID / 2
HL = LEN / 2
JOINT_Y = 0.55      # ESTIMATE: articulation joint slightly behind centre
BELLOWS = 0.75      # ESTIMATE: half-length of the bellows around the joint
FRONT_AXLE = -5.9   # ESTIMATE
MID_AXLE = -1.3     # ESTIMATE: centre axle on the front section
REAR_AXLE = 5.6     # ESTIMATE: drive axle at rear
WHEEL_R = 0.50      # ESTIMATE
BUDGET = 120000


def shell(y0, y1, tag):
    p = []
    ln = y1 - y0
    yc = (y0 + y1) / 2
    for liv in ("livery_ttc", "livery_grt"):
        p.append(box(tag + "_lower", (WID, ln, LOWER_TOP - SKIRT_Z), (0, yc, (SKIRT_Z + LOWER_TOP) / 2), liv))
    p.append(box(tag + "_band", (WID + 0.012, ln, BAND_TOP - LOWER_TOP), (0, yc, (LOWER_TOP + BAND_TOP) / 2), "window_band"))
    p.append(box(tag + "_upper", (WID, ln, ROOF_Z - 0.12 - BAND_TOP), (0, yc, (BAND_TOP + ROOF_Z - 0.12) / 2), "body_white"))
    p.append(box(tag + "_roof", (WID - 0.1, ln, 0.12), (0, yc, ROOF_Z - 0.06), "roof_grey"))
    p.append(box(tag + "_floor", (WID - 0.1, ln, 0.08), (0, yc, SKIRT_Z - 0.04), "underframe"))
    for s in (-1, 1):
        p.append(box(tag + "_accent", (0.012, ln, 0.10), (s * (HW + 0.006), yc, LOWER_TOP - 0.08), "livery_grt"))
    for yy in [y0 + 1.2 + 1.7 * k for k in range(int((ln - 2.0) / 1.7))]:  # ESTIMATE pillar spacing
        for s in (-1, 1):
            p.append(box("pillar", (0.012, 0.07, BAND_TOP - LOWER_TOP), (s * (HW + 0.008), yy, (LOWER_TOP + BAND_TOP) / 2), "body_white"))
    return p


def bellows(tag):
    """Accordion bellows around the joint: dark rubber rings, slightly inset."""
    p = []
    n = 7
    for k in range(n):
        yy = JOINT_Y - BELLOWS + (2 * BELLOWS) * (k + 0.5) / n
        w = WID - (0.10 if k % 2 == 0 else 0.22)
        p.append(box("bellows", (w, 2 * BELLOWS / n * 0.8, ROOF_Z - SKIRT_Z - 0.05), (0, yy, (SKIRT_Z + ROOF_Z) / 2), "black_rubber"))
    return p


def build_variant(name, style):
    root = empty(name)
    sec_a = empty("section_A", (0.0, JOINT_Y, 0.0))
    sec_b = empty("section_B", (0.0, JOINT_Y, 0.0))
    fy = -HL + (0.25 if style == "lfs" else 0.35)
    ry = HL - 0.15
    a, b = [], []
    a += shell(fy, JOINT_Y - BELLOWS, name + "_A")
    b += shell(JOINT_Y + BELLOWS, ry, name + "_B")
    # bellows ride with the front section
    a += bellows(name)
    # front end
    a.append(box("bumper_f", (WID, 0.27, 0.40), (0, -HL + 0.13, 0.55), "black_rubber"))
    if style == "lfs":
        a.append(panel("windscreen", [(fy - 0.005, 1.25), (fy + 0.12, 2.55)], HW - 0.08, "window_band"))
        a.append(box("front_top", (WID, 0.25, ROOF_Z - 2.55), (0, fy + 0.125, (2.55 + ROOF_Z) / 2), "body_white"))
        a.append(box("dest_sign", (1.6, 0.03, 0.32), (0, fy + 0.10, 2.78), "blank_sign"))
        nose = 0.0
        flo = 1.25
    else:
        curve = [(fy - 0.02, 1.05), (fy - 0.05, 1.60), (fy + 0.02, 2.10), (fy + 0.22, 2.50), (fy + 0.50, 2.72)]
        a.append(panel("windscreen", curve, HW - 0.06, "window_band", 0.03))
        a.append(panel("roof_cap", [(fy + 0.50, 2.74), (fy + 0.75, ROOF_Z + 0.18), (fy + 2.2, ROOF_Z + 0.20), (fy + 2.6, ROOF_Z + 0.02)], HW - 0.05, "body_white", 0.06))
        a.append(box("dest_sign", (1.5, 0.03, 0.26), (0, fy + 0.62, ROOF_Z + 0.02), "blank_sign", (math.radians(-20), 0, 0)))
        nose = 0.17
        flo = 1.05
    a.append(box("front_lower_t", (WID, 0.27, flo - SKIRT_Z), (0, fy - nose, (SKIRT_Z + flo) / 2), "livery_ttc"))
    a.append(box("front_lower_g", (WID + 0.002, 0.27, flo - SKIRT_Z), (0, fy - nose, (SKIRT_Z + flo) / 2), "livery_grt"))
    for s in (-1, 1):
        a.append(cyl("headlight", 0.11, 0.04, (s * 0.95, fy - nose - 0.01, 0.82), "headlight", "Y", 16))
        a.append(cyl("indicator", 0.06, 0.04, (s * 1.15, fy - nose - 0.01, 1.0), "indicator", "Y", 12))
        a.append(box("mirror_arm", (0.35, 0.04, 0.04), (s * (HW + 0.17), fy + 0.15, 2.48), "black_rubber"))
        a.append(box("mirror", (0.06, 0.18, 0.42), (s * (HW + 0.34), fy + 0.15, 2.32), "black_rubber"))
    # rear end
    b.append(box("bumper_r", (WID, 0.15, 0.40), (0, HL - 0.075, 0.55), "black_rubber"))
    b.append(box("rear_face", (WID, 0.02, ROOF_Z - SKIRT_Z), (0, ry + 0.005, (SKIRT_Z + ROOF_Z) / 2), "body_white"))
    b.append(box("rear_window", (1.6, 0.03, 0.7), (0, ry + 0.012, 2.1), "window_band"))
    b.append(box("engine_grille", (1.8, 0.03, 0.8), (0, ry + 0.012, 1.0), "underframe"))
    for s in (-1, 1):
        b.append(box("tail", (0.14, 0.03, 0.45), (s * 1.12, ry + 0.012, 1.1), "taillight"))
    for yy in (FRONT_AXLE, MID_AXLE):
        for s in (-1, 1):
            a.append(box("arch", (0.02, 1.25, 0.25), (s * (HW + 0.004), yy, 0.95), "black_rubber"))
    for s in (-1, 1):
        b.append(box("arch", (0.02, 1.25, 0.25), (s * (HW + 0.004), REAR_AXLE, 0.95), "black_rubber"))
    # roof equipment: LFS Artic is diesel (rear A/C, exhaust); XDE60 is hybrid (adds long pod)
    b.append(box("ac_rear", (1.9, 2.4, 0.28), (0, HL - 1.9, ROOF_Z + 0.14), "pod_grey"))
    b.append(box("exhaust", (0.16, 0.16, 0.55), (HW - 0.25, HL - 0.45, ROOF_Z + 0.2), "underframe"))
    if style == "xde":
        a.append(box("hybrid_pod", (2.0, 4.0, 0.32), (0, -3.2, ROOF_Z + 0.16), "pod_grey"))  # ESTIMATE

    sa = merge_static(a, name + "_A")
    sb = merge_static(b, name + "_B")
    # three door sets on the right: front door (A), centre door (A, ahead of the joint), rear door (B)
    d1 = door("door_R1", -HW, -HL + 1.05, FLOOR_Z, 2.25, 1.05, 2)
    d2 = door("door_R2", -HW, -3.3, FLOOR_Z, 2.25, 1.20, 2)   # ESTIMATE
    d3 = door("door_R3", -HW, 3.6, FLOOR_Z, 2.25, 1.20, 2)    # ESTIMATE
    wa = [wheel("wheel_FL", HW - 0.16, FRONT_AXLE, WHEEL_R),
          wheel("wheel_FR", -HW + 0.16, FRONT_AXLE, WHEEL_R),
          wheel("wheel_ML", HW - 0.20, MID_AXLE, WHEEL_R, 0.55),
          wheel("wheel_MR", -HW + 0.20, MID_AXLE, WHEEL_R, 0.55)]
    wb = [wheel("wheel_RL", HW - 0.20, REAR_AXLE, WHEEL_R, 0.55),
          wheel("wheel_RR", -HW + 0.20, REAR_AXLE, WHEEL_R, 0.55)]
    rack = bike_rack(-HL)
    for o in sa + [d1, d2] + wa + [rack]:
        parent_keep(o, sec_a)
    for o in sb + [d3] + wb:
        parent_keep(o, sec_b)
    parent_keep(sec_a, root)
    parent_keep(sec_b, root)
    return root


def main():
    args = L.parse_args()
    L.reset_scene()
    bus_materials()
    roots = [build_variant("lfs_artic", "lfs"),
             build_variant("xde60", "xde")]
    finish(args, roots, BUDGET, "bus_artic")


main()
