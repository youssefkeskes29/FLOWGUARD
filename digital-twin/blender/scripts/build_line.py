"""Build the FlowGuard filling line in Blender (run headless):
    blender -b --factory-startup -P build_line.py -- <out.blend>

Coordinate system (see fg_lib): +X = flow (towards exit stopper), +Y = back of machine,
Z up, origin = floor under the centre of the nozzle row. All sizes in metres.
Dimension provenance is in ../DIMENSIONS.md (measured vs assumption).
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector
import fg_lib as L
from fg_lib import Builder, M, coll, link, empty, mat, set_parent

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'flowguard_line.blend')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
L.TEX_DIR = os.path.join(os.path.dirname(ROOT), 'FlowGuard_Unity_Assets', 'Textures')
os.makedirs(L.TEX_DIR, exist_ok=True)
PI = math.pi

# dimensions
D = dict(
    belt_top=0.85,          # A (: conveyor top ~850 mm, visual)
    belt_w=0.114,           # A (~120 mm)
    conv_x0=-2.20, conv_x1=1.80,
    bottle_d=0.072,         # A (72.0 mm, to measure)
    bottle_h=0.270,         # A (~270 mm)
    pitch=0.0725,           # A (72.5 mm, to measure)
    nozzle_od=0.015,        # A (neck inner 25 mm - 2x5 mm tolerance)
    tip_park=1.16,          # A (40 mm above bottle mouth)
    table_z=0.76,           # A
)
NOZ_X = [(3.5 - k) * D['pitch'] for k in range(1, 7)]  # nozzle 1 next to exit stopper (+X)

# wipe factory scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene
sc.unit_settings.system = 'METRIC'
sc.unit_settings.scale_length = 1.0

# materials
nz = L.noise_tex(512, 7, octaves=(6, 24, 96, 256), base=0.52, amp=0.22)
conc = np.dstack([nz * 0.95, nz * 0.93, nz * 0.90, np.ones_like(nz)])
IMG_CONCRETE = L.make_image('T_concrete_floor', np.clip(conc, 0, 1))
# blue modular chain: slat every 38.1 mm (1.5" pitch) -> 1 m of belt = 26.25 slats; texture = 1 slat, tile in V
h, w = 64, 128
stripe = np.ones((h, w))
stripe[:5, :] = 0.55; stripe[-3:, :] = 0.75
stripe[:, ::16] *= 0.85
belt = np.dstack([0.03 * stripe, 0.22 * stripe, 0.62 * stripe, np.ones_like(stripe)])
IMG_BELT = L.make_image('T_conveyor_chain_blue', np.clip(belt, 0, 1))
br = L.noise_tex(256, 3, octaves=(4, 64, 256), base=0.6, amp=0.08)
brushed = np.repeat(br[:1, :], 256, axis=0) * 0.5 + br * 0.5  # streaky
IMG_BRUSH = L.make_image('T_steel_brushed', np.dstack([brushed, brushed, brushed * 1.01, np.ones_like(brushed)]).clip(0, 1))

MT = dict(
    ss=mat('MAT-steel_brushed_304', (0.70, 0.70, 0.71), 1.0, 0.30, image=IMG_BRUSH),
    ss_dark=mat('MAT-steel_satin', (0.60, 0.60, 0.61), 1.0, 0.42),
    galv=mat('MAT-steel_galvanized', (0.62, 0.63, 0.64), 1.0, 0.55),
    alu=mat('MAT-aluminium_anodized', (0.80, 0.81, 0.83), 1.0, 0.35),
    paint_grey=mat('MAT-paint_RAL7035_lightgrey', (0.70, 0.71, 0.68), 0.0, 0.45, coat=0.2),
    paint_blue=mat('MAT-paint_RAL5015_blue', (0.02, 0.18, 0.45), 0.0, 0.40, coat=0.3),
    paint_dark=mat('MAT-paint_anthracite', (0.06, 0.065, 0.07), 0.0, 0.5),
    paint_yellow=mat('MAT-paint_safety_yellow', (0.85, 0.62, 0.02), 0.0, 0.5),
    belt=mat('MAT-chain_POM_blue', (0.05, 0.25, 0.65), 0.0, 0.35, image=IMG_BELT),
    rubber=mat('MAT-rubber_black', (0.02, 0.02, 0.02), 0.0, 0.85),
    plastic_black=mat('MAT-plastic_black', (0.03, 0.03, 0.03), 0.0, 0.45),
    plastic_orange=mat('MAT-plastic_orange_lever', (0.95, 0.30, 0.02), 0.0, 0.40),
    fitting_blue=mat('MAT-plastic_fitting_blue', (0.05, 0.35, 0.85), 0.0, 0.35),
    bottle=mat('MAT-bottle_HDPE_pink', (0.95, 0.30, 0.62), 0.0, 0.38),
    label=mat('MAT-bottle_label', (0.97, 0.86, 0.90), 0.0, 0.5),
    cap_white=mat('MAT-plastic_white', (0.88, 0.88, 0.86), 0.0, 0.4),
    ibc_hdpe=mat('MAT-IBC_HDPE_translucent', (0.90, 0.90, 0.86), 0.0, 0.55, alpha=0.38),
    liquid=mat('MAT-liquid_cleaner_pink', (0.85, 0.20, 0.52), 0.0, 0.08, alpha=0.75),
    hose=mat('MAT-hose_PVC_pink', (0.95, 0.42, 0.66), 0.0, 0.3, alpha=0.85),
    acrylic=mat('MAT-acrylic_clear', (0.85, 0.9, 0.92), 0.0, 0.05, alpha=0.12),
    concrete=mat('MAT-concrete_floor', (0.5, 0.5, 0.48), 0.0, 0.85, image=IMG_CONCRETE),
    wall=mat('MAT-wall_paint', (0.80, 0.81, 0.80), 0.0, 0.8),
    screen=mat('MAT-HMI_screen', (0.6, 0.6, 0.6), 0.0, 0.15, emit=(1, 1, 1), emit_str=0.9),
    lamp_red=mat('MAT-lamp_red', (0.6, 0.02, 0.02), 0.0, 0.2, emit=(1, 0.05, 0.02), emit_str=0.0),
    lamp_amber=mat('MAT-lamp_amber', (0.7, 0.35, 0.0), 0.0, 0.2, emit=(1, 0.5, 0.0), emit_str=0.0),
    lamp_green=mat('MAT-lamp_green', (0.02, 0.6, 0.1), 0.0, 0.2, emit=(0.1, 1, 0.2), emit_str=4.0),
    btn_green=mat('MAT-button_green', (0.05, 0.55, 0.12), 0.0, 0.3),
    btn_red=mat('MAT-button_red', (0.75, 0.03, 0.02), 0.0, 0.3),
    brass=mat('MAT-brass', (0.91, 0.78, 0.42), 1.0, 0.3),
    glass=mat('MAT-glass_gauge', (0.95, 0.97, 0.98), 0.0, 0.03, alpha=0.2),
    dial=mat('MAT-gauge_dial_white', (0.95, 0.95, 0.95), 0.0, 0.4),
)

# collections
ROOTC = coll('FLOWGUARD_FACTORY')
C = {n: coll(n, ROOTC) for n in ['ENVIRONMENT', 'IBC_TANK', 'PUMP_SYSTEM', 'PIPE_NETWORK', 'CONVEYOR',
                                 'FILLING_MACHINE', 'BOTTLES', 'PNEUMATIC_SYSTEM', 'CONTROL_CABINET',
                                 'LIGHTING', 'CAMERAS']}
for n in ['FRAME', 'MANIFOLD'] + [f'NOZZLE_{k:02d}' for k in range(1, 7)]:
    C[n] = coll(n, C['FILLING_MACHINE'])

# ENVIRONMENT
b = Builder()
b.box((11.0, 7.0, 0.10), M((-0.8, 0.6, -0.05)), MT['concrete'], bevel=0)
L_floor = b.build('GEO-floor_concrete', C['ENVIRONMENT'], uv_scale=0.25)
b = Builder()  # yellow walkway lines around the line (floor marking, 5 cm)
for (x0, x1, y) in [(-4.0, 2.6, -0.75), (-4.0, 2.6, 2.05)]:
    b.box((x1 - x0, 0.06, 0.002), M(((x0 + x1) / 2, y, 0.001)), MT['paint_yellow'], bevel=0)
for x in (-4.0, 2.6):
    b.box((0.06, 2.8, 0.002), M((x, 0.65, 0.001)), MT['paint_yellow'], bevel=0)
b.build('GEO-floor_safety_lines', C['ENVIRONMENT'])
b = Builder()
b.box((11.0, 0.15, 4.0), M((-0.8, 4.1, 2.0)), MT['wall'], bevel=0)
b.box((11.0, 0.02, 1.2), M((-0.8, 4.02, 0.6)), MT['paint_grey'], bevel=0)  # painted dado
b.build('GEO-wall_back', C['ENVIRONMENT'])

# IBC TANK (1000 L, 1.2 x 1.0 x 1.16 m standard)
IBC = Vector((-2.95, 1.15, 0))
b = Builder()  # steel pallet base
b.box((1.20, 1.00, 0.012), M(IBC + Vector((0, 0, 0.148))), MT['galv'], bevel=0.003)
for y in (-0.44, 0, 0.44):
    b.box((1.20, 0.10, 0.10), M(IBC + Vector((0, y, 0.05))), MT['galv'], bevel=0.004)
for x in (-0.55, 0, 0.55):
    b.box((0.12, 1.00, 0.04), M(IBC + Vector((x, 0, 0.122))), MT['galv'], bevel=0.003)
b.build('GEO-ibc_pallet', C['IBC_TANK'], origin=IBC)

b = Builder()  # tubular cage: 4 levels of horizontal tubes + verticals
cage_r = 0.010
lvls = [0.18, 0.50, 0.82, 1.15]
for z in lvls:
    pts = [(-0.60, -0.50), (0.60, -0.50), (0.60, 0.50), (-0.60, 0.50), (-0.60, -0.50)]
    path = L.round_corners([IBC + Vector((x, y, z)) for x, y in pts], 0.05, 4)
    b.sweep(path, cage_r, MT['galv'], segs=8, caps=False)
xs = np.linspace(-0.60, 0.60, 9)
ys = np.linspace(-0.50, 0.50, 7)
verts = [(x, -0.50) for x in xs] + [(x, 0.50) for x in xs] + [(-0.60, y) for y in ys[1:-1]] + [(0.60, y) for y in ys[1:-1]]
for (x, y) in verts:
    if abs(x) > 0.55 and abs(y) > 0.45:
        continue  # corners covered by the bent horizontals; add corner posts below
    b.cyl(cage_r, 0.97, M(IBC + Vector((x, y, 0.665))), MT['galv'], segs=8)
for (x, y) in [(-0.58, -0.48), (0.58, -0.48), (0.58, 0.48), (-0.58, 0.48)]:
    b.box((0.04, 0.04, 1.0), M(IBC + Vector((x, y, 0.65))), MT['galv'], bevel=0.004)
for x in (-0.25, 0.25):  # top cross straps
    b.box((0.03, 1.00, 0.012), M(IBC + Vector((x, 0, 1.16))), MT['galv'], bevel=0.002)
b.build('GEO-ibc_cage', C['IBC_TANK'], origin=IBC)


def rounded_box_profile(b, w, d, z0, z1, rad, material, segs=8):
    """IBC-style container: rounded-rect cross section extruded via stacked rings."""
    ring = []
    for cx, cy, a0 in [(w / 2 - rad, d / 2 - rad, 0), (-w / 2 + rad, d / 2 - rad, 90),
                       (-w / 2 + rad, -d / 2 + rad, 180), (w / 2 - rad, -d / 2 + rad, 270)]:
        for s in range(segs + 1):
            a = math.radians(a0 + 90 * s / segs)
            ring.append((cx + rad * math.cos(a), cy + rad * math.sin(a)))
    bm = b.bm
    before = set(bm.faces)
    zs = [z0, z0 + 0.02, z1 - 0.03, z1]
    insets = [0.025, 0.0, 0.0, 0.035]
    rings = []
    for z, ins in zip(zs, insets):
        rr = []
        for (x, y) in ring:
            v = Vector((x, y))
            n = v.normalized() if v.length > 0 else v
            rr.append(bm.verts.new(IBC + Vector((x - n.x * ins, y - n.y * ins, z))))
        rings.append(rr)
    nseg = len(ring)
    for a, c in zip(rings[:-1], rings[1:]):
        for i in range(nseg):
            bm.faces.new((a[i], a[(i + 1) % nseg], c[(i + 1) % nseg], c[i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    b._tag(before, material, True)


b = Builder()
rounded_box_profile(b, 1.13, 0.93, 0.165, 1.13, 0.10, MT['ibc_hdpe'])
b.build('GEO-ibc_container', C['IBC_TANK'], origin=IBC)
# liquid: origin at the BOTTOM so Unity can scale Z (0..1) for the tank level
b = Builder()
rounded_box_profile(b, 1.10, 0.90, 0.175, 1.05, 0.09, MT['liquid'])
liq = b.build('GEO-ibc_liquid_level', C['IBC_TANK'], origin=IBC + Vector((0, 0, 0.175)))
b = Builder()  # top fill opening: DN150 screw cap
b.lathe([(0.0, 1.13), (0.085, 1.13), (0.085, 1.165), (0.078, 1.175), (0.0, 1.175)], M(IBC), MT['cap_white'], segs=32)
for i in range(16):  # grip ribs
    a = 2 * PI * i / 16
    b.box((0.008, 0.012, 0.035), M(IBC + Vector((0.087 * math.cos(a), 0.087 * math.sin(a), 1.150)), (0, 0, a)), MT['cap_white'], bevel=0.001)
b.build('GEO-ibc_top_cap', C['IBC_TANK'], origin=IBC + Vector((0, 0, 1.15)))

# bottom outlet valve (DN50 butterfly) on the +X face
VALVE = IBC + Vector((0.60, 0, 0.255))
b = Builder()
b.cyl(0.045, 0.06, M(VALVE + Vector((-0.04, 0, 0)), (0, PI / 2, 0)), MT['ibc_hdpe'], segs=24)
b.cyl(0.050, 0.07, M(VALVE + Vector((0.02, 0, 0)), (0, PI / 2, 0)), MT['plastic_black'], segs=24)
b.cyl(0.036, 0.06, M(VALVE + Vector((0.08, 0, 0)), (0, PI / 2, 0)), MT['plastic_black'], segs=24)  # camlock nipple
b.cyl(0.042, 0.02, M(VALVE + Vector((0.10, 0, 0)), (0, PI / 2, 0)), MT['ss'], segs=24)
b.build('GEO-ibc_outlet_valve', C['IBC_TANK'], origin=VALVE)
b = Builder()  # lever (separate: Unity can rotate it open/closed)
b.box((0.02, 0.02, 0.05), M(VALVE + Vector((0.02, 0, 0.07))), MT['plastic_black'], bevel=0.003)
b.box((0.03, 0.16, 0.02), M(VALVE + Vector((0.02, 0.07, 0.10))), MT['plastic_orange'], bevel=0.005)
b.build('GEO-ibc_valve_lever', C['IBC_TANK'], origin=VALVE + Vector((0.02, 0, 0.07)))

# PUMP (end-suction centrifugal, axis along X)
P = Vector((-1.90, 1.15, 0.0))
SHAFT_Z = 0.255  # matches IBC outlet height
b = Builder()
b.box((0.62, 0.26, 0.06), M(P + Vector((0.20, 0, 0.03))), MT['paint_blue'], bevel=0.004)
b.box((0.58, 0.22, 0.012), M(P + Vector((0.20, 0, 0.066))), MT['paint_blue'], bevel=0.002)
for x in (-0.06, 0.46):
    for y in (-0.105, 0.105):
        b.cyl(0.009, 0.012, M(P + Vector((x, y, 0.078))), MT['ss_dark'], segs=6)   # hex anchor nuts
        b.cyl(0.005, 0.03, M(P + Vector((x, y, 0.09))), MT['ss_dark'], segs=8)
b.build('GEO-pump_baseplate', C['PUMP_SYSTEM'], origin=P)

b = Builder()  # motor: finned body + fan cowl + terminal box + feet
mx0, mx1 = 0.14, 0.50
b.cyl(0.085, mx1 - mx0, M(P + Vector(((mx0 + mx1) / 2, 0, SHAFT_Z)), (0, PI / 2, 0)), MT['paint_blue'], segs=32)
for i in range(14):  # cooling fins
    a = 2 * PI * i / 14
    b.box((mx1 - mx0 - 0.02, 0.004, 0.018),
          M(P + Vector(((mx0 + mx1) / 2, 0.092 * math.cos(a), SHAFT_Z + 0.092 * math.sin(a))), (a, 0, 0)), MT['paint_blue'], bevel=0.001)
b.lathe([(0.0, 0.0), (0.075, 0.0), (0.086, 0.012), (0.086, 0.10), (0.0, 0.10)],
        M(P + Vector((mx1, 0, SHAFT_Z)), (0, PI / 2, 0)), MT['paint_dark'], segs=32)  # fan cowl
b.box((0.10, 0.09, 0.07), M(P + Vector((0.30, 0, SHAFT_Z + 0.12))), MT['paint_blue'], bevel=0.006)  # terminal box
b.cyl(0.012, 0.03, M(P + Vector((0.30, -0.055, SHAFT_Z + 0.12)), (PI / 2, 0, 0)), MT['plastic_black'], segs=12)  # cable gland
for x in (0.20, 0.44):
    b.box((0.05, 0.20, 0.04), M(P + Vector((x, 0, 0.09))), MT['paint_blue'], bevel=0.004)
    b.box((0.04, 0.08, SHAFT_Z - 0.13), M(P + Vector((x, 0, (SHAFT_Z + 0.07) / 2 + 0.02))), MT['paint_blue'], bevel=0.004)
b.build('GEO-pump_motor', C['PUMP_SYSTEM'], origin=P + Vector((0.3, 0, SHAFT_Z)))

b = Builder()  # pump body: bracket, volute, suction + discharge nozzles with flanges
b.cyl(0.06, 0.10, M(P + Vector((0.09, 0, SHAFT_Z)), (0, PI / 2, 0)), MT['ss'], segs=24)          # bearing bracket
b.lathe([(0.0, -0.04), (0.10, -0.04), (0.115, -0.025), (0.115, 0.025), (0.10, 0.04), (0.0, 0.04)],
        M(P + Vector((0.0, 0, SHAFT_Z)), (0, PI / 2, 0)), MT['ss'], segs=40)                      # volute
b.box((0.06, 0.10, 0.09), M(P + Vector((0.0, 0, SHAFT_Z + 0.095))), MT['ss'], bevel=0.01)        # volute tongue
b.cyl(0.024, 0.10, M(P + Vector((-0.09, 0, SHAFT_Z)), (0, PI / 2, 0)), MT['ss'], segs=24)        # suction
b.cyl(0.055, 0.016, M(P + Vector((-0.135, 0, SHAFT_Z)), (0, PI / 2, 0)), MT['ss'], segs=24)      # suction flange
b.cyl(0.020, 0.10, M(P + Vector((0.0, 0, SHAFT_Z + 0.16))), MT['ss'], segs=24)                   # discharge
b.cyl(0.050, 0.016, M(P + Vector((0.0, 0, SHAFT_Z + 0.21))), MT['ss'], segs=24)                  # discharge flange
for i in range(4):
    a = PI / 4 + i * PI / 2
    b.cyl(0.0055, 0.03, M(P + Vector((-0.135, 0.040 * math.cos(a), SHAFT_Z + 0.040 * math.sin(a))), (0, PI / 2, 0)), MT['ss_dark'], segs=6)
    b.cyl(0.0055, 0.03, M(P + Vector((0.036 * math.cos(a), 0.036 * math.sin(a), SHAFT_Z + 0.21))), MT['ss_dark'], segs=6)
for i in range(8):  # volute bolts
    a = 2 * PI * i / 8
    b.cyl(0.006, 0.012, M(P + Vector((0.045, 0.105 * math.cos(a), SHAFT_Z + 0.105 * math.sin(a))), (0, PI / 2, 0)), MT['ss_dark'], segs=6)
b.box((0.04, 0.10, SHAFT_Z - 0.11), M(P + Vector((0.09, 0, (SHAFT_Z - 0.04) / 2 + 0.07))), MT['ss'], bevel=0.004)  # foot
b.build('GEO-pump_body', C['PUMP_SYSTEM'], origin=P + Vector((0, 0, SHAFT_Z)))
b = Builder()  # coupling guard (yellow, as on real skids)
b.cyl(0.05, 0.06, M(P + Vector((0.13, 0, SHAFT_Z)), (0, PI / 2, 0)), MT['paint_yellow'], segs=24)
b.build('GEO-pump_coupling_guard', C['PUMP_SYSTEM'], origin=P + Vector((0.13, 0, SHAFT_Z)))

# PIPE NETWORK
PIPE_R = 0.021  # DN32 (assumption)
MAN_Y, MAN_Z = 0.18, 1.82
MAN_X0, MAN_X1 = -0.50, 0.46
b = Builder()
# suction: IBC valve -> pump inlet (straight, with union)
b.sweep([VALVE + Vector((0.11, 0, 0)), P + Vector((-0.145, 0, SHAFT_Z))], PIPE_R, MT['ss'], segs=20)
# discharge: pump up, across to the machine, into the manifold end
disc = [P + Vector((0, 0, SHAFT_Z + 0.22)), Vector((P.x, P.y, MAN_Z)), Vector((P.x, MAN_Y, MAN_Z)), Vector((MAN_X0 - 0.03, MAN_Y, MAN_Z))]
b.sweep(L.round_corners(disc, 0.09, 10), PIPE_R, MT['ss'], segs=20)
b.build('GEO-pipe_supply_main', C['PIPE_NETWORK'])

b = Builder()  # flanges with bolts + union + ball valve + gauge
def flange(b, c, axis, r=0.05, t=0.014):
    rot = {'X': (0, PI / 2, 0), 'Y': (PI / 2, 0, 0), 'Z': (0, 0, 0)}[axis]
    b.cyl(r, t, M(c, rot), MT['ss'], segs=24)
    for i in range(4):
        a = PI / 4 + i * PI / 2
        off = {'X': Vector((0, math.cos(a), math.sin(a))), 'Y': Vector((math.cos(a), 0, math.sin(a))), 'Z': Vector((math.cos(a), math.sin(a), 0))}[axis] * (r * 0.75)
        b.cyl(0.006, t + 0.016, M(c + off, rot), MT['ss_dark'], segs=6)
mid_suction = (VALVE.x + 0.11 + P.x - 0.145) / 2
flange(b, Vector((mid_suction, P.y, SHAFT_Z)), 'X')
flange(b, Vector((P.x, P.y, 1.10)), 'Z')
flange(b, Vector((-1.20, MAN_Y, MAN_Z)), 'X')
# ball valve on discharge riser
BV = Vector((P.x, P.y, 0.75))
b.box((0.07, 0.07, 0.09), M(BV), MT['ss'], bevel=0.01)
b.cyl(0.008, 0.05, M(BV + Vector((0, 0, 0.065))), MT['ss_dark'], segs=8)
b.box((0.15, 0.025, 0.008), M(BV + Vector((0.065, 0, 0.09))), MT['ss'], bevel=0.003)
b.box((0.06, 0.03, 0.012), M(BV + Vector((0.13, 0, 0.09))), MT['plastic_orange'], bevel=0.004)
# pressure gauge on a tee
GZ = Vector((P.x, P.y, 0.52))
b.cyl(0.006, 0.07, M(GZ + Vector((0, -0.05, 0)), (PI / 2, 0, 0)), MT['brass'], segs=8)
b.cyl(0.032, 0.03, M(GZ + Vector((0, -0.10, 0)), (PI / 2, 0, 0)), MT['ss'], segs=32)
b.cyl(0.028, 0.002, M(GZ + Vector((0, -0.116, 0)), (PI / 2, 0, 0)), MT['dial'], segs=32)
b.cyl(0.029, 0.004, M(GZ + Vector((0, -0.119, 0)), (PI / 2, 0, 0)), MT['glass'], segs=32)
b.build('GEO-pipe_fittings_flanges', C['PIPE_NETWORK'])

b = Builder()  # pipe supports: floor posts + U-clamps
for (x, y, ztop, axis) in [(P.x, 0.65, MAN_Z, 'Y'), (-1.20, MAN_Y + 0.12, MAN_Z, 'X')]:
    b.box((0.05, 0.05, ztop - 0.04), M((x, y if axis == 'Y' else MAN_Y + 0.12, (ztop - 0.04) / 2)), MT['galv'], bevel=0.004)
    b.box((0.16, 0.16, 0.01), M((x, y if axis == 'Y' else MAN_Y + 0.12, 0.005)), MT['galv'], bevel=0.002)
    if axis == 'Y':
        b.box((0.12, 0.05, 0.012), M((x, y, ztop - PIPE_R - 0.012)), MT['galv'], bevel=0.002)
        b.sweep([Vector((x - PIPE_R - 0.004, y, ztop - PIPE_R - 0.01)), Vector((x - PIPE_R - 0.004, y, ztop)),
                 *[Vector((x - (PIPE_R + 0.004) * math.cos(a), y, ztop + (PIPE_R + 0.004) * math.sin(a))) for a in np.linspace(0, PI, 9)],
                 Vector((x + PIPE_R + 0.004, y, ztop - PIPE_R - 0.01))], 0.003, MT['ss_dark'], segs=6)
    else:
        b.box((0.05, 0.16, 0.012), M((x, MAN_Y + 0.05, ztop - PIPE_R - 0.012)), MT['galv'], bevel=0.002)
        b.sweep([Vector((x, MAN_Y - PIPE_R - 0.004, ztop - PIPE_R - 0.01)), Vector((x, MAN_Y - PIPE_R - 0.004, ztop)),
                 *[Vector((x, MAN_Y - (PIPE_R + 0.004) * math.cos(a), ztop + (PIPE_R + 0.004) * math.sin(a))) for a in np.linspace(0, PI, 9)],
                 Vector((x, MAN_Y + PIPE_R + 0.004, ztop - PIPE_R - 0.01))], 0.003, MT['ss_dark'], segs=6)
b.build('GEO-pipe_supports', C['PIPE_NETWORK'])

exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'build_machine.py'), encoding='utf-8-sig').read())
