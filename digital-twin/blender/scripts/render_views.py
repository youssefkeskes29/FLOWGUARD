"""Render every CAM-* (or the ones listed after --) to ../renders/<cam>.png
    blender -b flowguard_line.blend -P render_views.py -- [CAM-a CAM-b ...] [--scale 50]
"""
import bpy, os, sys
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
scale = 100
if '--scale' in args:
    i = args.index('--scale'); scale = int(args[i + 1]); del args[i:i + 2]
out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'renders')
os.makedirs(out_dir, exist_ok=True)
sc = bpy.context.scene
sc.render.resolution_percentage = scale
cams = [o for o in bpy.data.objects if o.type == 'CAMERA' and (not args or o.name in args)]
for c in cams:
    sc.camera = c
    sc.render.filepath = os.path.join(out_dir, c.name + '.png')
    bpy.ops.render.render(write_still=True)
    print('FG_RENDER', sc.render.filepath)
