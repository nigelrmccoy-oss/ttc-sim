#!/usr/bin/env python3
"""Build an ALRV-style articulated streetcar and export as GLB.

Usage:
    blender --python-exit-code 1 -b -P scripts/blender/build_alrv.py -- --out public/models/alrv.glb --preview public/models/alrv-preview.png

Public figures: about 23.2 m long, 2.54 m wide, two body sections joined by an articulation
with a bellows over a centre truck (three trucks total), trolley pole, high floor with steps,
doors on the right only: front door, a door pair forward of the articulation and a door pair behind it.
Height ESTIMATE about 3.4 m.
"""

import os
import sys

# Add the script directory to path so we can import kit
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from kit import (
    parse_args,
    reset_scene,
    box,
    cyl,
    mat,
    move_to_collection,
    join_by_material,
    export_glb,
    render_preview,
    tri_count,
)

# ALRV dimensions (public sources and estimates)
ALRV_LENGTH = 23.2  # Total length
ALRV_WIDTH = 2.54   # Width
ALRV_HEIGHT = 3.4   # ESTIMATE height
SECTION_LENGTH = ALRV_LENGTH / 2 - 1.0  # Each section minus articulation overlap
ARTICULATION_GAP = 0.5  # Space between sections
TRUCK_SPACING = 6.0  # Distance between truck centers

def build_alrv():
    """Build the ALRV streetcar model."""
    reset_scene()

    # Create collections for organization
    collections = {
        "body": "alrv_body",
        "trucks": "alrv_trucks",
        "doors": "alrv_doors",
        "trolley": "alrv_trolley",
        "details": "alrv_details",
    }
    for name in collections.values():
        if name not in bpy.data.collections:
            col = bpy.data.collections.new(name)
            bpy.context.scene.collection.children.link(col)

    # Build body sections
    build_body_sections(collections["body"])
    # Build trucks (bogies)
    build_trucks(collections["trucks"])
    # Build doors
    build_doors(collections["doors"])
    # Build trolley pole
    build_trolley_pole(collections["trolley"])
    # Build additional details
    build_details(collections["details"])

    print(f"ALRV built with {tri_count()} triangles")

def build_body_sections(body_col):
    """Build the two body sections of the ALRV."""
    # Body dimensions
    body_width = ALRV_WIDTH
    body_height = ALRV_HEIGHT
    roof_height = body_height * 0.8  # ESTIMATE roof height

    # Section A (front)
    section_a_loc = (0, -SECTION_LENGTH/2, body_height/2)
    build_body_section("section_A", SECTION_LENGTH, body_width, body_height, roof_height, section_a_loc, body_col)

    # Section B (rear)
    section_b_loc = (0, SECTION_LENGTH/2 + ARTICULATION_GAP, body_height/2)
    build_body_section("section_B", SECTION_LENGTH, body_width, body_height, roof_height, section_b_loc, body_col)

    # Articulation bellows
    bellows_loc = (0, 0, body_height/2)
    build_bellows(bellows_loc, body_col)

def build_body_section(name, length, width, height, roof_height, loc, col):
    """Build a single body section."""
    # Main body (box)
    body_box = box(
        f"{name}_body",
        (length, width, height),
        loc,
        "safety_yellow"  # Base colour, will be textured later
    )
    move_to_collection(body_box, col)

    # Roof (flat top)
    roof_loc = (loc[0], loc[1], roof_height + height/2 - roof_height)
    box(
        f"{name}_roof",
        (length * 0.95, width * 0.9, 0.1),  # Slightly smaller than body
        roof_loc,
        "safety_yellow"
    )
    move_to_collection(bpy.context.active_object, col)

    # Windshield (front)
    if "A" in name:  # Only front section has windshield
        windshield_loc = (loc[0], loc[1] - length/2 + 0.5, height * 0.6)
        box(
            f"{name}_windshield",
            (length * 0.3, width * 0.1, height * 0.4),
            windshield_loc,
            "glass_dark"
        )
        move_to_collection(bpy.context.active_object, col)

    # Windows (side)
    window_height = height * 0.5
    window_spacing = length / 6
    for i in range(3):
        window_loc = (
            loc[0] + width/2 - 0.05,
            loc[1] - length/2 + window_spacing * (i + 0.5),
            height/2 - window_height/2
        )
        box(
            f"{name}_window_{i}",
            (width * 0.1, window_spacing * 0.8, window_height),
            window_loc,
            "glass_dark"
        )
        move_to_collection(bpy.context.active_object, col)

    # Steps (high floor)
    if "A" in name:  # Only front section has steps
        step_width = width * 0.8
        step_depth = 0.3
        step_height = 0.2

        # Main step platform
        box(
            f"{name}_step_platform",
            (step_width, step_depth, step_height),
            (loc[0], loc[1] - length/2 + 0.5, height/2 - step_height/2),
            "steel_grey"
        )
        move_to_collection(bpy.context.active_object, col)

        # Step risers
        for i in range(3):
            riser_loc = (
                loc[0],
                loc[1] - length/2 + 0.5 + step_depth * (i + 0.5),
                height/2 - step_height/2 - step_height * (i + 1)
            )
            box(
                f"{name}_step_riser_{i}",
                (step_width, step_depth * 0.8, step_height),
                riser_loc,
                "steel_grey"
            )
            move_to_collection(bpy.context.active_object, col)

def build_bellows(loc, col):
    """Build the articulation bellows between sections."""
    # Bellows dimensions
    bellows_width = ALRV_WIDTH * 0.8
    bellows_height = ALRV_HEIGHT * 0.6
    bellows_depth = ARTICULATION_GAP + 0.2

    # Main bellows body
    cyl(
        "bellows_body",
        radius=bellows_width/2,
        height=bellows_depth,
        loc=loc,
        mat_name="safety_yellow"
    )
    move_to_collection(bpy.context.active_object, col)

    # Bellows folds (simplified)
    fold_height = bellows_height * 0.1
    for i in range(3):
        fold_loc = (
            loc[0],
            loc[1],
            loc[2] - bellows_height/2 + fold_height * (i + 0.5)
        )
        cyl(
            f"bellows_fold_{i}",
            radius=bellows_width/2 * 0.9,
            height=fold_height * 0.8,
            loc=fold_loc,
            mat_name="safety_yellow"
        )
        move_to_collection(bpy.context.active_object, col)

def build_trucks(trucks_col):
    """Build the three trucks (bogies) for the ALRV."""
    # Truck positions
    truck_positions = [
        (-SECTION_LENGTH/2 + 1.0, "front"),  # Front truck under section A
        (0, "centre"),                       # Centre truck at articulation
        (SECTION_LENGTH/2 - 1.0, "rear"),   # Rear truck under section B
    ]

    for y_pos, name in truck_positions:
        truck_loc = (0, y_pos, ALRV_HEIGHT/4)  # Lower than body center
        build_truck(f"bogie_{name}", truck_loc, trucks_col)

def build_truck(name, loc, col):
    """Build a single truck (bogie)."""
    # Truck dimensions
    truck_width = ALRV_WIDTH * 0.6
    truck_length = TRUCK_SPACING * 0.8
    truck_height = ALRV_HEIGHT * 0.2

    # Main truck frame
    frame = box(
        f"{name}_frame",
        (truck_length, truck_width, truck_height),
        loc,
        "steel_grey"
    )
    move_to_collection(frame, col)

    # Wheels (4 wheels per truck)
    wheel_radius = 0.35
    wheel_spacing = truck_length * 0.4
    for i in range(2):  # Two axles
        axle_loc = (
            loc[0],
            loc[1] + (-1 if i == 0 else 1) * wheel_spacing/2,
            loc[2] - wheel_radius
        )
        for j in range(2):  # Two wheels per axle
            wheel_loc = (
                axle_loc[0] + (-1 if j == 0 else 1) * truck_width/3,
                axle_loc[1],
                axle_loc[2]
            )
            cyl(
                f"{name}_wheel_{i}_{j}",
                radius=wheel_radius,
                height=wheel_radius * 0.5,  # Cylinder height represents wheel width
                loc=wheel_loc,
                mat_name="steel_grey"
            )
            move_to_collection(bpy.context.active_object, col)

def build_doors(doors_col):
    """Build the doors for the ALRV."""
    # Door positions (all on right side)
    door_positions = [
        (-SECTION_LENGTH/2 + 1.5, "front"),      # Front door on section A
        (-ARTICULATION_GAP/2 - 0.5, "mid_front"), # Door pair forward of articulation
        (ARTICULATION_GAP/2 + 0.5, "mid_rear"),   # Door pair behind articulation
    ]

    for y_pos, name in door_positions:
        door_loc = (ALRV_WIDTH/2 - 0.05, y_pos, ALRV_HEIGHT/4)  # Slightly inset from body edge
        build_door_pair(f"door_R{name}", door_loc, doors_col)

def build_door_pair(name, loc, col):
    """Build a pair of doors (double doors)."""
    # Door dimensions
    door_width = 1.3
    door_height = 2.0
    door_depth = 0.2

    # Left door
    left_door_loc = (loc[0] - door_width/2, loc[1], loc[2] - door_height/2)
    box(
        f"{name}_left",
        (door_width, door_depth, door_height),
        left_door_loc,
        "steel_grey"
    )
    move_to_collection(bpy.context.active_object, col)

    # Right door
    right_door_loc = (loc[0] + door_width/2, loc[1], loc[2] - door_height/2)
    box(
        f"{name}_right",
        (door_width, door_depth, door_height),
        right_door_loc,
        "steel_grey"
    )
    move_to_collection(bpy.context.active_object, col)

def build_trolley_pole(trolley_col):
    """Build the trolley pole on the rear section."""
    # Trolley pole dimensions
    pole_height = ALRV_HEIGHT * 1.2
    pole_radius = 0.1
    base_width = 0.5
    base_height = 0.3

    # Pole location (on rear section)
    pole_loc = (ALRV_WIDTH/4, SECTION_LENGTH/2 - 1.0, pole_height/2)

    # Base platform
    box(
        "trolley_base",
        (base_width, base_width, base_height),
        (pole_loc[0], pole_loc[1], ALRV_HEIGHT/2 - base_height/2),
        "steel_grey"
    )
    move_to_collection(bpy.context.active_object, trolley_col)

    # Pole (named for animation)
    cyl(
        "trolley_pole",
        radius=pole_radius,
        height=pole_height - base_height,
        loc=pole_loc,
        mat_name="steel_grey"
    )
    move_to_collection(bpy.context.active_object, trolley_col)

    # Wheel at top
    wheel_radius = 0.2
    cyl(
        "trolley_wheel",
        radius=wheel_radius,
        height=wheel_radius * 0.3,
        loc=(pole_loc[0], pole_loc[1], pole_height + wheel_radius),
        mat_name="steel_grey"
    )
    move_to_collection(bpy.context.active_object, trolley_col)

    # Trolley wire (simplified)
    wire_length = 2.0
    cyl(
        "trolley_wire",
        radius=0.01,
        height=wire_length,
        loc=(pole_loc[0], pole_loc[1], pole_height + wheel_radius + wire_length/2),
        mat_name="steel_grey"
    )
    move_to_collection(bpy.context.active_object, trolley_col)

def build_details(details_col):
    """Build additional details for the ALRV."""
    # Headlights (front)
    headlight_radius = 0.15
    headlight_loc = (
        ALRV_WIDTH/2 - 0.2,
        -SECTION_LENGTH/2 + 0.8,
        ALRV_HEIGHT * 0.7
    )
    cyl(
        "headlight_left",
        radius=headlight_radius,
        height=headlight_radius * 0.5,
        loc=headlight_loc,
        mat_name="pipe_yellow"
    )
    move_to_collection(bpy.context.active_object, details_col)

    headlight_loc = (
        -ALRV_WIDTH/2 + 0.2,
        -SECTION_LENGTH/2 + 0.8,
        ALRV_HEIGHT * 0.7
    )
    cyl(
        "headlight_right",
        radius=headlight_radius,
        height=headlight_radius * 0.5,
        loc=headlight_loc,
        mat_name="pipe_yellow"
    )
    move_to_collection(bpy.context.active_object, details_col)

    # Destination sign (blank)
    sign_width = ALRV_WIDTH * 0.6
    sign_height = 0.3
    sign_loc = (
        0,
        -SECTION_LENGTH/2 + 1.5,
        ALRV_HEIGHT * 0.8
    )
    box(
        "destination_sign",
        (sign_width, sign_height, 0.05),
        sign_loc,
        "steel_grey"
    )
    move_to_collection(bpy.context.active_object, details_col)

    # Route number display (blank)
    route_width = 0.2
    route_height = 0.3
    route_loc = (
        ALRV_WIDTH/2 - 0.15,
        -SECTION_LENGTH/2 + 0.8,
        ALRV_HEIGHT * 0.6
    )
    box(
        "route_display",
        (route_width, route_height, 0.05),
        route_loc,
        "steel_grey"
    )
    move_to_collection(bpy.context.active_object, details_col)

    # Side mirrors
    mirror_radius = 0.1
    mirror_loc = (
        ALRV_WIDTH/2 - 0.05,
        -SECTION_LENGTH/2 + 1.5,
        ALRV_HEIGHT * 0.8
    )
    cyl(
        "side_mirror",
        radius=mirror_radius,
        height=mirror_radius * 0.3,
        loc=mirror_loc,
        mat_name="glass_dark"
    )
    move_to_collection(bpy.context.active_object, details_col)

    # Handrails (exterior)
    rail_radius = 0.02
    rail_height = ALRV_HEIGHT * 0.6

    # Front handrail
    cyl(
        "handrail_front",
        radius=rail_radius,
        height=rail_height,
        loc=(ALRV_WIDTH/2 - 0.1, -SECTION_LENGTH/2 + 0.5, rail_height/2),
        mat_name="steel_grey"
    )
    move_to_collection(bpy.context.active_object, details_col)

    # Rear handrail
    cyl(
        "handrail_rear",
        radius=rail_radius,
        height=rail_height,
        loc=(ALRV_WIDTH/2 - 0.1, SECTION_LENGTH/2 - 1.5, rail_height/2),
        mat_name="steel_grey"
    )
    move_to_collection(bpy.context.active_object, details_col)

def merge_by_material():
    """Merge meshes by material to reduce draw calls."""
    # Merge each collection's objects by material
    for col_name in ["alrv_body", "alrv_trucks", "alrv_doors", "alrv_trolley", "alrv_details"]:
        if col_name in bpy.data.collections:
            join_by_material(col_name)

def main():
    """Main entry point."""
    args = parse_args()

    # Build the ALRV
    build_alrv()

    # Merge meshes by material for optimization
    merge_by_material()

    # Export the model
    export_glb(args.out)
    if args.preview:
        render_preview(args.preview)

if __name__ == "__main__":
    main()
