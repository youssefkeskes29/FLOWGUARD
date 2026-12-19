# Executed inside build_line.py's namespace (shares D, MT, C, NOZ_X, helpers).
BT = D['belt_top']
BW = D['belt_w']
CX0, CX1 = D['conv_x0'], D['conv_x1']
TZ = D['table_z']

# CONVEYOR
b = Builder()  # stainless side channels, wear strips, cross members
L_ = CX1 - CX0
cxm = (CX0 + CX1) / 2
for s in (-1, 1):
    y = s * (BW / 2 + 0.012)
    b.box((L_, 0.003, 0.11), M((cxm, y, BT - 0.045)), MT['ss'], bevel=0.0008, segs=1)          # side wall
    b.box((L_, 0.025, 0.003), M((cxm, y - s * 0.011, BT - 0.10)), MT['ss'], bevel=0.0008, segs=1)  # bottom return flange
    b.box((L_, 0.012, 0.008), M((cxm, s * (BW / 2 - 0.012), BT - 0.012)), MT['plastic_black'], bevel=0.001)  # UHMW wear strip
for x in np.arange(CX0 + 0.15, CX1, 0.40):
    b.box((0.03, BW + 0.024, 0.006), M((x, 0, BT - 0.075)), MT['ss'], bevel=0.001)
for xe in (CX0, CX1):  # end guards
    b.box((0.003, BW + 0.03, 0.10), M((xe + (0.06 if xe > 0 else -0.06), 0, BT - 0.05)), MT['ss'], bevel=0.001)
b.build('GEO-conveyor_frame', C['CONVEYOR'], origin=(cxm, 0, BT - 0.05))

b = Builder()  # belt = top run + return run + wraps (moving part: Unity scrolls UV / moves bottles)
b.box((L_, BW, 0.008), M((cxm, 0, BT - 0.004)), MT['belt'], bevel=0.001, segs=1)
b.box((L_, BW, 0.008), M((cxm, 0, BT - 0.074)), MT['belt'], bevel=0.001, segs=1)
for xe, sgn in ((CX0, -1), (CX1, 1)):
    pts = [Vector((xe + sgn * 0.035 * math.sin(a), 0, BT - 0.039 + 0.035 * math.cos(a))) for a in np.linspace(0, PI, 10)]
    for k in range(len(pts) - 1):
        mid = (pts[k] + pts[k + 1]) / 2
        d_ = pts[k + 1] - pts[k]
        ang = math.atan2(d_.z, d_.x)
        b.box((d_.length + 0.002, BW, 0.008), M(mid, (0, -ang, 0)), MT['belt'], bevel=0, segs=1)
belt = b.build('GEO-conveyor_belt', C['CONVEYOR'], origin=(cxm, 0, BT))
# belt UVs: U across, V along X at 1 tile per 38.1 mm slat
uvl = belt.data.uv_layers[0]
for poly in belt.data.polygons:
    for li in poly.loop_indices:
        co = belt.data.vertices[belt.data.loops[li].vertex_index].co + belt.location
        uvl.data[li].uv = ((co.y + BW / 2) / BW, co.x / 0.0381)

for nm, xe in (('GEO-conveyor_roller_idler', CX0), ('GEO-conveyor_roller_drive', CX1)):  # separate: rotating parts
    b = Builder()
    b.cyl(0.031, BW + 0.004, M((xe, 0, BT - 0.039), (PI / 2, 0, 0)), MT['plastic_black'], segs=24)
    for k in range(-2, 3):  # sprocket teeth hint
        b.cyl(0.034, 0.012, M((xe, k * 0.025, BT - 0.039), (PI / 2, 0, 0)), MT['plastic_black'], segs=12)
    b.cyl(0.010, BW + 0.08, M((xe, 0, BT - 0.039), (PI / 2, 0, 0)), MT['ss_dark'], segs=12)
    b.build(nm, C['CONVEYOR'], origin=(xe, 0, BT - 0.039))

b = Builder()  # bearings + drive gearmotor at exit end (operator side)
for xe in (CX0, CX1):
    for s in (-1, 1):
        b.box((0.05, 0.02, 0.05), M((xe, s * (BW / 2 + 0.03), BT - 0.039)), MT['paint_dark'], bevel=0.004)
GM = Vector((CX1, -(BW / 2 + 0.09), BT - 0.039))
b.box((0.11, 0.09, 0.11), M(GM), MT['paint_grey'], bevel=0.01)
b.cyl(0.055, 0.17, M(GM + Vector((0, 0, -0.14))), MT['paint_grey'], segs=24)
for i in range(10):
    a = 2 * PI * i / 10
    b.box((0.004, 0.012, 0.15), M(GM + Vector((0.058 * math.cos(a), 0.058 * math.sin(a), -0.14)), (0, 0, a)), MT['paint_grey'], bevel=0.0)
b.box((0.07, 0.06, 0.05), M(GM + Vector((0.07, 0, -0.10))), MT['paint_grey'], bevel=0.005)
b.build('GEO-conveyor_drive_motor', C['CONVEYOR'], origin=GM)

b = Builder()  # legs outside the filler table, with height-adjust feet
for x in (CX0 + 0.25, -1.20, 1.25):
    for s in (-1, 1):
        y = s * (BW / 2 + 0.03)
        b.box((0.04, 0.04, BT - 0.17), M((x, y, (BT - 0.10) / 2 + 0.035)), MT['ss'], bevel=0.003)
        b.cyl(0.006, 0.05, M((x, y, 0.045)), MT['ss_dark'], segs=8)
        b.cyl(0.035, 0.02, M((x, y, 0.01)), MT['rubber'], segs=16, r2=0.03)
    b.box((0.03, BW + 0.10, 0.03), M((x, 0, 0.25)), MT['ss'], bevel=0.003)
    b.box((0.03, BW + 0.10, 0.03), M((x, 0, BT - 0.115)), MT['ss'], bevel=0.003)
b.build('GEO-conveyor_legs', C['CONVEYOR'])

# guide rails: 2 round rods per side, adjustable brackets with orange clamp levers
RAIL_Y = D['bottle_d'] / 2 + 0.003 + 0.006  # 3 mm clearance to the bottle (assumption)
b = Builder()
for s in (-1, 1):
    for z in (BT + 0.05, BT + 0.15):
        b.cyl(0.006, L_ - 0.10, M((cxm, s * RAIL_Y, z), (0, PI / 2, 0)), MT['ss'], segs=12)
b.build('GEO-conveyor_guide_rails', C['CONVEYOR'], origin=(cxm, 0, BT + 0.10))
b = Builder()
for x in (-1.85, -1.30, -0.75, 0.75, 1.20, 1.65):
    for s in (-1, 1):
        y_out = s * (BW / 2 + 0.07)
        b.box((0.03, 0.006, 0.20), M((x, s * (BW / 2 + 0.016), BT + 0.02)), MT['ss'], bevel=0.001)         # upright on frame
        for z in (BT + 0.05, BT + 0.15):
            b.cyl(0.005, abs(y_out - s * RAIL_Y), M((x, (y_out + s * RAIL_Y) / 2, z), (PI / 2, 0, 0)), MT['ss'], segs=8)
            b.box((0.022, 0.022, 0.022), M((x, s * (BW / 2 + 0.03), z)), MT['ss_dark'], bevel=0.002)      # clamp block
        if s == -1:
            b.box((0.012, 0.045, 0.012), M((x, y_out - 0.02, BT + 0.10), (0.4, 0, 0)), MT['plastic_orange'], bevel=0.004)
b.build('GEO-conveyor_rail_brackets', C['CONVEYOR'])

# FILLING MACHINE â€” FRAME
b = Builder()  # base cabinet with doors (stainless)
CAB_Y0, CAB_Y1 = -0.24, 0.52
b.box((1.60, CAB_Y1 - CAB_Y0, TZ - 0.10), M((0, (CAB_Y0 + CAB_Y1) / 2, (TZ - 0.10) / 2 + 0.08)), MT['ss'], bevel=0.004)
for x in (-0.40, 0.40):  # door panels, slightly proud, with handles
    b.box((0.76, 0.006, TZ - 0.20), M((x, CAB_Y0 - 0.003, (TZ - 0.10) / 2 + 0.08)), MT['ss'], bevel=0.002)
    b.box((0.025, 0.02, 0.025), M((x + (0.30 if x < 0 else -0.30), CAB_Y0 - 0.012, 0.50)), MT['ss_dark'], bevel=0.004)
    b.cyl(0.012, 0.008, M((x + (0.30 if x < 0 else -0.30), CAB_Y0 - 0.024, 0.50), (PI / 2, 0, 0)), MT['ss_dark'], segs=6)
for x in (-0.74, 0.74):
    for y in (CAB_Y0 + 0.06, CAB_Y1 - 0.06):
        b.cyl(0.008, 0.06, M((x, y, 0.05)), MT['ss_dark'], segs=8)
        b.cyl(0.04, 0.02, M((x, y, 0.01)), MT['rubber'], segs=16)
b.build('GEO-filler_base_cabinet', C['FRAME'], origin=(0, 0, 0))
b = Builder()  # table top with raised drip lip and drain
b.box((1.64, CAB_Y1 - CAB_Y0 + 0.04, 0.02), M((0, (CAB_Y0 + CAB_Y1) / 2, TZ - 0.01)), MT['ss'], bevel=0.003)
for s in (-1, 1):
    b.box((1.64, 0.004, 0.035), M((0, (CAB_Y0 - 0.02) if s < 0 else (CAB_Y1 + 0.02), TZ + 0.012)), MT['ss'], bevel=0.001)
    b.box((0.004, CAB_Y1 - CAB_Y0 + 0.04, 0.035), M((s * 0.82, (CAB_Y0 + CAB_Y1) / 2, TZ + 0.012)), MT['ss'], bevel=0.001)
b.cyl(0.03, 0.004, M((0.55, 0.30, TZ + 0.001)), MT['ss_dark'], segs=24)
b.build('GEO-filler_tabletop', C['FRAME'], origin=(0, 0, TZ))

# conveyor support brackets on the table
b = Builder()
for x in (-0.65, 0.0, 0.65):
    for s in (-1, 1):
        b.box((0.05, 0.03, BT - 0.10 - TZ), M((x, s * (BW / 2 + 0.03), (BT - 0.10 + TZ) / 2)), MT['ss'], bevel=0.002)
        b.box((0.08, 0.06, 0.006), M((x, s * (BW / 2 + 0.03), TZ + 0.003)), MT['ss'], bevel=0.001)
b.build('GEO-filler_conveyor_brackets', C['FRAME'])

GY = 0.30          # gantry plane (behind the conveyor)
TOPZ = 2.00
b = Builder()      # columns, top beam, cover box, guide rods, cross braces
for x in (-0.68, 0.68):
    b.box((0.08, 0.08, TOPZ - TZ), M((x, GY, (TOPZ + TZ) / 2)), MT['ss'], bevel=0.004)
    b.box((0.16, 0.16, 0.012), M((x, GY, TZ + 0.006)), MT['ss'], bevel=0.002)
    for dx in (-0.05, 0.05):
        for dy in (-0.05, 0.05):
            b.cyl(0.006, 0.012, M((x + dx, GY + dy, TZ + 0.018)), MT['ss_dark'], segs=6)
b.box((1.48, 0.20, 0.16), M((0, GY, TOPZ + 0.08)), MT['ss'], bevel=0.006)          # top housing (lift drive)
b.box((1.44, 0.004, 0.12), M((0, GY - 0.102, TOPZ + 0.08)), MT['ss_dark'], bevel=0.001)  # access panel
for x in (-0.6, 0.6):
    for z in (TOPZ + 0.04, TOPZ + 0.12):
        b.cyl(0.005, 0.006, M((x, GY - 0.106, z), (PI / 2, 0, 0)), MT['ss_dark'], segs=6)
for x in (-0.50, 0.50):  # linear guide rods + end blocks
    b.cyl(0.015, TOPZ - TZ - 0.02, M((x, GY, (TOPZ + TZ) / 2)), MT['ss_dark'], segs=20)
    for z in (TZ + 0.03, TOPZ - 0.02):
        b.box((0.06, 0.05, 0.04), M((x, GY, z)), MT['ss'], bevel=0.004)
b.box((1.28, 0.04, 0.04), M((0, GY + 0.05, 1.10)), MT['ss'], bevel=0.003)    # rear stiffener
b.build('GEO-filler_gantry_frame', C['FRAME'], origin=(0, GY, TZ))

b = Builder()  # lift cylinder (static body); rod is part of the carriage
b.cyl(0.035, 0.26, M((0, GY, TOPZ - 0.13)), MT['alu'], segs=24)
for z in (TOPZ - 0.005, TOPZ - 0.255):
    b.box((0.08, 0.08, 0.025), M((0, GY, z)), MT['alu'], bevel=0.003)
for dx in (-0.032, 0.032):
    for dy in (-0.032, 0.032):
        b.cyl(0.004, 0.26, M((dx, GY + dy, TOPZ - 0.13)), MT['ss_dark'], segs=6)
b.cyl(0.006, 0.02, M((0.045, GY, TOPZ - 0.03), (0, PI / 2, 0)), MT['fitting_blue'], segs=8)
b.cyl(0.006, 0.02, M((0.045, GY, TOPZ - 0.235), (0, PI / 2, 0)), MT['fitting_blue'], segs=8)
b.build('GEO-filler_lift_cylinder', C['FRAME'], origin=(0, GY, TOPZ))

b = Builder()  # acrylic guards in stainless frames (sides + back)
for x in (-0.80, 0.80):
    b.box((0.004, 0.70, 0.90), M((x, 0.13, TZ + 0.55)), MT['acrylic'], bevel=0)
    b.sweep([(x, -0.22, TZ + 0.10), (x, -0.22, TZ + 1.00), (x, 0.48, TZ + 1.00), (x, 0.48, TZ + 0.10), (x, -0.22, TZ + 0.10)], 0.008, MT['ss'], segs=8, caps=False)
b.box((1.56, 0.004, 0.90), M((0, 0.50, TZ + 0.55)), MT['acrylic'], bevel=0)
b.build('GEO-filler_guards_acrylic', C['FRAME'])

# NOZZLE CARRIAGE (moving: dives nozzles)
TIP = D['tip_park']
CAR_Z = TIP + 0.49
b = Builder()
b.box((0.86, 0.04, 0.05), M((0, 0.065, CAR_Z)), MT['ss'], bevel=0.004)                  # nozzle bar
b.box((1.08, 0.06, 0.05), M((0, GY, CAR_Z)), MT['ss'], bevel=0.004)                     # rear bar
for x in (-0.50, 0.50):
    b.box((0.05, GY - 0.065, 0.04), M((x * 0.86, (GY + 0.065) / 2, CAR_Z)), MT['ss'], bevel=0.004)  # arms
    b.box((0.07, 0.07, 0.10), M((x, GY, CAR_Z)), MT['alu'], bevel=0.006)                    # linear bearing
b.cyl(0.010, TOPZ - 0.255 - CAR_Z, M((0, GY, (TOPZ - 0.255 + CAR_Z) / 2)), MT['ss_dark'], segs=16)  # piston rod
b.box((0.05, 0.05, 0.03), M((0, GY, CAR_Z + 0.035)), MT['ss'], bevel=0.003)
carriage = b.build('GEO-nozzle_carriage', C['FILLING_MACHINE'], origin=(0, GY, CAR_Z))

# cable drag chain between the top housing and the carriage (as on the real machine)
b = Builder()
cx = 0.62
zt, zb = TOPZ - 0.01, CAR_Z + 0.05
rr = 0.07
path = [Vector((cx - 0.02, GY - 0.04, zt))]
path += [Vector((cx + rr - rr * math.cos(a), GY - 0.04, zb + rr - rr * math.sin(a) if False else zb + (zt - zb) * 0 + 0)) for a in []]
segs_ = []
n_link = 26
pts = []
for i in range(n_link + 1):
    t = i / n_link
    if t < 0.4:
        pts.append(Vector((cx, GY - 0.04, zt - (zt - zb - rr) * (t / 0.4))))
    elif t < 0.6:
        a = PI * (t - 0.4) / 0.2
        pts.append(Vector((cx + rr - rr * math.cos(a), GY - 0.04, zb + rr - rr * math.sin(a))))
    else:
        pts.append(Vector((cx + 2 * rr, GY - 0.04, zb + rr + (zt - zb - rr) * ((t - 0.6) / 0.4) * 0.35)))
for p, q in zip(pts[:-1], pts[1:]):
    d_ = q - p
    ang = math.atan2(d_.x, d_.z)
    b.box((0.035, 0.06, d_.length * 0.92), M((p + q) / 2, (0, ang, 0)), MT['plastic_black'], bevel=0.002)
b.build('GEO-filler_cable_dragchain', C['FRAME'], origin=pts[0])

# MANIFOLD
MAN_Y, MAN_Z = 0.18, 1.82
b = Builder()
b.cyl(0.024, MAN_X1 - MAN_X0, M(((MAN_X0 + MAN_X1) / 2, MAN_Y, MAN_Z), (0, PI / 2, 0)), MT['ss'], segs=24)
b.lathe([(0.0, 0.0), (0.024, 0.0), (0.024, 0.006), (0.018, 0.016), (0.0, 0.02)], M((MAN_X1, MAN_Y, MAN_Z), (0, PI / 2, 0)), MT['ss'], segs=24)  # end cap
b.cyl(0.032, 0.03, M((MAN_X0 - 0.015, MAN_Y, MAN_Z), (0, PI / 2, 0)), MT['ss'], segs=24)  # tri-clamp ferrule
b.cyl(0.036, 0.012, M((MAN_X0 - 0.015, MAN_Y, MAN_Z), (0, PI / 2, 0)), MT['ss_dark'], segs=24)
for x in NOZ_X:  # outlet stubs pointing forward-down with hose barbs
    b.cyl(0.009, 0.05, M((x, MAN_Y - 0.03, MAN_Z - 0.012), (PI / 2 + 0.5, 0, 0)), MT['ss'], segs=12)
    b.cyl(0.0065, 0.03, M((x, MAN_Y - 0.062, MAN_Z - 0.03), (PI / 2 + 0.5, 0, 0)), MT['ss'], segs=12)
for x in (-0.38, 0.38):  # hangers to the top housing
    b.box((0.04, 0.012, TOPZ - MAN_Z), M((x, MAN_Y + 0.03, (TOPZ + MAN_Z) / 2)), MT['ss'], bevel=0.002)
    b.box((0.04, GY - MAN_Y - 0.08, 0.012), M((x, (MAN_Y + GY - 0.1) / 2 + 0.03, TOPZ - 0.006)), MT['ss'], bevel=0.002)
    b.sweep([Vector((x, MAN_Y + 0.028, MAN_Z - 0.026)), *[Vector((x, MAN_Y + 0.028 * math.cos(a), MAN_Z - 0.028 * math.sin(a))) for a in np.linspace(0, PI, 9)][1:],
             Vector((x, MAN_Y - 0.028, MAN_Z + 0.02))], 0.003, MT['ss_dark'], segs=6, caps=False)
b.build('GEO-manifold_distributor', C['MANIFOLD'], origin=((MAN_X0 + MAN_X1) / 2, MAN_Y, MAN_Z))

# SIX NOZZLES (each its own collection + root empty)
NOZ_ROOTS = []
for k, x in enumerate(NOZ_X, start=1):
    c = C[f'NOZZLE_{k:02d}']
    root = empty(f'NOZZLE_{k:02d}', (x, 0, TIP), c, size=0.04, shape='ARROWS')   # origin = nozzle tip (park)
    set_parent(root, carriage)
    NOZ_ROOTS.append(root)
    T = Vector((x, 0, TIP))
    b = Builder()   # diving tube + tip + centring cone
    b.lathe([(0.0, 0.004), (0.0035, 0.004), (0.0035, 0.0), (0.005, 0.0), (0.0075, 0.012), (0.0075, 0.17),
             (0.016, 0.195), (0.017, 0.205), (0.0075, 0.222), (0.0075, 0.30)], M(T), MT['ss'], segs=24)
    b.build(f'GEO-nozzle_{k:02d}_tube', c, origin=T)
    b = Builder()   # anti-drip valve body + pneumatic actuator + fittings
    b.lathe([(0.0, 0.295), (0.012, 0.295), (0.016, 0.305), (0.016, 0.36), (0.012, 0.37), (0.0, 0.37)], M(T), MT['ss'], segs=24)
    for z in (0.30, 0.365):
        b.cyl(0.0175, 0.008, M(T + Vector((0, 0, z))), MT['ss_dark'], segs=6)            # hex nuts
    b.cyl(0.0125, 0.06, M(T + Vector((0, 0, 0.40))), MT['alu'], segs=20)                # actuator
    b.cyl(0.0045, 0.022, M(T + Vector((0.016, 0, 0.415)), (0, PI / 2, 0)), MT['fitting_blue'], segs=8)
    b.cyl(0.006, 0.03, M(T + Vector((0, 0.025, 0.33)), (PI / 2, 0, 0)), MT['ss'], segs=12)  # product inlet barb
    b.build(f'GEO-nozzle_{k:02d}_valve', c, origin=T + Vector((0, 0, 0.33)))
    b = Builder()   # holder clamp to the carriage bar
    b.box((0.034, 0.05, 0.035), M(T + Vector((0, 0.04, 0.475))), MT['ss'], bevel=0.003)
    b.cyl(0.0125, 0.04, M(T + Vector((0, 0, 0.455))), MT['ss'], segs=20)
    b.cyl(0.004, 0.02, M(T + Vector((0.019, 0.04, 0.475)), (0, PI / 2, 0)), MT['ss_dark'], segs=6)
    b.box((0.012, 0.03, 0.012), M(T + Vector((0.03, 0.04, 0.475)), (0, 0, 0)), MT['plastic_black'], bevel=0.003)
    b.build(f'GEO-nozzle_{k:02d}_holder', c, origin=T + Vector((0, 0.04, 0.475)))
    b = Builder()   # pink product hose: manifold stub -> valve inlet
    p0 = Vector((x, MAN_Y - 0.075, MAN_Z - 0.04))
    p3 = T + Vector((0, 0.04, 0.33))
    b.sweep(L.bezier(p0, p0 + Vector((0, -0.05, -0.10)), p3 + Vector((0, 0.12, 0.05)), p3, 20), 0.008, MT['hose'], segs=12)
    b.build(f'GEO-nozzle_{k:02d}_hose', c, origin=p3)
    for nm in ('tube', 'valve', 'holder', 'hose'):
        set_parent(bpy.data.objects[f'GEO-nozzle_{k:02d}_{nm}'], root)
# black air lines bundle to actuators (static look, on the carriage)
b = Builder()
for k, x in enumerate(NOZ_X):
    p0 = Vector((x + 0.026, 0.0, TIP + 0.415))
    b.sweep(L.bezier(p0, p0 + Vector((0.04, 0.02, 0.0)), Vector((x + 0.03, 0.07, CAR_Z - 0.05)), Vector((x + 0.03, 0.09, CAR_Z - 0.03)), 10), 0.003, MT['plastic_black'], segs=6)
b.build('GEO-nozzle_airlines', C['FILLING_MACHINE'], origin=(0, 0.065, CAR_Z))
set_parent(bpy.data.objects['GEO-nozzle_airlines'], carriage)

def label_patch(b, r, z0, z1, material, a0=-PI / 2 - 1.05, a1=-PI / 2 + 1.05, n=14):
    """Curved front label (faces -Y = operator side), slightly proud of the body."""
    bm = b.bm
    before = set(bm.faces)
    cols = [(bm.verts.new((r * math.cos(a), r * math.sin(a), z0)), bm.verts.new((r * math.cos(a), r * math.sin(a), z1)))
            for a in np.linspace(a0, a1, n)]
    for (l0, l1), (r0, r1) in zip(cols[:-1], cols[1:]):
        bm.faces.new((l0, r0, r1, l1))
    b._tag(before, material, True)


# BOTTLES (one shared mesh, 6 instances)
R = D['bottle_d'] / 2
wall = 0.0015
outer = [(0.0, 0.0), (0.028, 0.0), (0.033, 0.0015), (0.0352, 0.0045), (0.036, 0.010), (0.036, 0.165), (0.0356, 0.174),
         (0.0335, 0.192), (0.0285, 0.212), (0.0215, 0.229), (0.0165, 0.240), (0.0145, 0.247), (0.0145, 0.253),
         (0.0168, 0.2545), (0.0168, 0.2585), (0.0145, 0.2595), (0.0145, 0.270)]
inner = [(0.0125, 0.270), (0.0125, 0.247), (0.0145, 0.239), (0.0200, 0.228), (0.0270, 0.211), (0.0320, 0.192),
         (0.0342, 0.174), (0.0345, 0.165), (0.0345, 0.010), (0.0335, 0.005), (0.026, 0.0018), (0.0, 0.0018)]
b = Builder()
b.lathe(outer + inner, M(), MT['bottle'], segs=40)
label_patch(b, R + 0.0004, 0.05, 0.145, MT['label'])
bottle0 = b.build('GEO-bottle_01', C['BOTTLES'])
bottle0.data.name = 'MESH-bottle_650ml'
BOTTLES = [bottle0]
for k in range(2, 7):
    o = bottle0.copy()          # linked duplicate: same mesh data
    o.name = f'GEO-bottle_{k:02d}'
    C['BOTTLES'].objects.link(o)
    BOTTLES.append(o)
for k, (o, x) in enumerate(zip(BOTTLES, NOZ_X), start=1):
    o.location = (x, 0, BT)     # origin = bottle base centre (nominal, perfectly aligned)
    empty(f'BOTTLE_{k:02d}_MOUTH', (x, 0, BT + D['bottle_h']), C['BOTTLES'], parent=o, size=0.015)
    empty(f'POS_BOTTLE_{k:02d}', (x, 0, BT), C['CONVEYOR'], size=0.04, shape='CIRCLE').rotation_euler = (PI / 2, 0, 0)

# PNEUMATIC STOPPERS
STOP_EXIT_X = NOZ_X[0] + R               # pad face touches bottle 1 when extended
STOP_ENTRY_X = NOZ_X[5] - D['pitch']     # side clamp on bottle 7 (queue), centred on it
SY = -(BW / 2 + 0.012)                   # operator-side frame
for nm, X in (('exit', STOP_EXIT_X), ('entry', STOP_ENTRY_X)):
    base = Vector((X, SY - 0.17, BT + 0.024))
    b = Builder()   # ISO cylinder body (profile barrel + end caps + tie rods), mount bracket
    b.box((0.032, 0.11, 0.032), M(base), MT['alu'], bevel=0.003)
    for dy in (-0.058, 0.058):
        b.box((0.038, 0.012, 0.038), M(base + Vector((0, dy, 0))), MT['alu'], bevel=0.003)
    for dx in (-0.014, 0.014):
        for dz in (-0.014, 0.014):
            b.cyl(0.002, 0.13, M(base + Vector((dx, 0, dz)), (PI / 2, 0, 0)), MT['ss_dark'], segs=6)
    for dy in (-0.045, 0.045):
        b.cyl(0.005, 0.022, M(base + Vector((0, dy, 0.026))), MT['fitting_blue'], segs=8)
    b.box((0.05, 0.08, 0.006), M(base + Vector((0, 0.07, -0.022))), MT['ss'], bevel=0.001)     # bracket plate
    b.box((0.05, 0.006, 0.06), M((X, SY - 0.004, BT - 0.01)), MT['ss'], bevel=0.001)           # bolted to frame
    b.box((0.05, 0.13, 0.006), M((X, SY - 0.07, BT - 0.022)), MT['ss'], bevel=0.001)
    b.box((0.012, 0.04, 0.012), M(base + Vector((0.025, 0.06, -0.035)), (0.5, 0, 0)), MT['plastic_orange'], bevel=0.004)
    b.build(f'GEO-stopper_{nm}_body', C['PNEUMATIC_SYSTEM'], origin=base)
    b = Builder()   # piston rod + pad (moving part, +Y = extend). Modelled EXTENDED (filling state).
    rod0 = base + Vector((0, 0.064, 0))
    if nm == 'exit':   # gate across the belt, face touching bottle 1
        pad_c, pad_s = Vector((X + 0.005, 0.0, BT + 0.024)), (0.010, 0.07, 0.04)
    else:              # side clamp pressing bottle 7 against the far rail (holds the queue)
        pad_c, pad_s = Vector((X, -R - 0.007, BT + 0.024)), (0.05, 0.012, 0.04)
    rod_end = pad_c.y - pad_s[1] / 2 - 0.006
    rl = rod_end - rod0.y
    b.cyl(0.005, rl, M(rod0 + Vector((0, rl / 2, 0)), (PI / 2, 0, 0)), MT['ss_dark'], segs=12)
    b.box((0.03, 0.012, 0.03), M(Vector((X, rod_end, BT + 0.024))), MT['ss'], bevel=0.002)
    b.box(pad_s, M(pad_c), MT['rubber'], bevel=0.003)
    b.build(f'GEO-stopper_{nm}_rod', C['PNEUMATIC_SYSTEM'], origin=rod0)
b = Builder()  # air lines + FRL unit on the cabinet side
FRL = Vector((-0.83, 0.10, 0.55))
b.box((0.05, 0.05, 0.12), M(FRL), MT['alu'], bevel=0.004)
b.cyl(0.022, 0.08, M(FRL + Vector((0, 0, -0.10))), MT['glass'], segs=20)
b.cyl(0.02, 0.012, M(FRL + Vector((-0.035, 0, 0.03)), (0, PI / 2, 0)), MT['dial'], segs=20)
for X in (STOP_EXIT_X, STOP_ENTRY_X):
    for dy in (-0.045, 0.045):
        p0 = Vector((X, SY - 0.17 + dy, BT + 0.062))
        b.sweep(L.bezier(p0, p0 + Vector((0, 0, 0.05)), Vector((X, -0.16, BT - 0.10)), Vector((X - 0.05, -0.10, TZ + 0.008)), 14), 0.003, MT['fitting_blue'] if dy < 0 else MT['plastic_black'], segs=6)
b.build('GEO-pneumatic_FRL_airlines', C['PNEUMATIC_SYSTEM'], origin=FRL)

# CONTROL CABINET + HMI
CC = Vector((1.55, 0.62, 0))
b = Builder()
b.box((0.80, 0.10, 0.10), M(CC + Vector((0, 0, 0.05))), MT['paint_dark'], bevel=0.004)       # plinth
b.box((0.80, 0.40, 1.60), M(CC + Vector((0, 0, 0.90))), MT['paint_grey'], bevel=0.008)       # body
b.box((0.84, 0.44, 0.02), M(CC + Vector((0, 0, 1.71))), MT['paint_grey'], bevel=0.006)       # roof
b.build('GEO-cabinet_body', C['CONTROL_CABINET'], origin=CC)
DOOR = CC + Vector((0, -0.205, 0.90))
b = Builder()
b.box((0.76, 0.02, 1.54), M(DOOR), MT['paint_grey'], bevel=0.006)
for z in (-0.6, 0.6):
    b.cyl(0.012, 0.06, M(DOOR + Vector((-0.39, 0.0, z))), MT['paint_dark'], segs=12)          # hinges
b.box((0.03, 0.03, 0.14), M(DOOR + Vector((0.33, -0.02, 0.0))), MT['paint_dark'], bevel=0.01)  # handle
b.box((0.18, 0.004, 0.10), M(DOOR + Vector((0.0, -0.012, -0.55))), MT['label'], bevel=0.0)    # nameplate
for i in range(6):  # louvre vents
    b.box((0.20, 0.008, 0.008), M(DOOR + Vector((0, -0.012, -0.68 + i * 0.02))), MT['paint_dark'], bevel=0.002)
b.build('GEO-cabinet_door', C['CONTROL_CABINET'], origin=DOOR + Vector((-0.39, 0, 0)))
HMI = DOOR + Vector((0.0, -0.012, 0.38))
b = Builder()
b.box((0.24, 0.02, 0.17), M(HMI), MT['paint_dark'], bevel=0.006)
b.build('GEO-hmi_bezel', C['CONTROL_CABINET'], origin=HMI)
b = Builder()
b.box((0.20, 0.004, 0.125), M(HMI + Vector((0, -0.011, 0.0))), MT['screen'], bevel=0.0)
scr = b.build('GEO-hmi_screen', C['CONTROL_CABINET'], origin=HMI + Vector((0, -0.011, 0)))
# HMI screen image (simple ISA-101 style mock: grey UI, 6 nozzle tiles, one amber = misalignment warn)
hh, ww = 250, 400
ui = np.ones((hh, ww, 4)) * np.array([0.78, 0.79, 0.80, 1.0])
ui[hh - 34:, :, :3] = (0.20, 0.24, 0.30)                      # header bar (top = high row index)
for k in range(6):
    x0 = 20 + k * 62
    ui[110:180, x0:x0 + 50, :3] = (0.55, 0.57, 0.60)
    ui[115:130, x0 + 5:x0 + 45, :3] = (0.10, 0.65, 0.25) if k != 5 else (0.95, 0.65, 0.05)
ui[30:60, 20:380, :3] = (0.62, 0.64, 0.67)                    # trend strip
ui[44:47, 20:380, :3] = (0.15, 0.35, 0.75)
IMG_HMI = L.make_image('T_hmi_screen', ui.clip(0, 1))
sm = MT['screen']
bs = L._bsdf(sm)
tx = sm.node_tree.nodes.new('ShaderNodeTexImage'); tx.image = IMG_HMI
sm.node_tree.links.new(tx.outputs['Color'], bs.inputs['Base Color'])
sm.node_tree.links.new(tx.outputs['Color'], bs.inputs['Emission Color'])
uvl = scr.data.uv_layers[0]
for poly in scr.data.polygons:
    for li in poly.loop_indices:
        co = scr.data.vertices[scr.data.loops[li].vertex_index].co
        uvl.data[li].uv = (co.x / 0.20 + 0.5, co.z / 0.125 + 0.5)
for nm, mtl, dx in (('start', MT['btn_green'], -0.12), ('stop', MT['btn_red'], -0.04), ('reset', MT['paint_yellow'], 0.04)):
    b = Builder()
    P0 = DOOR + Vector((dx, -0.012, 0.13))
    b.cyl(0.02, 0.012, M(P0, (PI / 2, 0, 0)), MT['ss_dark'], segs=6)
    b.cyl(0.015, 0.02, M(P0 + Vector((0, -0.012, 0)), (PI / 2, 0, 0)), mtl, segs=20)
    b.build(f'GEO-button_{nm}', C['CONTROL_CABINET'], origin=P0)
for nm, mtl, dx in (('run', MT['lamp_green'], -0.12), ('fault', MT['lamp_red'], -0.04), ('warn', MT['lamp_amber'], 0.04)):
    b = Builder()
    P0 = DOOR + Vector((dx, -0.012, 0.04))
    b.cyl(0.018, 0.012, M(P0, (PI / 2, 0, 0)), MT['ss_dark'], segs=6)
    b.lathe([(0.0, 0.0), (0.012, 0.0), (0.012, 0.008), (0.0, 0.014)], M(P0 + Vector((0, -0.006, 0)), (PI / 2, 0, 0)), mtl, segs=20)
    b.build(f'GEO-indicator_{nm}', C['CONTROL_CABINET'], origin=P0)
b = Builder()  # emergency stop (visual only): yellow plate + red mushroom
P0 = DOOR + Vector((0.14, -0.012, 0.09))
b.box((0.09, 0.006, 0.09), M(P0), MT['paint_yellow'], bevel=0.003)
b.cyl(0.018, 0.03, M(P0 + Vector((0, -0.018, 0)), (PI / 2, 0, 0)), MT['btn_red'], segs=20)
b.lathe([(0.0, 0.0), (0.03, 0.0), (0.032, 0.008), (0.024, 0.016), (0.0, 0.018)], M(P0 + Vector((0, -0.032, 0)), (PI / 2, 0, 0)), MT['btn_red'], segs=28)
b.build('GEO-emergency_stop', C['CONTROL_CABINET'], origin=P0)
# stack light: 3 separate segments so Unity can drive them
SL = CC + Vector((0.30, 0, 1.72))
b = Builder()
b.cyl(0.03, 0.02, M(SL + Vector((0, 0, 0.01))), MT['paint_dark'], segs=20)
b.cyl(0.008, 0.10, M(SL + Vector((0, 0, 0.07))), MT['ss_dark'], segs=10)
b.lathe([(0.0, 0.0), (0.028, 0.0), (0.028, 0.012), (0.0, 0.02)], M(SL + Vector((0, 0, 0.44))), MT['paint_dark'], segs=20)
b.build('GEO-stacklight_base', C['CONTROL_CABINET'], origin=SL)
for i, (nm, mtl) in enumerate((('green', MT['lamp_green']), ('amber', MT['lamp_amber']), ('red', MT['lamp_red']))):
    b = Builder()
    z0 = SL.z + 0.12 + i * 0.105
    b.cyl(0.028, 0.10, M(Vector((SL.x, SL.y, z0 + 0.05))), mtl, segs=24)
    b.cyl(0.029, 0.005, M(Vector((SL.x, SL.y, z0 + 0.1025))), MT['paint_dark'], segs=24)
    b.build(f'GEO-stacklight_{nm}', C['CONTROL_CABINET'], origin=(SL.x, SL.y, z0))
b = Builder()  # cable tray / conduit: cabinet roof -> filler top housing
p0 = CC + Vector((-0.25, 0.0, 1.72))
p3 = Vector((0.74, GY, TOPZ + 0.08))
b.sweep(L.bezier(p0, p0 + Vector((0, 0, 0.35)), p3 + Vector((0.45, 0, 0.0)), p3, 24), 0.016, MT['plastic_black'], segs=12)
p0b = CC + Vector((-0.38, -0.05, 0.12))
b.sweep(L.bezier(p0b, p0b + Vector((-0.2, 0, 0)), Vector((0.95, -0.20, 0.05)), Vector((0.80, -0.20, 0.10)), 16), 0.010, MT['plastic_black'], segs=10)
b.build('GEO-cabinet_cable_conduits', C['CONTROL_CABINET'])

exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'build_scene.py'), encoding='utf-8-sig').read())
