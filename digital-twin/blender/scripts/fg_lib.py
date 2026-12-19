"""FlowGuard Blender helpers: mesh builder (bmesh), PBR materials, collections.

Units: metres. Blender Z-up. Line axes: +X = bottle flow (towards exit stopper),
+Y = towards the back of the machine (operator stands at -Y), origin = floor under
the centre of the 6-nozzle row on the conveyor centreline.
Every material is a plain Principled BSDF (+ optional image texture) so it survives
glTF/FBX export to Unity.
"""
import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector, Euler

TEX_DIR = None  # set by build script


# collections
def coll(name, parent=None):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(c)
    return c


def link(obj, c):
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    c.objects.link(obj)
    return obj


def empty(name, loc, c, parent=None, size=0.03, shape='PLAIN_AXES'):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = shape
    e.empty_display_size = size
    c.objects.link(e)
    e.location = loc
    if parent is not None:
        set_parent(e, parent)
    return e


def set_parent(child, parent):
    bpy.context.view_layer.update()
    mw = child.matrix_world.copy()
    child.parent = parent
    child.matrix_parent_inverse = Matrix.Identity(4)
    child.matrix_world = mw


# materials
def _bsdf(mat):
    for n in mat.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            return n


def _set(node, name, value):
    for i in node.inputs:
        if i.name == name:
            i.default_value = value
            return True
    return False


def make_image(name, arr):
    """arr: HxWx4 float 0..1 -> packed+saved PNG image."""
    h, w = arr.shape[:2]
    img = bpy.data.images.get(name) or bpy.data.images.new(name, w, h, alpha=True)
    img.pixels.foreach_set(arr.astype(np.float32).ravel())
    if TEX_DIR:
        path = os.path.join(TEX_DIR, name + '.png')
        img.filepath_raw = path
        img.file_format = 'PNG'
        img.save()
    return img


def mat(name, color, metal=0.0, rough=0.5, alpha=1.0, emit=None, emit_str=0.0,
        image=None, image_mix=None, coat=0.0, transmission=0.0, ior=1.45, aniso=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = _bsdf(m)
    _set(b, 'Base Color', (*color, 1.0))
    _set(b, 'Metallic', metal)
    _set(b, 'Roughness', rough)
    _set(b, 'IOR', ior)
    _set(b, 'Coat Weight', coat)
    _set(b, 'Transmission Weight', transmission)
    _set(b, 'Anisotropic', aniso)
    if alpha < 1.0:
        _set(b, 'Alpha', alpha)
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            m.blend_method = 'BLEND'
        m.use_backface_culling = False
    if emit is not None:
        _set(b, 'Emission Color', (*emit, 1.0))
        _set(b, 'Emission Strength', emit_str)
    if image is not None:
        nt = m.node_tree
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image
        t.location = (-400, 200)
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    m.diffuse_color = (*color, alpha)  # viewport/solid + exporter fallback
    return m


# mesh builder
def M(loc=(0, 0, 0), rot=(0, 0, 0), scale=None):
    m = Matrix.Translation(Vector(loc)) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
    if scale is not None:
        m = m @ Matrix.Diagonal((*scale, 1.0))
    return m


class Builder:
    """Accumulate many parts into one bmesh; each part gets a material slot."""

    def __init__(self):
        self.bm = bmesh.new()
        self.mats = []

    def _slot(self, material):
        if material not in self.mats:
            self.mats.append(material)
        return self.mats.index(material)

    def _tag(self, before, material, smooth):
        idx = self._slot(material)
        new = [f for f in self.bm.faces if f not in before]
        for f in new:
            f.material_index = idx
            f.smooth = smooth
        return new

    # box with bevelled edges, size = full extents
    def box(self, size, mtx, material, bevel=0.002, segs=2):
        before = set(self.bm.faces)
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=mtx @ Matrix.Diagonal((*size, 1.0)))
        if bevel > 0:
            vs = r['verts']
            es = list({e for v in vs for e in v.link_edges})
            bmesh.ops.bevel(self.bm, geom=es + vs, offset=bevel, segments=segs,
                            profile=0.5, affect='EDGES', clamp_overlap=True)
        self._tag(before, material, False)

    # cylinder along local Z (centred), sides smooth / caps flat
    def cyl(self, r, depth, mtx, material, segs=24, r2=None, caps=True):
        before = set(self.bm.faces)
        bmesh.ops.create_cone(self.bm, cap_ends=caps, cap_tris=False, segments=segs,
                              radius1=r, radius2=r if r2 is None else r2,
                              depth=depth, matrix=mtx)
        new = self._tag(before, material, True)
        for f in new:
            if abs(f.normal.normalized().dot((mtx.to_3x3() @ Vector((0, 0, 1))).normalized())) > 0.99:
                f.smooth = False

    # surface of revolution around local Z; profile = [(r, z), ...]
    def lathe(self, profile, mtx, material, segs=32, smooth=True, close_ends=True):
        before = set(self.bm.faces)
        bm = self.bm
        rings = []
        for (r, z) in profile:
            if r < 1e-6:
                rings.append([bm.verts.new(mtx @ Vector((0, 0, z)))])
            else:
                rings.append([bm.verts.new(mtx @ Vector((r * math.cos(a), r * math.sin(a), z)))
                              for a in [2 * math.pi * i / segs for i in range(segs)]])
        for a, b in zip(rings[:-1], rings[1:]):
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                for i in range(segs):
                    bm.faces.new((a[0], b[i], b[(i + 1) % segs]))
            elif len(b) == 1:
                for i in range(segs):
                    bm.faces.new((a[i], b[0], a[(i + 1) % segs]))
            else:
                for i in range(segs):
                    bm.faces.new((a[i], a[(i + 1) % segs], b[(i + 1) % segs], b[i]))
        self._tag(before, material, smooth)

    # tube swept along a polyline (corners already rounded if wanted)
    def sweep(self, pts, r, material, segs=16, caps=True):
        pts = [Vector(p) for p in pts]
        bm = self.bm
        before = set(bm.faces)
        tans = []
        for i in range(len(pts)):
            a = pts[max(i - 1, 0)]
            b = pts[min(i + 1, len(pts) - 1)]
            tans.append((b - a).normalized())
        up = Vector((0, 0, 1)) if abs(tans[0].z) < 0.9 else Vector((1, 0, 0))
        n = tans[0].cross(up).normalized()
        rings = []
        for i, p in enumerate(pts):
            t = tans[i]
            if i > 0:  # parallel transport
                n = (n - t * n.dot(t)).normalized()
            bnorm = t.cross(n)
            rings.append([bm.verts.new(p + (n * math.cos(a) + bnorm * math.sin(a)) * r)
                          for a in [2 * math.pi * k / segs for k in range(segs)]])
        for a, b in zip(rings[:-1], rings[1:]):
            for k in range(segs):
                bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
        self._tag(before, material, True)
        if caps:
            b2 = set(bm.faces)
            bm.faces.new(list(reversed(rings[0])))
            bm.faces.new(rings[-1])
            self._tag(b2, material, False)

    def build(self, name, c, origin=(0, 0, 0), uv_scale=1.0):
        o = Vector(origin)
        for v in self.bm.verts:
            v.co -= o
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-6)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        uv = self.bm.loops.layers.uv.new('UVMap')
        for f in self.bm.faces:  # box projection (world-scale UVs, good for tiling textures)
            nx, ny, nz = (abs(x) for x in f.normal)
            for lp in f.loops:
                p = lp.vert.co + o
                if nz >= nx and nz >= ny:
                    lp[uv].uv = (p.x * uv_scale, p.y * uv_scale)
                elif nx >= ny:
                    lp[uv].uv = (p.y * uv_scale, p.z * uv_scale)
                else:
                    lp[uv].uv = (p.x * uv_scale, p.z * uv_scale)
        me = bpy.data.meshes.new('MESH-' + name[4:] if name.startswith('GEO-') else name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m_ in self.mats:
            me.materials.append(m_)
        ob = bpy.data.objects.new(name, me)
        c.objects.link(ob)
        ob.location = o
        return ob


# path utils
def round_corners(pts, radius, steps=8):
    """Polyline -> polyline with arc-like rounded corners (pipe bends)."""
    pts = [Vector(p) for p in pts]
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        d1 = (b - a).normalized()
        d2 = (c - b).normalized()
        r = min(radius, (b - a).length * 0.45, (c - b).length * 0.45)
        p0 = b - d1 * r
        p2 = b + d2 * r
        for s in range(steps + 1):  # quadratic bezier approximates the bend
            t = s / steps
            out.append((1 - t) ** 2 * p0 + 2 * (1 - t) * t * b + t ** 2 * p2)
    out.append(pts[-1])
    return out


def bezier(p0, p1, p2, p3, n=16):
    p0, p1, p2, p3 = map(Vector, (p0, p1, p2, p3))
    return [((1 - t) ** 3) * p0 + 3 * ((1 - t) ** 2) * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3
            for t in [i / n for i in range(n + 1)]]


def noise_tex(size, seed, octaves=(8, 32, 128), base=0.5, amp=0.12):
    rng = np.random.default_rng(seed)
    out = np.zeros((size, size))
    for k, o in enumerate(octaves):
        g = rng.random((o + 1, o + 1))
        x = np.linspace(0, o, size, endpoint=False)
        i = x.astype(int)
        f = x - i
        f = f * f * (3 - 2 * f)
        a = g[i][:, i] * (1 - f)[None, :] + g[i][:, i + 1] * f[None, :]
        b = g[i + 1][:, i] * (1 - f)[None, :] + g[i + 1][:, i + 1] * f[None, :]
        out += (a * (1 - f)[:, None] + b * f[:, None] - 0.5) / (k + 1)
    return base + out * amp
