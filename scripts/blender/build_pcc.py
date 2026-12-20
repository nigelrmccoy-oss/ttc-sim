#!/usr/bin/env python3
"""Build a heritage PCC-style streetcar for the Toronto transit game.

This script creates a 14.0 m long, 2.6 m wide PCC streetcar with two trucks,
trolley pole, and heritage colours. Exports to GLB format.
"""

import os
import sys

# Add the scripts/blender directory to the path so we can import kit
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit as L

def build_pcc():
    """Build the PCC streetcar model."""
    # Reset scene and set units
    L.reset_scene()

    # Create main body structure
    create_body()

    # Create trucks/bogies
    create_trucks()

    # Add trolley pole
    create_trolley_pole()

    # Merge meshes by material and optimize
    merge_meshes()

    # Print triangle count
    print(f"Total triangles: {L.tri_count()}")

def create_body():
    """Create the main body structure of the PCC streetcar."""
    # Main body dimensions (ESTIMATE based on PCC streetcars)
    # Length: 14.0 m, Width: 2.6 m, Height: 3.5 m
    body_length = 14.0
    body_width = 2.6
    body_height = 3.5

    # Create main body shell
    L.box("pcc_body", (body_length, body_width, body_height), (0, 0, body_height/2), "steel_grey")

    # Add streamlined rounded ends (ESTIMATE)
    end_radius = 1.5
    L.cyl("pcc_end_front", radius=end_radius, height=body_width, loc=(0, -body_length/2 + end_radius, body_height/2), mat_name="steel_grey")
    L.cyl("pcc_end_rear", radius=end_radius, height=body_width, loc=(0, body_length/2 - end_radius, body_height/2), mat_name="steel_grey")

    # Add windows (simplified as flat panels)
    window_height = 1.8
    window_width = 0.8
    window_spacing = 1.5

    # Front windows (left side)
    for i in range(4):
        x = -body_width/2 + 0.1
        y = -body_length/2 + 1.0 + i * window_spacing
        z = window_height/2
        L.box(f"pcc_window_front_{i}", (window_width, 0.1, window_height), (x, y, z), "glass_dark")

    # Rear windows (right side)
    for i in range(4):
        x = body_width/2 - 0.1
        y = -body_length/2 + 1.0 + i * window_spacing
        z = window_height/2
        L.box(f"pcc_window_rear_{i}", (window_width, 0.1, window_height), (x, y, z), "glass_dark")

def create_trucks():
    """Create the two trucks/bogies for the PCC streetcar."""
    # Truck dimensions (ESTIMATE)
    truck_length = 2.5
    truck_width = 1.8
    truck_height = 1.2

    # Front truck (truck 1)
    front_truck_loc = (0, -4.0, truck_height/2)  # Positioned near front
    L.box("pcc_truck1_frame", (truck_length, truck_width, truck_height), front_truck_loc, "steel_grey")

    # Rear truck (truck 2)
    rear_truck_loc = (0, 4.0, truck_height/2)  # Positioned near rear
    L.box("pcc_truck2_frame", (truck_length, truck_width, truck_height), rear_truck_loc, "steel_grey")

    # Add wheels to each truck (simplified as cylinders)
    wheel_radius = 0.35
    wheel_width = 0.4

    # Front truck wheels
    L.cyl("pcc_wheel_front_left", radius=wheel_radius, height=wheel_width, loc=(-truck_width/2 + 0.1, -4.0, wheel_radius), mat_name="steel_grey")
    L.cyl("pcc_wheel_front_right", radius=wheel_radius, height=wheel_width, loc=(truck_width/2 - 0.1, -4.0, wheel_radius), mat_name="steel_grey")

    # Rear truck wheels
    L.cyl("pcc_wheel_rear_left", radius=wheel_radius, height=wheel_width, loc=(-truck_width/2 + 0.1, 4.0, wheel_radius), mat_name="steel_grey")
    L.cyl("pcc_wheel_rear_right", radius=wheel_radius, height=wheel_width, loc=(truck_width/2 - 0.1, 4.0, wheel_radius), mat_name="steel_grey")

def create_trolley_pole():
    """Create the trolley pole for the PCC streetcar."""
    # Trolley pole dimensions (ESTIMATE)
    pole_height = 5.0
    pole_radius = 0.1

    # Main pole
    L.cyl("pcc_trolley_pole", radius=pole_radius, height=pole_height, loc=(0, -6.5, pole_height/2), mat_name="steel_grey")

    # Pole base (wider section at bottom)
    base_radius = 0.15
    base_height = 0.3
    L.cyl("pcc_trolley_base", radius=base_radius, height=base_height, loc=(0, -6.5, base_height/2), mat_name="steel_grey")

def merge_meshes():
    """Merge meshes by material to optimize the model."""
    # Merge all objects by material
    L.join_by_material("Collection")

if __name__ == "__main__":
    # Parse command line arguments
    args = L.parse_args()

    # Build the PCC streetcar
    build_pcc()

    # Export the GLB file
    L.export_glb(args.out)

    # Render preview if requested
    if args.preview:
        L.render_preview(args.preview)
