"""Build Skunkie, the Skunkworks robot-skunk mascot, as a rigged, animated glTF.

Run with Blender's Python module:  python build_skunkie.py OUTPUT.glb
Free tools only (Blender / bpy). Modelled from the approved Skunkie front render: body parts are placed from
its pixel positions, and the head is shaped from its silhouette and wears its
face markings (skunkie-face.png, made by make_face.py). The robot
parts are rigid, so each part follows one bone (no skin weights needed).
Character faces -Y, Z up, about 1 unit tall; glTF export converts to Y up.
"""
import json, math, os, sys
import bpy, bmesh
from mathutils import Vector, Euler

OUT = sys.argv[-1] if sys.argv[-1].endswith('.glb') else 'skunkie.glb'
HERE = os.path.dirname(os.path.abspath(__file__))
# EMBED_FACE=0 leaves the face image out of the file (the website loads it separately)
EMBED_FACE = os.environ.get('EMBED_FACE', '1') != '0'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

# ---------- materials ----------
def mat(name, color, rough=.35, metal=0., emit=None, strength=0., coat=0.):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if coat:
        b.inputs['Coat Weight'].default_value = coat
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = strength
    return m

WHITE = mat('Plating white', (.84, .845, .85), .28, coat=.5)
FUR = mat('Fur charcoal', (.027, .027, .031), .5)
JOINT = mat('Joint black', (.012, .012, .014), .32, .2)
CYAN = mat('Core cyan', (.0, .55, .95), .2, emit=(.02, .6, 1.), strength=3.)
FLAME = mat('Flame', (1., .45, .05), .5, emit=(1., .35, .02), strength=1.6)
FLAMECORE = mat('Flame core', (1., .9, .4), .5, emit=(1., .8, .2), strength=2.2)
METAL = mat('Jet metal', (.55, .57, .6), .3, .9)
# face markings: charcoal head with the white mask, eyes and nose painted from the render
FACE = mat('Face markings', (1, 1, 1), .42)
if EMBED_FACE:
    nt = FACE.node_tree
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(os.path.join(HERE, 'skunkie-face.png'))
    nt.links.new(tex.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])

# Positions are read off the 1024px front render: x from the face axis, z from the floor line.
PX = 1 / 670
def P(x, y):
    return (x - 478) * PX, (845 - y) * PX

# ---------- helpers ----------
parts = []  # (object, bone)

def finish(o, m, bone, smooth=True, sub=1):
    o.data.materials.append(m)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    if sub and max(o.dimensions) > .09:  # small parts stay unsubdivided to keep the file light
        mod = o.modifiers.new('sub', 'SUBSURF')
        mod.levels = sub
        mod.render_levels = sub
    parts.append((o, bone))
    return o

def sphere(name, loc, scale, m, bone, rot=(0, 0, 0), sub=1, seg=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    return finish(o, m, bone, sub=sub)

def capsule(name, a, b, r, m, bone, sub=1):
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=r, depth=d.length, location=(a + b) / 2)
    o = bpy.context.object
    o.name = name
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    # round the ends: bevel the caps
    bev = o.modifiers.new('round', 'BEVEL')
    bev.width = r * .55
    bev.segments = 4
    bev.limit_method = 'ANGLE'
    return finish(o, m, bone, sub=sub)

def torus(name, loc, major, minor, m, bone, rot=(math.pi / 2, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, location=loc, rotation=rot,
                                     major_segments=32, minor_segments=10)
    o = bpy.context.object
    o.name = name
    return finish(o, m, bone, sub=0)

def cone(name, loc, r, depth, m, bone, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    return finish(o, m, bone, sub=1)

# ---------- armature ----------
bpy.ops.object.armature_add(location=(0, 0, 0))
arm = bpy.context.object
arm.name = 'Skunkie'
arm.data.name = 'Skunkie rig'
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
eb.remove(eb[0])

def bone(name, head, tail, parent=None, roll=0):
    b = eb.new(name)
    b.head, b.tail, b.roll = head, tail, roll
    if parent:
        b.parent = eb[parent]
    return b

bone('root', (0, 0, 0), (0, .12, 0))
bone('hips', (0, 0, .29), (0, 0, .37), 'root')
bone('spine', (0, 0, .37), (0, 0, .55), 'hips')
bone('neck', (0, 0, .55), (0, 0, .58), 'spine')
bone('head', (0, 0, .58), (0, 0, .99), 'neck')
bone('jets', (0, .1, .44), (0, .1, .34), 'spine')
for s, x in (('L', 1), ('R', -1)):
    bone(f'upperarm.{s}', (x * .14, 0, .515), (x * .165, 0, .4), 'spine')
    bone(f'forearm.{s}', (x * .165, 0, .4), (x * .18, -.01, .28), f'upperarm.{s}')
    bone(f'hand.{s}', (x * .18, -.01, .28), (x * .185, -.015, .19), f'forearm.{s}')
    bone(f'thigh.{s}', (x * .085, 0, .3), (x * .087, 0, .21), 'hips')
    bone(f'shin.{s}', (x * .087, 0, .21), (x * .09, 0, .07), f'thigh.{s}')
    bone(f'foot.{s}', (x * .09, 0, .07), (x * .095, -.08, .02), f'shin.{s}')
bone('tail1', (.03, .08, .3), (.13, .16, .25), 'hips')
bone('tail2', (.13, .16, .25), (.26, .2, .29), 'tail1')
bone('tail3', (.26, .2, .29), (.27, .15, .48), 'tail2')
bpy.ops.object.mode_set(mode='OBJECT')

# ---------- legs ----------
for s, x in (('L', 1), ('R', -1)):
    sphere(f'shoe.{s}', (x * .097, -.035, .05), (.08, .112, .05), WHITE, f'foot.{s}')
    sphere(f'sole.{s}', (x * .097, -.035, .016), (.083, .115, .019), JOINT, f'foot.{s}', sub=0)
    capsule(f'sole light.{s}', (x * .072, -.152, .018), (x * .122, -.152, .018), .006, CYAN, f'foot.{s}', sub=0)
    capsule(f'ankle.{s}', (x * .091, -.005, .082), (x * .091, -.005, .108), .061, JOINT, f'shin.{s}')
    torus(f'ankle light.{s}', (x * .16, -.005, .1), .02, .0055, CYAN, f'shin.{s}', rot=(0, math.pi / 2, 0))
    capsule(f'shin.{s}', (x * .09, 0, .11), (x * .087, 0, .215), .064, WHITE, f'shin.{s}')
    sphere(f'knee.{s}', (x * .087, -.052, .212), (.045, .025, .038), JOINT, f'thigh.{s}')
    capsule(f'thigh.{s}', (x * .087, 0, .205), (x * .085, 0, .3), .066, WHITE, f'thigh.{s}')
# ---------- torso ----------
sphere('pelvis', (0, 0, .31), (.115, .08, .05), WHITE, 'hips')
sphere('belly', (0, 0, .365), (.112, .086, .052), JOINT, 'spine')
sphere('chest', (0, 0, .47), (.13, .095, .108), WHITE, 'spine')
torus('core ring', (0, -.094, .47), .034, .009, CYAN, 'spine')
sphere('core socket', (0, -.09, .47), (.028, .009, .028), JOINT, 'spine', sub=0)
for x in (1, -1):
    capsule('chest light', (x * .07, -.08, .485), (x * .095, -.066, .51), .0045, CYAN, 'spine', sub=0)
# ---------- arms ----------
for s, x in (('L', 1), ('R', -1)):
    sphere(f'shoulder.{s}', (x * .138, 0, .515), (.056, .056, .056), JOINT, f'upperarm.{s}')
    capsule(f'upperarm.{s}', (x * .145, 0, .5), (x * .163, 0, .41), .04, JOINT, f'upperarm.{s}')
    sphere(f'elbow.{s}', (x * .165, 0, .4), (.036, .036, .036), JOINT, f'forearm.{s}')
    capsule(f'forearm.{s}', (x * .17, -.003, .385), (x * .18, -.009, .3), .054, WHITE, f'forearm.{s}')
    torus(f'wrist light.{s}', (x * .233, -.008, .31), .022, .006, CYAN, f'forearm.{s}', rot=(0, math.pi / 2, 0))
    sphere(f'hand.{s}', (x * .185, -.014, .245), (.044, .036, .048), JOINT, f'hand.{s}')
    capsule(f'fingers.{s}', (x * .185, -.03, .22), (x * .185, -.036, .19), .025, JOINT, f'hand.{s}', sub=0)
    sphere(f'thumb.{s}', (x * .163, -.045, .25), (.014, .014, .024), JOINT, f'hand.{s}', sub=0)
capsule('neck', (0, 0, .53), (0, 0, .6), .045, JOINT, 'neck')
# rocket jets on the back (hidden unless the jets bone is scaled up)
for x in (.055, -.055):
    capsule('jet pack', (x, .1, .5), (x, .1, .41), .028, METAL, 'jets')
    cone('flame', (x, .1, .31), .028, .2, FLAME, 'jets', rot=(math.pi, 0, 0))
    cone('flame core', (x, .1, .34), .015, .13, FLAMECORE, 'jets', rot=(math.pi, 0, 0))

# ---------- head: shaped from the render's silhouette, face markings projected from the front ----------
prof = json.load(open(os.path.join(HERE, 'head-profile.json')))
raw = {int(k): v for k, v in prof['half'].items()}
half = {y: sum(raw[min(max(t, 268), 455)] for t in range(y - 14, y + 15)) / 29 for y in raw}  # smooth pixel steps
X0, Y0, X1, Y1 = prof['crop']
YTOP, YBOT, YEAR, DOME = 182, 466, 268, 140

def width(y):  # head half-width in render pixels at render row y (ears left out)
    if y < YEAR:
        return DOME * max(0., 1 - ((YEAR - y) / (YEAR - YTOP)) ** 3) ** (1 / 3)
    if y > 455:
        return half[455] * max(0., (YBOT - y) / (YBOT - 455)) ** .7
    a = int(y); f = y - a
    return half[a] * (1 - f) + half[min(a + 1, 455)] * f

def smooth(e0, e1, v):
    t = min(1., max(0., (v - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)

def snout(xr, y):  # how far the muzzle juts forward (render pixels)
    return 78 * math.exp(-(xr / 50) ** 2) * smooth(330, 430, y) * (1 - smooth(446, 466, y)) \
        + 10 * math.exp(-(xr / 90) ** 2) * smooth(230, 330, y)

# the back of the skull follows a much smoother outline than the front silhouette
_ys = [YTOP + (YBOT - YTOP) * i / 200 for i in range(201)]
_ws = [width(y) for y in _ys]
def back_width(y):
    i = (y - YTOP) / (YBOT - YTOP) * 200
    win = [_ws[j] for j in range(max(0, int(i) - 22), min(201, int(i) + 23))]
    return min(sum(win) / len(win), width(y) * 1.15 + 4)

RINGS, SEGS, HEAD_Y = 56, 72, .02
bm = bmesh.new()
uvl = bm.loops.layers.uv.new('UVMap')
top = bm.verts.new((0, HEAD_Y + 0, (845 - YTOP) * PX))
rings, uvs = [], {}
for k in range(1, RINGS):
    y = YTOP + (YBOT - YTOP) * (1 - math.cos(math.pi * k / RINGS)) / 2
    w0, wb = width(y), back_width(y)
    ring = []
    for j in range(SEGS):
        ph = 2 * math.pi * j / SEGS
        c, sn = math.cos(ph), math.sin(ph)
        w = w0 + (wb - w0) * (.6 if c >= 0 else min(1., .6 - c * 1.6))
        xr = w * sn
        depth = (.86 * w * c + snout(xr, y) * max(c, 0) ** 2) if c > 0 else 1.0 * w * c
        v = bm.verts.new((xr * PX, HEAD_Y - depth * PX, (845 - y) * PX))
        uvs[v] = ((xr + prof['cx'] - X0) / (X1 - X0), 1 - (y - Y0) / (Y1 - Y0))
        v.co.z += 0
        ring.append((v, c))
    rings.append(ring)
bottom = bm.verts.new((0, HEAD_Y, (845 - YBOT) * PX))
uvs[top] = (.5, 1.)
uvs[bottom] = (.5, 1 - (YBOT - Y0) / (Y1 - Y0))
faces = []
for j in range(SEGS):
    jn = (j + 1) % SEGS
    faces.append(bm.faces.new((top, rings[0][jn][0], rings[0][j][0])))
    for r in range(len(rings) - 1):
        a, b = rings[r], rings[r + 1]
        faces.append(bm.faces.new((a[j][0], a[jn][0], b[jn][0], b[j][0])))
    faces.append(bm.faces.new((rings[-1][j][0], rings[-1][jn][0], bottom)))
fronts = {v: c for ring in rings for v, c in ring}
for f in faces:
    f.smooth = True
    facing = sum(fronts.get(v, 0) for v in f.verts) / len(f.verts)
    f.material_index = 0 if facing > .12 else 1  # face markings on the front, plain fur behind
    for l in f.loops:
        l[uvl].uv = uvs[l.vert]
bm.normal_update()
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new('head')
bm.to_mesh(me)
bm.free()
head = bpy.data.objects.new('head', me)
scene.collection.objects.link(head)
me.materials.append(FACE)
me.materials.append(FUR)
parts.append((head, 'head'))
# rounded flap ears with a dark inner cup
for x in (1, -1):
    ex, ez = P(478 + x * 118, 214)
    sphere('ear', (ex, .03, ez), (.082, .04, .074), FUR, 'head', rot=(-.2, x * -.55, 0))
    sphere('ear inner', (ex - x * .004, -.003, ez - .006), (.055, .014, .05), JOINT, 'head', rot=(-.2, x * -.55, 0))

# ---------- tail: a thick skunk plume, dark with a white band and a cyan light ----------
pts = [(.03, .08, .3), (.14, .16, .235), (.26, .2, .27), (.3, .18, .39), (.25, .13, .5)]
radii = [.45, 1, 1.15, .95, .2]
for i, (a, b, m) in enumerate(((0, .4, FUR), (.4, .64, FACE_WHITE := mat('Tail white', (.84, .845, .85), .45)), (.64, 1, FUR))):
    curve = bpy.data.curves.new(f'tail curve {i}', 'CURVE')
    curve.dimensions = '3D'
    sp = curve.splines.new('BEZIER')
    sp.bezier_points.add(len(pts) - 1)
    for p, co, r in zip(sp.bezier_points, pts, radii):
        p.co = co
        p.radius = r
        p.handle_left_type = p.handle_right_type = 'AUTO'
    curve.bevel_depth = .062
    curve.bevel_resolution = 5
    curve.resolution_u = 20
    curve.use_fill_caps = True
    curve.bevel_factor_start = a
    curve.bevel_factor_end = min(1, b + (.01 if b < 1 else 0))
    o = bpy.data.objects.new(f'tail {i}', curve)
    scene.collection.objects.link(o)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.object
    o.data.materials.append(m)
    for f in o.data.polygons:
        f.use_smooth = True
    parts.append((o, ('tail1', 'tail2', 'tail3')[i]))
torus('tail light', (.33, .2, .31), .022, .006, CYAN, 'tail2', rot=(0, math.pi / 2, 0))

# ---------- parent every part to its bone, keeping world placement ----------
bpy.context.view_layer.update()
for o, b in parts:
    mw = o.matrix_world.copy()
    o.parent = arm
    o.parent_type = 'BONE'
    o.parent_bone = b
    bpy.context.view_layer.update()
    o.matrix_world = mw

# ---------- animation ----------
pb = arm.pose.bones
for p in pb:
    p.rotation_mode = 'XYZ'

def reset():
    for p in pb:
        p.rotation_euler = (0, 0, 0)
        p.location = (0, 0, 0)
        p.scale = (1, 1, 1)
    pb['jets'].scale = (.001, .001, .001)

def key(frame, poses):
    """poses: {bone: dict(r=(x,y,z) degrees, l=(x,y,z), s=(x,y,z))}"""
    reset()
    for name, v in poses.items():
        p = pb[name]
        if 'r' in v:
            r = v['r']
            if name.startswith(('upperarm', 'forearm')):
                # arm bones point down: the sideways lift is about the bone's Z axis
                r = (r[0], r[2], -r[1])
            p.rotation_euler = Euler([math.radians(a) for a in r])
        if 'l' in v:
            p.location = v['l']
        if 's' in v:
            p.scale = v['s']
    for p in pb:
        p.keyframe_insert('rotation_euler', frame=frame)
        p.keyframe_insert('location', frame=frame)
        p.keyframe_insert('scale', frame=frame)

def action(name, frames):
    arm.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    for f, poses in frames:
        key(f, poses)
    track = arm.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, int(frames[0][0]), act)
    track.mute = True
    arm.animation_data.action = None
    return act

# Arm bones point down: a positive X rotation swings the arm forward,
# a rotation about Y lifts it sideways (L and R mirror).
A = 'upperarm.L', 'upperarm.R'
action('idle', [
    (1, {'spine': {'s': (1, 1, 1)}, 'head': {'r': (0, 0, 0)}, 'tail1': {'r': (0, 0, -6)}, A[0]: {'r': (0, 4, 0)}, A[1]: {'r': (0, -4, 0)}}),
    (31, {'spine': {'s': (1.015, 1.015, 1.02)}, 'head': {'r': (3, 4, 0)}, 'tail1': {'r': (0, 0, 6)}, 'tail2': {'r': (6, 0, 0)}, A[0]: {'r': (0, 7, 0)}, A[1]: {'r': (0, -7, 0)}}),
    (61, {'spine': {'s': (1, 1, 1)}, 'head': {'r': (0, 0, 0)}, 'tail1': {'r': (0, 0, -6)}, A[0]: {'r': (0, 4, 0)}, A[1]: {'r': (0, -4, 0)}}),
])
wave_up = {'upperarm.R': {'r': (-10, -150, 0)}, 'forearm.R': {'r': (0, 0, 0)}, 'head': {'r': (0, -8, -6)}}
action('wave', [
    (1, {}),
    (8, {**wave_up, 'forearm.R': {'r': (0, -25, 0)}}),
    (14, {**wave_up, 'forearm.R': {'r': (0, 25, 0)}}),
    (20, {**wave_up, 'forearm.R': {'r': (0, -25, 0)}}),
    (26, {**wave_up, 'forearm.R': {'r': (0, 25, 0)}}),
    (32, {**wave_up, 'forearm.R': {'r': (0, -20, 0)}}),
    (42, {}),
])
def dance_pose(side, up):
    s = 1 if side else -1
    return {
        'root': {'l': (0, 0, .05 if up else 0)},
        'hips': {'r': (0, s * 8, 0)},
        'spine': {'r': (0, -s * 6, 0)},
        'head': {'r': (8 if up else -4, 0, s * 10)},
        'upperarm.L': {'r': (-40, 120 if side else 30, 0)},
        'upperarm.R': {'r': (-40, -30 if side else -120, 0)},
        'forearm.L': {'r': (-30, 30 if side else 0, 0)},
        'forearm.R': {'r': (-30, 0 if side else -30, 0)},
        'thigh.L': {'r': (-25 if up and side else 0, 0, 0)},
        'shin.L': {'r': (40 if up and side else 0, 0, 0)},
        'thigh.R': {'r': (-25 if up and not side else 0, 0, 0)},
        'shin.R': {'r': (40 if up and not side else 0, 0, 0)},
        'tail1': {'r': (0, 0, s * 12)},
        'tail2': {'r': (0, 0, s * 15)},
    }
action('dance', [
    (1, {}), (6, dance_pose(True, True)), (11, dance_pose(True, False)), (16, dance_pose(False, True)),
    (21, dance_pose(False, False)), (26, dance_pose(True, True)), (31, dance_pose(True, False)),
    (36, dance_pose(False, True)), (41, dance_pose(False, False)),
    (48, {'root': {'l': (0, 0, .09)}, 'upperarm.L': {'r': (0, 160, 0)}, 'upperarm.R': {'r': (0, -160, 0)}, 'head': {'r': (12, 0, 0)}, 'tail1': {'r': (0, 0, 20)}}),
    (56, {}),
])
grip = {'upperarm.L': {'r': (0, 95, 0)}, 'upperarm.R': {'r': (0, -95, 0)}, 'forearm.L': {'r': (0, 55, 0)},
        'forearm.R': {'r': (0, -55, 0)}, 'thigh.L': {'r': (0, -6, 0)}, 'thigh.R': {'r': (0, 6, 0)}, 'tail1': {'r': (0, 0, 25)}}
action('slide', [(1, {**grip, 'head': {'r': (-6, 0, 0)}}), (11, {**grip, 'head': {'r': (-2, 0, 4)}}), (21, {**grip, 'head': {'r': (-6, 0, 0)}})])
fly = {'upperarm.L': {'r': (25, 20, 0)}, 'upperarm.R': {'r': (25, -20, 0)}, 'thigh.L': {'r': (12, 0, 0)}, 'thigh.R': {'r': (12, 0, 0)},
       'shin.L': {'r': (20, 0, 0)}, 'shin.R': {'r': (20, 0, 0)}, 'head': {'r': (12, 0, 0)}, 'tail1': {'r': (-20, 0, 0)}}
action('rocket', [(1, {**fly, 'jets': {'s': (1, 1, 1)}}), (4, {**fly, 'jets': {'s': (1, 1.35, 1)}}), (7, {**fly, 'jets': {'s': (1, 1, 1)}})])

reset()
for p in pb:
    p.keyframe_delete if False else None
bpy.context.view_layer.update()

# ---------- export ----------
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', use_selection=False, export_apply=True,
    export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
    export_yup=True, export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
print('wrote', OUT)
