"""Export FlowGuard components + assembled factory as GLB and FBX for Unity 6.
    blender -b flowguard_line.blend -P export_unity.py -- <FlowGuard_Unity_Assets dir>
Components keep their WORLD placement (same coordinates as the assembly), so any
component dropped at Unity origin lines up with the others. The bottle is exported
once at the origin (base centre) as the reusable prefab mesh.
"""
import bpy, os, sys, json
out = sys.argv[sys.argv.index('--') + 1]
models = os.path.join(out, 'Models')
os.makedirs(models, exist_ok=True)


def objs_in(names):
    s = set()
    for n in names:
        c = bpy.data.collections[n]
        s.update(c.all_objects)
    return s


def with_children(objs):
    s = set(objs)
    for o in list(objs):
        s.update(o.children_recursive)
    return s


def export(name, objs):
    for o in bpy.context.view_layer.objects:
        o.select_set(o in objs)
    glb = os.path.join(models, name + '.glb')
    fbx = os.path.join(models, name + '.fbx')
    for p in (glb, fbx):
        if os.path.exists(p):
            os.remove(p)  # regenerated artefacts we own (see README)
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=True,
                              export_yup=True, export_extras=True, export_animations=False,
                              export_cameras=False, export_lights=False)
    bpy.ops.export_scene.fbx(filepath=fbx, use_selection=True, apply_unit_scale=True,
                             apply_scale_options='FBX_SCALE_UNITS', bake_space_transform=True,
                             object_types={'MESH', 'EMPTY'}, use_mesh_modifiers=True,
                             mesh_smooth_type='FACE', add_leaf_bones=False, bake_anim=False,
                             use_custom_props=True, embed_textures=True, path_mode='COPY',
                             axis_forward='-Z', axis_up='Y')
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs if o.type == 'MESH')
    return dict(objects=len(objs), tris=tris, glb_kb=round(os.path.getsize(glb) / 1024),
                fbx_kb=round(os.path.getsize(fbx) / 1024))


report = {}
car = bpy.data.objects['GEO-nozzle_carriage']
noz = with_children({car})
report['FG_IBC_Tank'] = export('FG_IBC_Tank', objs_in(['IBC_TANK']))
report['FG_Pump'] = export('FG_Pump', objs_in(['PUMP_SYSTEM']))
report['FG_Pipe_Network'] = export('FG_Pipe_Network', objs_in(['PIPE_NETWORK']))
report['FG_Conveyor'] = export('FG_Conveyor', objs_in(['CONVEYOR']))
report['FG_Filler_Frame'] = export('FG_Filler_Frame', objs_in(['FRAME', 'MANIFOLD']))
report['FG_Nozzle_Assembly_6x'] = export('FG_Nozzle_Assembly_6x', noz)
report['FG_Pneumatic_Stoppers'] = export('FG_Pneumatic_Stoppers', objs_in(['PNEUMATIC_SYSTEM']))
report['FG_Control_Cabinet'] = export('FG_Control_Cabinet', objs_in(['CONTROL_CABINET']))
# reusable bottle at origin
b1 = bpy.data.objects['GEO-bottle_01']
keep = b1.location.copy()
b1.location = (0, 0, 0)
bpy.context.view_layer.update()
report['FG_Bottle_650ml'] = export('FG_Bottle_650ml', with_children({b1}))
b1.location = keep
bpy.context.view_layer.update()
skip = objs_in(['LIGHTING', 'CAMERAS'])
report['FG_Factory_Assembled'] = export('FG_Factory_Assembled', set(bpy.context.view_layer.objects) - skip)

# material list for Unity remapping
mats = {}
for m in bpy.data.materials:
    if m.users == 0 or not m.use_nodes:
        continue
    b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if b is None:
        continue
    tex = [n.image.name for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
    mats[m.name] = dict(base_color=list(b.inputs['Base Color'].default_value)[:3],
                        metallic=b.inputs['Metallic'].default_value,
                        roughness=b.inputs['Roughness'].default_value,
                        alpha=b.inputs['Alpha'].default_value, textures=tex)
with open(os.path.join(out, 'Materials', 'materials.json'), 'w') as f:
    json.dump(mats, f, indent=1)
with open(os.path.join(out, 'Exports', 'export_report.json'), 'w') as f:
    json.dump(report, f, indent=1)
print('FG_EXPORT_OK', json.dumps(report))
