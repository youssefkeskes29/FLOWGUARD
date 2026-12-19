"""Rebuild the 6 filling nozzles and add the two bottle sensors.
    blender -b flowguard_line.blend -P nozzles_sensors_v1.py
Nozzle: long thin stainless lance hanging from the carriage, valve body + pink product hose
at the top, a centring bell just above the bottle mouth. A thin inner tip (GEO-nozzle_0k_tip) is
hidden inside the lance; Unity slides it into the bottle (bottom-up filling).
Parts are NOT parented in Blender (FBX loses the axis conversion under empties): Unity parents them
to GEO-nozzle_carriage at runtime.
Sensors: photo-cell on an orange articulated (Loc-Line) hose, one at the
entry verrin (counts the 6 bottles) and one at the exit verrin (sees the first bottle).
Sizes are visual estimates, not measured.
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix

D = bpy.data


def mat(name, rgb, metal=0.0, rough=0.5, emit=None):
    m = D.materials.get(name) or D.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = 1.0
    return m


steel = (D.objects['GEO-nozzle_01_tube'].active_material if 'GEO-nozzle_01_tube' in D.objects else None) \
    or mat('MAT-steel_brushed_v1', (0.62, 0.63, 0.64), 1.0, 0.3)
pink = (D.objects['GEO-nozzle_01_hose'].active_material if 'GEO-nozzle_01_hose' in D.objects else None) \
    or mat('MAT-hose_pink_v1', (0.95, 0.45, 0.65), 0.0, 0.4)
ring_m = mat('MAT-nozzle_status_ring', (0.1, 0.8, 0.3), 0.0, 0.4)
orange = mat('MAT-locline_orange', (0.95, 0.33, 0.05), 0.0, 0.45)
red = mat('MAT-sensor_red', (0.78, 0.05, 0.04), 0.0, 0.35)
black = mat('MAT-sensor_black', (0.03, 0.03, 0.03), 0.0, 0.5)
led = mat('MAT-sensor_led', (0.2, 0.05, 0.02), 0.0, 0.3, emit=(0.0, 0.0, 0.0))


def link(ob, coll, parent=None, material=None):
    coll.objects.link(ob)
    if material:
        ob.data.materials.append(material)
    if parent:
        ob.parent = parent
        ob.matrix_parent_inverse = parent.matrix_world.inverted()
    return ob


def cyl(name, x, y, z0, z1, r, coll, parent, material, r_top=None, seg=24):
    me = D.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r_top is None else r_top, depth=z1 - z0)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector((x, y, (z0 + z1) / 2)))
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me); bm.free()
    return link(D.objects.new(name, me), coll, parent, material)


def box(name, c, s, coll, parent, material):
    me = D.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(s), verts=bm.verts)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(c))
    bm.to_mesh(me); bm.free()
    return link(D.objects.new(name, me), coll, parent, material)


def tube_curve(name, pts, r, coll, parent, material):
    cu = D.curves.new(name, 'CURVE')
    cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 3; cu.use_fill_caps = True
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'
    ob = D.objects.new(name + '_crv', cu)
    coll.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = D.meshes.new_from_object(ob.evaluated_get(dg))
    D.objects.remove(ob); D.curves.remove(cu)
    return link(D.objects.new(name, me), coll, parent, material)


def sphere(name, c, r, coll, parent, material):
    me = D.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=r)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(c))
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me); bm.free()
    return link(D.objects.new(name, me), coll, parent, material)


# nozzles
for k in range(1, 7):
    e = D.objects[f'NOZZLE_{k:02d}']
    coll = D.collections[f'NOZZLE_{k:02d}']
    for o in [o for o in coll.objects if o.name.startswith(f'GEO-nozzle_{k:02d}_')]:
        D.objects.remove(o, do_unlink=True)
    x = e.matrix_world.translation.x
    n = f'GEO-nozzle_{k:02d}_'
    cyl(n + 'bell', x, 0, 1.170, 1.215, 0.028, coll, None, steel)            # centring bell, 50 mm above the mouth
    cyl(n + 'ring', x, 0, 1.215, 1.223, 0.0295, coll, None, ring_m)          # status ring (tinted by Unity)
    cyl(n + 'lance', x, 0, 1.215, 1.500, 0.0065, coll, None, steel)        
    cyl(n + 'valve', x, 0, 1.500, 1.660, 0.016, coll, None, steel)
    cyl(n + 'valvecap', x, 0, 1.660, 1.700, 0.016, coll, None, steel, r_top=0.008)
    box(n + 'holder', (x, 0.085, 1.640), (0.036, 0.17, 0.028), coll, None, steel)
    cyl(n + 'tip', x, 0, 1.210, 1.470, 0.0045, coll, None, steel, seg=12)    # inner tip, slides into the bottle
    tube_curve(n + 'hose', [Vector((x, 0.016, 1.60)), Vector((x, 0.06, 1.72)), Vector((x, 0.112, 1.78))], 0.008, coll, None, pink)

# sensors
sc = D.collections.get('SENSORS') or D.collections.new('SENSORS')
if sc.name not in bpy.context.scene.collection.children:
    bpy.context.scene.collection.children.link(sc)
for o in list(sc.objects):
    D.objects.remove(o, do_unlink=True)
for name, x in (('entry', -0.30), ('exit', 0.181)):
    n = f'GEO-sensor_{name}_'
    box(n + 'clamp', (x, -0.200, 0.930), (0.03, 0.03, 0.045), sc, None, black)
    p0, p1, p2 = Vector((x, -0.20, 0.955)), Vector((x, -0.27, 1.18)), Vector((x, -0.105, 1.03))
    tube_curve(n + 'hose', [p0, p1, p2], 0.008, sc, None, orange)
    for i in range(1, 12):                                                  # Loc-Line ball segments
        t = i / 12
        p = (1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t * t * p2
        sphere(f'{n}seg{i:02d}', p, 0.0115, sc, None, orange)
    box(n + 'head', (x, -0.083, 1.020), (0.028, 0.034, 0.022), sc, None, red)
    sphere(n + 'led', (x + 0.008, -0.083, 1.032), 0.0035, sc, None, led)

bpy.context.view_layer.update()
bpy.ops.wm.save_mainfile()
print('NOZZLES_SENSORS_OK', [o.name for o in sc.objects][:4])
