"""New Flyer Xcelsior-style 12 m low-floor bus (tribute design, no trademarks). TTC b08.

Run headless:
  blender --python-exit-code 1 -b -P scripts/blender/build_bus_xcelsior.py -- \
      --out public/models/bus_xcelsior.glb --preview public/models/previews/bus_xcelsior.png

One GLB with three variant root nodes: xd40 (diesel), xde40 (hybrid), xe40 (battery).
Front points Blender -Y (glTF +Z); origin at road level, vehicle centre. Door side is -X.
Public figures: about 12.5 m (41 ft) long, 2.59 m wide (Wikipedia "New Flyer Xcelsior").
Everything else is marked ESTIMATE.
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
LEN = 12.5          # about 41 ft (public figure)
WID = 2.59          # public figure
ROOF_Z = 3.10       # ESTIMATE: roof height (about 3.3 m overall)
FLOOR_Z = 0.34      # ESTIMATE: low floor
SKIRT_Z = 0.32      # ESTIMATE: body bottom
LOWER_TOP = 1.40    # ESTIMATE: top of the livery lower body
BAND_TOP = 2.60     # ESTIMATE: top of the black window band
HW = WID / 2
HL = LEN / 2
FRONT_AXLE = -3.75  # ESTIMATE
REAR_AXLE = 2.45    # ESTIMATE
WHEEL_R = 0.50      # ESTIMATE
DOOR_FRONT_Y = -HL + 1.05   # ESTIMATE: front door
DOOR_MID_Y = 0.15           # ESTIMATE: centre door pair
BUDGET = 120000


def body_shell(y0, y1, tag):
    p = []
    ln = y1 - y0
    yc = (y0 + y1) / 2
    for liv in ("livery_ttc", "livery_grt"):
        p.append(box(tag + "_lower", (WID, ln, LOWER_TOP - SKIRT_Z), (0, yc, (SKIRT_Z + LOWER_TOP) / 2), liv))
    p.append(box(tag + "_band", (WID + 0.012, ln, BAND_TOP - LOWER_TOP), (0, yc, (LOWER_TOP + BAND_TOP) / 2), "window_band"))
    p.append(box(tag + "_upper", (WID, ln, ROOF_Z - 0.12 - BAND_TOP), (0, yc, (BAND_TOP + ROOF_Z - 0.12) / 2), "body_white"))
    p.append(box(tag + "_roof", (WID - 0.1, ln, 0.12), (0, yc, ROOF_Z - 0.06), "roof_grey"))
    p.append(box(tag + "_floor", (WID - 0.1, ln, 0.08), (0, yc, SKIRT_Z - 0.04), "underframe"))
    for s in (-1, 1):  # accent stripe, GRT livery only
        p.append(box(tag + "_accent", (0.012, ln, 0.10), (s * (HW + 0.006), yc, LOWER_TOP - 0.08), "livery_grt"))
    return p


def build_variant(name, kind):
    root = empty(name)
    p = []
    yf, yr = -HL + 0.35, HL - 0.15
    p += body_shell(yf, yr, name)
    p.append(box("bumper_f", (WID, 0.30, 0.42), (0, -HL + 0.15, 0.55), "black_rubber"))
    p.append(box("bumper_r", (WID, 0.15, 0.40), (0, HL - 0.075, 0.55), "black_rubber"))
    # Distinct Xcelsior front: one-piece curved windscreen, black band sweeping up over it,
    # sculpted roof cap at the front. ESTIMATE curvature.
    fy = yf
    curve = [(fy - 0.02, 1.05), (fy - 0.05, 1.60), (fy + 0.02, 2.10), (fy + 0.22, 2.50), (fy + 0.50, 2.72)]
    p.append(panel("windscreen", curve, HW - 0.06, "window_band", 0.03))
    # black surround sweeping up the sides of the windscreen
    for s in (-1, 1):
        p.append(panel("ws_pillar", [(y - 0.0, z) for (y, z) in curve], 0.0, "window_band"))
    p.append(box("front_lower_t", (WID, 0.32, 1.05 - SKIRT_Z), (0, fy - 0.02, (SKIRT_Z + 1.05) / 2), "livery_ttc"))
    p.append(box("front_lower_g", (WID + 0.002, 0.32, 1.05 - SKIRT_Z), (0, fy - 0.02, (SKIRT_Z + 1.05) / 2), "livery_grt"))
    # sculpted roof cap: sloped pod from the top of the windscreen back over the roof
    p.append(panel("roof_cap", [(fy + 0.50, 2.74), (fy + 0.75, ROOF_Z + 0.18), (fy + 2.2, ROOF_Z + 0.20), (fy + 2.6, ROOF_Z + 0.02)], HW - 0.05, "body_white", 0.06))
    p.append(box("dest_sign", (1.5, 0.03, 0.26), (0, fy + 0.62, ROOF_Z + 0.02), "blank_sign", (math.radians(-20), 0, 0)))
    for s in (-1, 1):
        p.append(cyl("headlight", 0.11, 0.04, (s * 0.95, fy - 0.19, 0.80), "headlight", "Y", 16))
        p.append(cyl("indicator", 0.06, 0.04, (s * 1.15, fy - 0.19, 0.98), "indicator", "Y", 12))
    # rear
    ry = HL - 0.15
    p.append(box("rear_face", (WID, 0.02, ROOF_Z - SKIRT_Z), (0, ry + 0.005, (SKIRT_Z + ROOF_Z) / 2), "body_white"))
    p.append(box("rear_window", (1.7, 0.03, 0.75), (0, ry + 0.012, 2.1), "window_band"))
    p.append(box("engine_grille", (1.8, 0.03, 0.8), (0, ry + 0.012, 1.0), "underframe"))
    for s in (-1, 1):
        p.append(box("tail", (0.14, 0.03, 0.50), (s * 1.12, ry + 0.012, 1.1), "taillight"))
    for s in (-1, 1):
        for yy in (-3.6, -1.9, 2.0, 3.6):  # ESTIMATE pillar positions
            p.append(box("pillar", (0.012, 0.07, BAND_TOP - LOWER_TOP), (s * (HW + 0.008), yy, (LOWER_TOP + BAND_TOP) / 2), "body_white"))
    for yy in (FRONT_AXLE, REAR_AXLE):
        for s in (-1, 1):
            p.append(box("arch", (0.02, 1.25, 0.25), (s * (HW + 0.004), yy, 0.95), "black_rubber"))
    for s in (-1, 1):
        p.append(box("mirror_arm", (0.35, 0.04, 0.04), (s * (HW + 0.17), fy + 0.2, 2.50), "black_rubber"))
        p.append(box("mirror", (0.06, 0.18, 0.42), (s * (HW + 0.34), fy + 0.2, 2.35), "black_rubber"))

    # roof equipment, same differences as the Nova: diesel rear A/C + exhaust,
    # hybrid adds a long pod, battery has pods along the roof, no exhaust, front charge port
    if kind == "diesel":
        p.append(box("ac_rear", (1.9, 2.6, 0.28), (0, HL - 2.0, ROOF_Z + 0.14), "pod_grey"))
        p.append(box("exhaust", (0.16, 0.16, 0.55), (HW - 0.25, HL - 0.45, ROOF_Z + 0.2), "underframe"))
    elif kind == "hybrid":
        p.append(box("ac_rear", (1.9, 2.2, 0.26), (0, HL - 1.8, ROOF_Z + 0.13), "pod_grey"))
        p.append(box("hybrid_pod", (2.0, 4.2, 0.32), (0, 0.4, ROOF_Z + 0.16), "pod_grey"))
        p.append(box("exhaust", (0.16, 0.16, 0.55), (HW - 0.25, HL - 0.45, ROOF_Z + 0.2), "underframe"))
    elif kind == "electric":
        for yy in (-1.6, 0.9, 3.4):  # ESTIMATE roof battery pods (behind the front roof cap)
            p.append(box("batt_pod", (2.1, 2.2, 0.32), (0, yy, ROOF_Z + 0.16), "pod_grey"))
        p.append(box("charge_port", (0.03, 0.35, 0.35), (-HW - 0.012, -HL + 2.0, 1.0), "underframe"))

    statics = merge_static(p, name)
    doors = [door("door_R1", -HW, DOOR_FRONT_Y, FLOOR_Z, 2.25, 1.05, 2),
             door("door_R2", -HW, DOOR_MID_Y - 0.55, FLOOR_Z, 2.25, 0.62, 1),
             door("door_R3", -HW, DOOR_MID_Y + 0.55, FLOOR_Z, 2.25, 0.62, 1)]
    wheels = [wheel("wheel_FL", HW - 0.16, FRONT_AXLE, WHEEL_R),
              wheel("wheel_FR", -HW + 0.16, FRONT_AXLE, WHEEL_R),
              wheel("wheel_RL", HW - 0.20, REAR_AXLE, WHEEL_R, 0.55),
              wheel("wheel_RR", -HW + 0.20, REAR_AXLE, WHEEL_R, 0.55)]
    rack = bike_rack(-HL)
    for o in statics + doors + wheels + [rack]:
        parent_keep(o, root)
    return root


def main():
    args = L.parse_args()
    L.reset_scene()
    bus_materials()
    roots = [build_variant("xd40", "diesel"),
             build_variant("xde40", "hybrid"),
             build_variant("xe40", "electric")]
    finish(args, roots, BUDGET, "bus_xcelsior")


main()
