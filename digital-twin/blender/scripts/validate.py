"""Numeric checks on the built .blend and on the exported assembled GLB.
    blender -b flowguard_line.blend -P validate.py -- <assets dir>
"""
import bpy, sys, os, json, re
from mathutils import Vector
out = sys.argv[sys.argv.index('--') + 1]
r = {}
ob = bpy.data.objects
noz = sorted([o for o in ob if re.fullmatch(r'NOZZLE_0\d', o.name)], key=lambda o: o.name)
bot = sorted([o for o in ob if re.fullmatch(r'GEO-bottle_0\d', o.name)], key=lambda o: o.name)
r['nozzles'] = len(noz)
r['bottles'] = len(bot)
r['bottle_mesh_shared'] = len({b.data.name for b in bot}) == 1
r['alignment_mm'] = [dict(n=k + 1, dx=round((n.matrix_world.translation.x - b.matrix_world.translation.x) * 1000, 3),
                          dy=round((n.matrix_world.translation.y - b.matrix_world.translation.y) * 1000, 3),
                          tip_to_mouth=round((n.matrix_world.translation.z - b.matrix_world.translation.z - 0.27) * 1000, 1))
                     for k, (n, b) in enumerate(zip(noz, bot))]
xs = [n.matrix_world.translation.x for n in noz]
r['pitch_mm'] = [round((xs[i] - xs[i + 1]) * 1000, 2) for i in range(5)]
r['no_material'] = [o.name for o in ob if o.type == 'MESH' and (not o.data.materials or any(m is None for m in o.data.materials))]
r['bad_names'] = [o.name for o in ob if re.search(r'\.\d{3}$', o.name)]
r['non_unit_scale'] = [o.name for o in ob if o.type == 'MESH' and any(abs(s - 1) > 1e-6 for s in o.scale)]
r['rotated_meshes'] = [o.name for o in ob if o.type == 'MESH' and any(abs(a) > 1e-6 for a in o.rotation_euler)]
# bottle 1 vs exit stopper pad (contact expected), stopper/belt heights
bpy.context.view_layer.update()
def bbox(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return [min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)]
pad = bbox(ob['GEO-stopper_exit_rod'])
b1 = bbox(ob['GEO-bottle_01'])
r['exit_stopper_gap_mm'] = round((pad[0][0] - b1[1][0]) * 1000, 2) if pad[1][0] > b1[1][0] else 'check'
r['bottle_base_on_belt_mm'] = round((b1[0][2] - bbox(ob['GEO-conveyor_belt'])[1][2]) * 1000, 2)
# pipe connections: supply pipe end -> manifold inlet ; suction start -> IBC valve
sup = ob['GEO-pipe_supply_main']
vs = [sup.matrix_world @ v.co for v in sup.data.vertices]
man = bbox(ob['GEO-manifold_distributor'])
r['pipe_to_manifold_gap_mm'] = round((man[0][0] - max(v.x for v in vs if abs(v.z - 1.82) < 0.03 and abs(v.y - 0.18) < 0.03)) * 1000, 1)
valve = bbox(ob['GEO-ibc_outlet_valve'])
r['ibc_valve_to_pipe_gap_mm'] = round((min(v.x for v in vs if v.z < 0.4 and v.x < -2.0) - valve[1][0]) * 1000, 1)
pump = bbox(ob['GEO-pump_body'])
r['pump_suction_gap_mm'] = round((pump[0][0] - max(v.x for v in vs if v.z < 0.4 and v.x < -2.0)) * 1000, 1)
r['tris_total'] = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in ob if o.type == 'MESH')
# re-import the assembled GLB in a clean scene and count parts
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(out, 'Models', 'FG_Factory_Assembled.glb'))
names = [o.name for o in bpy.data.objects]
r['glb_nozzle_roots'] = len([n for n in names if re.fullmatch(r'NOZZLE_0\d', n)])
r['glb_bottles'] = len([n for n in names if re.fullmatch(r'GEO-bottle_0\d', n)])
r['glb_objects'] = len(names)
r['glb_materials'] = len(bpy.data.materials)
r['glb_extras_sample'] = dict(bpy.data.objects['NOZZLE_01'].items()) if 'NOZZLE_01' in bpy.data.objects else None
with open(os.path.join(out, 'Exports', 'validation_report.json'), 'w') as f:
    json.dump(r, f, indent=1, default=str)
print('FG_VALID', json.dumps(r, default=str))
