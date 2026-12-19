# Lights, cameras, render settings, save. Executed in build_line.py's namespace.
from mathutils import Vector as _V

# world + lights
w = bpy.data.worlds.get('WORLD-factory') or bpy.data.worlds.new('WORLD-factory')
sc.world = w
w.use_nodes = True
nt = w.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
out = nt.nodes.new('ShaderNodeOutputWorld')
bg = nt.nodes.new('ShaderNodeBackground')
bg.inputs['Color'].default_value = (0.78, 0.80, 0.83, 1)
bg.inputs['Strength'].default_value = 0.7
nt.links.new(bg.outputs['Background'], out.inputs['Surface'])


def area(name, loc, size, power, color=(1, 0.97, 0.92), rot=(0, 0, 0)):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.shape = 'RECTANGLE'
    ld.size, ld.size_y = size
    ld.energy = power
    ld.color = color
    o = bpy.data.objects.new(name, ld)
    C['LIGHTING'].objects.link(o)
    o.location = loc
    o.rotation_euler = rot
    return o


for i, x in enumerate((-3.0, -1.4, 0.2, 1.7)):  # overhead LED high-bay strips
    area(f'LGT-ceiling_strip_{i + 1:02d}', (x, 0.4, 3.6), (1.6, 0.35), 520, (1.0, 0.98, 0.95))
area('LGT-key_softbox', (-0.6, -2.6, 2.6), (2.0, 1.2), 380, (1.0, 0.96, 0.90), rot=(math.radians(60), 0, 0))
area('LGT-rim', (1.8, 2.8, 2.4), (1.5, 1.0), 220, (0.85, 0.92, 1.0), rot=(math.radians(-60), 0, math.radians(20)))
sun_d = bpy.data.lights.new('LGT-sun_window', 'SUN')
sun_d.energy = 1.6
sun_d.angle = math.radians(4)
sun = bpy.data.objects.new('LGT-sun_window', sun_d)
C['LIGHTING'].objects.link(sun)
sun.rotation_euler = (math.radians(50), math.radians(-25), math.radians(-35))

# cameras
def cam(name, loc, target, lens=35, ortho=None):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.clip_start = 0.02
    if ortho:
        cd.type = 'ORTHO'
        cd.ortho_scale = ortho
    o = bpy.data.objects.new(name, cd)
    C['CAMERAS'].objects.link(o)
    o.location = loc
    d = _V(target) - _V(loc)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return o


cam('CAM-overview', (-4.6, -4.4, 3.1), (-0.9, 0.6, 0.8), 30)
cam('CAM-filler_front', (0.15, -2.3, 1.55), (0.0, 0.15, 1.30), 35)
cam('CAM-nozzle_closeup', (0.45, -0.80, 1.30), (0.0, 0.02, 1.12), 40)
cam('CAM-alignment_front_ortho', (0.0, -2.0, 1.16), (0.0, 0.0, 1.16), ortho=0.60)
cam('CAM-ibc_pump', (-0.9, -1.2, 1.9), (-2.5, 1.1, 0.6), 28)
cam('CAM-cabinet_hmi', (0.9, -1.0, 1.45), (1.55, 0.42, 1.15), 35)
cam('CAM-rear_three_quarter', (2.6, 3.4, 2.6), (-0.8, 0.4, 0.9), 28)
sc.camera = bpy.data.objects['CAM-overview']

# render settings (EEVEE, fast on GTX 1650)
for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
    try:
        sc.render.engine = eng
        break
    except TypeError:
        pass
ee = sc.eevee
for attr, val in (('taa_render_samples', 64), ('use_raytracing', True), ('use_shadows', True),
                  ('shadow_ray_count', 2), ('use_gtao', True)):
    try:
        setattr(ee, attr, val)
    except Exception:
        pass
sc.render.resolution_x, sc.render.resolution_y = 1600, 900
sc.render.film_transparent = False
try:
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    sc.view_settings.exposure = -0.35
except Exception:
    pass

# custom props for Unity (exported as extras)
for k, o in enumerate(BOTTLES, start=1):
    o['fg_role'] = 'bottle'; o['fg_index'] = k
for k, r in enumerate(NOZ_ROOTS, start=1):
    r['fg_role'] = 'nozzle'; r['fg_index'] = k; r['fg_pitch_m'] = D['pitch']
bpy.data.objects['GEO-ibc_liquid_level']['fg_role'] = 'ibc_level_scale_z'
bpy.data.objects['GEO-nozzle_carriage']['fg_role'] = 'nozzle_lift_moves_z'
bpy.data.objects['GEO-conveyor_belt']['fg_role'] = 'belt_scroll_uv_v'
for nm in ('exit', 'entry'):
    bpy.data.objects[f'GEO-stopper_{nm}_rod']['fg_role'] = f'stopper_{nm}_moves_y'

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
stats = dict(objects=len(bpy.data.objects), meshes=len(bpy.data.meshes),
             tris=sum(sum(len(p.vertices) - 2 for p in m.polygons) for m in bpy.data.meshes),
             materials=len(bpy.data.materials))
print('FG_BUILD_OK', OUT, stats)
