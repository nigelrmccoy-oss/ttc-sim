# Blender Scripts for Toronto Transit Game

This directory contains Blender scripts for generating 3D models used in the Toronto Transit game.

## Setup

Before using any generator script, you must import the shared kit module:

```python
import bpy
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit as L
```

## Available Kit Functions

The kit module provides these commonly used functions:

- `box(name, size, loc, material)` - Create a box mesh
- `cyl(name, r, depth, loc, material, axis='X', segs=16)` - Create a cylinder (also available as `cylinder`)
- `move_to_collection(obj, collection_name)` - Move object to a collection
- `export_glb(path)` - Export scene as glTF binary
- `render_preview(path)` - Render a preview image
- `parse_args()` - Parse command line arguments (--out, --preview)

## Command Pattern

All generator scripts follow this pattern:

```bash
blender --python-exit-code 1 -b -P scripts/blender/build_<name>.py -- --out public/models/<name>.glb --preview public/models/previews/<name>.png
```

## Generators

- `tr_car.py` - Generates subway train cars (existing, uses its own command)

## Model Guidelines

All models should be:
- Generic and unbranded (no logos, wordmarks, or fleet numbers)
- Realistic proportions from public sources
- ESTIMATE dimensions clearly marked for approximations
- Optimized for performance (triangle budget)
- Named nodes for doors, wheels/bogies, and front wheels (for buses)

## Notes

Models use Blender units where 1 unit = 1 metre.
Z-up in Blender, Y-up in exported glTF.
Vehicles have origin at rail/road level, centered, with front pointing -Y (glTF +Z).
