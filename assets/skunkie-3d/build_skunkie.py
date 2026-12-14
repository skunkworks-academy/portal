"""Build Skunkie, the Skunkworks robot-skunk mascot, as a rigged, animated glTF.

Run with Blender's Python module:  python build_skunkie.py OUTPUT.glb
Free tools only (Blender / bpy). Modelled from the approved Skunkie artwork in
skunkworks-academy/portal (assets/skunkie-motion-v2/reference.png). The robot
parts are rigid, so each part follows one bone (no skin weights needed).
Character faces -Y, Z up, about 1 unit tall; glTF export converts to Y up.
"""
import math, sys
import bpy
from mathutils import Vector, Euler

OUT = sys.argv[-1] if sys.argv[-1].endswith('.glb') else 'skunkie.glb'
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

WHITE = mat('Plating white', (.86, .87, .88), .22, coat=.6)
FUR = mat('Fur charcoal', (.018, .018, .02), .42)
FACE = mat('Face white', (.9, .9, .9), .5)
JOINT = mat('Joint black', (.015, .015, .018), .3, .2)
EYE = mat('Eye gloss', (.005, .005, .006), .05)
GLINT = mat('Eye glint', (1, 1, 1), .2, emit=(1, 1, 1), strength=1.5)
CYAN = mat('Core cyan', (.0, .55, .95), .2, emit=(.02, .6, 1.), strength=3.)
FLAME = mat('Flame', (1., .45, .05), .5, emit=(1., .35, .02), strength=1.6)
FLAMECORE = mat('Flame core', (1., .9, .4), .5, emit=(1., .8, .2), strength=2.2)
METAL = mat('Jet metal', (.55, .57, .6), .3, .9)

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
bone('hips', (0, 0, .33), (0, 0, .40), 'root')
bone('spine', (0, 0, .40), (0, 0, .56), 'hips')
bone('neck', (0, 0, .56), (0, 0, .62), 'spine')
bone('head', (0, 0, .62), (0, 0, .95), 'neck')
bone('jets', (0, .1, .46), (0, .1, .36), 'spine')
for s, x in (('L', 1), ('R', -1)):
    bone(f'upperarm.{s}', (x * .155, 0, .53), (x * .175, 0, .43), 'spine')
    bone(f'forearm.{s}', (x * .175, 0, .43), (x * .18, -.01, .34), f'upperarm.{s}')
    bone(f'hand.{s}', (x * .18, -.01, .34), (x * .18, -.015, .28), f'forearm.{s}')
    bone(f'thigh.{s}', (x * .075, 0, .34), (x * .08, 0, .22), 'hips')
    bone(f'shin.{s}', (x * .08, 0, .22), (x * .085, 0, .07), f'thigh.{s}')
    bone(f'foot.{s}', (x * .085, 0, .07), (x * .085, -.08, .03), f'shin.{s}')
bone('tail1', (-.02, .09, .34), (-.08, .2, .34), 'hips')
bone('tail2', (-.08, .2, .34), (-.16, .24, .44), 'tail1')
bone('tail3', (-.16, .24, .44), (-.2, .22, .58), 'tail2')
bpy.ops.object.mode_set(mode='OBJECT')

# ---------- body ----------
# legs
for s, x in (('L', 1), ('R', -1)):
    # feet: rounded boots with cyan sole lights
    sphere(f'boot.{s}', (x * .09, -.04, .045), (.068, .11, .05), WHITE, f'foot.{s}')
    sphere(f'sole.{s}', (x * .09, -.04, .014), (.066, .107, .016), JOINT, f'foot.{s}', sub=0)
    torus(f'boot light.{s}', (x * .155, -.04, .045), .017, .005, CYAN, f'foot.{s}', rot=(0, math.pi / 2, 0))
    capsule(f'shin.{s}', (x * .085, 0, .08), (x * .08, 0, .2), .052, WHITE, f'shin.{s}')
    torus(f'shin light.{s}', (x * .082, -.05, .14), .014, .004, CYAN, f'shin.{s}')
    sphere(f'knee.{s}', (x * .08, -.005, .22), (.045, .045, .045), JOINT, f'thigh.{s}')
    capsule(f'thigh.{s}', (x * .08, 0, .235), (x * .075, 0, .33), .056, JOINT, f'thigh.{s}')
    sphere(f'thigh plate.{s}', (x * .085, -.02, .29), (.05, .045, .05), WHITE, f'thigh.{s}')
# hips and torso
sphere('pelvis', (0, 0, .36), (.125, .095, .07), JOINT, 'hips')
sphere('belly', (0, -.005, .415), (.1, .082, .05), JOINT, 'spine')
sphere('chest', (0, 0, .485), (.14, .108, .105), WHITE, 'spine')
sphere('core socket', (0, -.098, .495), (.042, .02, .042), JOINT, 'spine', sub=0)
torus('core ring', (0, -.108, .495), .03, .007, CYAN, 'spine')
sphere('core', (0, -.106, .495), (.014, .006, .014), CYAN, 'spine', sub=0)
torus('chest light', (.075, -.085, .515), .008, .0025, CYAN, 'spine')
# arms
for s, x in (('L', 1), ('R', -1)):
    sphere(f'shoulder.{s}', (x * .155, 0, .53), (.05, .05, .05), JOINT, f'upperarm.{s}')
    capsule(f'upperarm.{s}', (x * .16, 0, .51), (x * .175, 0, .44), .042, WHITE, f'upperarm.{s}')
    sphere(f'elbow.{s}', (x * .175, 0, .43), (.034, .034, .034), JOINT, f'forearm.{s}')
    capsule(f'forearm.{s}', (x * .176, -.003, .42), (x * .18, -.01, .35), .038, WHITE, f'forearm.{s}')
    torus(f'wrist light.{s}', (x * .18, -.01, .345), .028, .006, CYAN, f'forearm.{s}', rot=(0, 0, 0))
    sphere(f'hand.{s}', (x * .18, -.012, .31), (.034, .03, .038), JOINT, f'hand.{s}')
    sphere(f'thumb.{s}', (x * .165, -.035, .315), (.012, .012, .018), JOINT, f'hand.{s}', sub=0)
# neck
capsule('neck', (0, 0, .56), (0, 0, .63), .045, JOINT, 'neck')
# rocket jets on the back (hidden unless the jets bone is scaled up)
for x in (.06, -.06):
    capsule('jet pack', (x, .11, .5), (x, .11, .41), .03, METAL, 'jets')
    cone('flame', (x, .11, .31), .03, .2, FLAME, 'jets', rot=(math.pi, 0, 0))
    cone('flame core', (x, .11, .34), .016, .13, FLAMECORE, 'jets', rot=(math.pi, 0, 0))

# ---------- head ----------
H = (0, 0, .78)
sphere('head', H, (.215, .18, .185), FUR, 'head')
sphere('crown', (0, .02, .9), (.12, .1, .06), FUR, 'head')
for x in (1, -1):
    sphere('ear', (x * .165, .02, .935), (.07, .035, .065), FUR, 'head', rot=(0, x * .5, 0))
    sphere('ear inner', (x * .16, -.008, .93), (.042, .015, .04), JOINT, 'head', rot=(0, x * .5, 0))
    # white crescent mask around each eye
    sphere('eye mask', (x * .088, -.13, .795), (.085, .05, .07), FACE, 'head', rot=(.15, x * -.6, x * .25))
    # white cheek tufts
    sphere('cheek', (x * .14, -.11, .69), (.07, .045, .03), FACE, 'head', rot=(0, x * .35, x * .55))
    sphere('cheek tip', (x * .19, -.07, .665), (.035, .03, .02), FACE, 'head', rot=(0, x * .6, x * .5))
    # eyes
    sphere('eye', (x * .072, -.168, .785), (.037, .018, .045), EYE, 'head', rot=(0, x * -.3, 0))
    sphere('glint', (x * .062, -.184, .8), (.009, .004, .009), GLINT, 'head', sub=0)
    # dark brow line over the mask
# forehead V blaze: two slanted white strokes meeting at the bridge
for x in (1, -1):
    sphere('blaze', (x * .038, -.155, .875), (.05, .014, .016), FACE, 'head', rot=(0, x * -.7, 0))
sphere('blaze point', (0, -.168, .842), (.014, .01, .024), FACE, 'head')
# muzzle: long rounded snout with a glossy nose
sphere('muzzle', (0, -.17, .69), (.062, .075, .085), FUR, 'head', rot=(.4, 0, 0))
sphere('nose', (0, -.225, .65), (.032, .022, .024), EYE, 'head')
sphere('mouth', (0, -.205, .607), (.022, .01, .008), JOINT, 'head', sub=0)

# ---------- tail: banded tube following a curve ----------
pts = [(-.04, .09, .33), (-.13, .19, .3), (-.21, .22, .4), (-.22, .19, .54), (-.16, .15, .62)]
radii = [.55, 1, 1.2, 1.05, .6]
BANDS = 7
for i in range(BANDS):
    curve = bpy.data.curves.new(f'tail curve {i}', 'CURVE')
    curve.dimensions = '3D'
    sp = curve.splines.new('BEZIER')
    sp.bezier_points.add(len(pts) - 1)
    for p, co, r in zip(sp.bezier_points, pts, radii):
        p.co = co
        p.radius = r
        p.handle_left_type = p.handle_right_type = 'AUTO'
    curve.bevel_depth = .055
    curve.bevel_resolution = 4
    curve.resolution_u = 16
    curve.use_fill_caps = True
    curve.bevel_factor_start = i / BANDS
    curve.bevel_factor_end = (i + 1) / BANDS + (.01 if i < BANDS - 1 else 0)
    o = bpy.data.objects.new(f'tail band {i}', curve)
    scene.collection.objects.link(o)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.object
    o.data.materials.append(FACE if i % 2 else FUR)
    for f in o.data.polygons:
        f.use_smooth = True
    parts.append((o, 'tail1' if i < 3 else 'tail2' if i < 5 else 'tail3'))
# cyan light on the tail
torus('tail light', (-.268, .215, .46), .02, .006, CYAN, 'tail2', rot=(0, math.pi / 2, 0))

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
