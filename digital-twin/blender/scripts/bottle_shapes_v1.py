"""Two extra bottle forms for the recipe list (the round STANDARD 650 ml bottle already exists).
    blender -b flowguard_line.blend -P bottle_shapes_v1.py
  GEO-bottle_oval     : flat oval dish-soap bottle (DISH SOAP 600/900 ML, GEL 400 ML / 1 L)
  GEO-bottle_jerrycan : jerrycan with handle (DETERGENT 3L, CLEANER 2 L, CLEANER 5L)
Forms follow the usual packaging of each product type (the brands' own bottles could not be found
online); sizes are visual and kept inside the 72.5 mm nozzle pitch. Origin = base centre, parked at
x = -6 m off the line; Unity clones them onto the moving bottles.
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix

D = bpy.data
SEG = 40


def mat(name, rgb, rough=0.35):
    m = D.materials.get(name) or D.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Metallic'].default_value = 0.0
    b.inputs['Roughness'].default_value = rough
    return m


def superellipse(rx, ry, n, t):
    c, s = math.cos(t), math.sin(t)
    return (rx * math.copysign(abs(c) ** (2 / n), c), ry * math.copysign(abs(s) ** (2 / n), s))


def loft(bm, profile, n_exp):
    """profile: list of (z, rx, ry); rings bridged, both ends capped."""
    rings = []
    for z, rx, ry in profile:
        ring = []
        for i in range(SEG):
            x, y = superellipse(rx, ry, n_exp if rx > 0.02 else 2.0, 2 * math.pi * i / SEG)
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(SEG):
            j = (i + 1) % SEG
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])


def tube(bm, p0, p1, r):
    d = Vector(p1) - Vector(p0)
    m = Matrix.Translation((Vector(p0) + Vector(p1)) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=r, radius2=r, depth=d.length, matrix=m)


def build(name, profile, n_exp, material, extra=None):
    old = D.objects.get(name)
    if old:
        D.objects.remove(old, do_unlink=True)
    bm = bmesh.new()
    loft(bm, profile, n_exp)
    if extra:
        extra(bm)
    for f in bm.faces:
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = D.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = D.objects.new(name, me)
    ob.data.materials.append(material)
    coll = D.collections.get('BOTTLE_SHAPES') or D.collections.new('BOTTLE_SHAPES')
    if coll.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(coll)
    coll.objects.link(ob)
    return ob


# flat oval dish-soap bottle, 52 mm along the flow x 88 mm across, 250 mm high
oval = build('GEO-bottle_oval', [
    (0.000, 0.024, 0.040), (0.004, 0.026, 0.044), (0.150, 0.026, 0.044), (0.185, 0.022, 0.036),
    (0.212, 0.015, 0.018), (0.218, 0.013, 0.013), (0.250, 0.013, 0.013)], 2.0, mat('MAT-bottle_oval', (0.62, 0.82, 0.18)))
oval.location = (-6.0, 0.0, 0.0)


# jerrycan, rounded-rectangle 72 x 115 mm, 290 mm high, handle on the rear shoulder
def handle(bm):
    tube(bm, (0, 0.030, 0.245), (0, 0.032, 0.300), 0.008)
    tube(bm, (0, 0.032, 0.300), (0, 0.050, 0.300), 0.008)
    tube(bm, (0, 0.050, 0.300), (0, 0.052, 0.245), 0.008)


jerry = build('GEO-bottle_jerrycan', [
    (0.000, 0.033, 0.054), (0.004, 0.035, 0.057), (0.230, 0.035, 0.057), (0.252, 0.030, 0.050),
    (0.262, 0.019, 0.019), (0.266, 0.018, 0.018), (0.290, 0.018, 0.018)], 4.0, mat('MAT-bottle_jerrycan', (0.90, 0.92, 0.95), 0.5), handle)
jerry.location = (-6.0, 0.4, 0.0)

bpy.ops.wm.save_mainfile()
print('BOTTLE_SHAPES_OK', len(oval.data.polygons), len(jerry.data.polygons))
