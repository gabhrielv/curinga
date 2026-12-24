"""The studio of the chaos cards' figures: Cycles on the CPU, one lamp above as on the table, a violet and a mint light behind.
Shapes are signed distance fields sampled with numpy and turned into meshes, or plain bevelled solids."""

import math
import bpy, numpy as np
from mathutils import Vector
from skimage.measure import marching_cubes


# ---------- distance fields: P is a tuple of three float32 arrays ----------
def grid(lo, hi, step):
    ax = [np.arange(lo[i], hi[i] + step, step, dtype=np.float32) for i in range(3)]
    return np.meshgrid(*ax, indexing="ij"), (np.array(lo, np.float32), step)


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


def ell(P, c, r):
    x, y, z = [(P[i] - c[i]) / r[i] for i in range(3)]
    k = np.sqrt(x * x + y * y + z * z)
    return (k - 1) * min(r)


def cone(P, a, b, ra, rb, sy=1.0):
    """a rounded cone from a to b, squeezed in depth by sy"""
    a, b = np.array(a, np.float32), np.array(b, np.float32)
    d = b - a
    L2 = float(d @ d)
    x, y, z = P[0] - a[0], P[1] - a[1], P[2] - a[2]
    t = np.clip((x * d[0] + y * d[1] + z * d[2]) / L2, 0, 1)
    return np.sqrt((x - t * d[0]) ** 2 + ((y - t * d[1]) / sy) ** 2 + (z - t * d[2]) ** 2) * min(
        1, sy
    ) - (ra + (rb - ra) * t) * min(1, sy)


def box(P, c, h, r=0.0):
    q = [np.abs(P[i] - c[i]) - h[i] + r for i in range(3)]
    return (
        np.sqrt(sum(np.maximum(v, 0) ** 2 for v in q))
        + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0)
        - r
    )


def noise(P, f, seed=0, oct=4):
    """value noise, a few octaves, -1..1"""
    out = np.zeros_like(P[0])
    amp, tot = 1.0, 0.0
    for o in range(oct):
        rs = np.random.default_rng(seed + o)
        T = rs.random((32, 32, 32), dtype=np.float32) * 2 - 1
        p = [P[i] * f * 2**o + 7.3 * (i + 1) for i in range(3)]
        i0 = [np.floor(v).astype(np.int32) for v in p]
        w = [v - i for v, i in zip(p, i0)]
        w = [t * t * (3 - 2 * t) for t in w]
        s = 0
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    s = s + T[(i0[0] + dx) % 32, (i0[1] + dy) % 32, (i0[2] + dz) % 32] * (
                        w[0] if dx else 1 - w[0]
                    ) * (w[1] if dy else 1 - w[1]) * (w[2] if dz else 1 - w[2])
        out += amp * s
        tot += amp
        amp *= 0.5
    return out / tot


def sdf_mesh(name, f, lo, hi, step, mat, smooth=True, mask=None):
    P, (o, s) = grid(lo, hi, step)
    v, faces, _, _ = marching_cubes(f(P), 0.0)
    v = v * s + o
    me = bpy.data.meshes.new(name)
    me.from_pydata(v.tolist(), [], faces[:, ::-1].tolist())
    me.update()
    if mask is not None:
        at = me.attributes.new("m", "FLOAT", "POINT")
        at.data.foreach_set(
            "value",
            np.clip(mask([v[:, i].astype(np.float32) for i in range(3)]), 0, 1).astype(np.float32),
        )
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    me.materials.append(mat)
    if smooth:
        me.shade_smooth()
    return ob


# ---------- solids ----------
def solid(name, verts, faces, mat, bevel=0.0, seg=3, sharp=30):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    me.materials.append(mat)
    return finish(ob, bevel, seg, sharp)


def finish(ob, bevel=0.0, seg=3, sharp=30):
    if bevel:
        m = ob.modifiers.new("b", "BEVEL")
        m.width = bevel
        m.segments = seg
        m.limit_method = "ANGLE"
        m.angle_limit = math.radians(25)
        m.harden_normals = False
    ob.data.shade_smooth()
    ob.data.set_sharp_from_angle(angle=math.radians(sharp if not bevel else 60))
    return ob


def prism(name, pts, y0, y1, mat, bevel=0.0, seg=3):
    """a polygon in (x, z) extruded along y"""
    n = len(pts)
    a = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    pts = pts if a > 0 else pts[::-1]
    v = [(x, y0, z) for x, z in pts] + [(x, y1, z) for x, z in pts]
    f = [list(range(n)), list(range(2 * n - 1, n - 1, -1))] + [
        [(i + 1) % n, i, n + i, n + (i + 1) % n] for i in range(n)
    ]
    return solid(name, v, f, mat, bevel, seg)


def lathe(name, prof, mat, n=8, turn=None, bevel=0.0, at=(0, 0, 0), sharp=30):
    turn = math.pi / n if turn is None else turn
    v, f = [], []
    for r, z in prof:
        v += [
            (
                at[0] + max(r, 1e-4) * math.cos(turn + 2 * math.pi * i / n),
                at[1] + max(r, 1e-4) * math.sin(turn + 2 * math.pi * i / n),
                at[2] + z,
            )
            for i in range(n)
        ]
    for j in range(len(prof) - 1):
        for i in range(n):
            f.append([j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i])
    f.append(list(range(n))[::-1])
    f.append([(len(prof) - 1) * n + i for i in range(n)])
    return solid(name, v, f, mat, bevel, 2, sharp)


def tube(name, pts, r, mat, close=False, taper=None, res=12):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = r
    cu.bevel_resolution = 6
    cu.resolution_u = res
    cu.use_fill_caps = True
    sp = cu.splines.new("NURBS" if not close else "NURBS")
    sp.points.add(len(pts) - 1)
    sp.order_u = 3
    sp.use_endpoint_u = not close
    sp.use_cyclic_u = close
    for i, p in enumerate(pts):
        sp.points[i].co = (*p, 1)
        sp.points[i].radius = taper[i] if taper else 1
    ob = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(ob)
    cu.materials.append(mat)
    return ob


def ball(name, c, r, mat, sub=4, sc=(1, 1, 1)):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r, location=c)
    ob = bpy.context.object
    ob.name = name
    ob.scale = sc
    ob.data.materials.append(mat)
    ob.data.shade_smooth()
    return ob


def torus(name, c, R, r, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=R,
        minor_radius=r,
        major_segments=96,
        minor_segments=24,
        location=c,
        rotation=rot,
    )
    ob = bpy.context.object
    ob.data.materials.append(mat)
    ob.data.shade_smooth()
    return ob


def group(obs, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    e = bpy.data.objects.new("g", None)
    bpy.context.collection.objects.link(e)
    for o in obs:
        if o.parent is None:
            o.parent = e
    e.location = loc
    e.rotation_euler = [math.radians(a) for a in rot]
    e.scale = (scale,) * 3
    return e


# ---------- materials ----------
def lin(h):
    h = h.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1,)


def mat(name, base, rough=0.4, metal=0.0, **kw):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = lin(base) if isinstance(base, str) else base
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    for k, v in kw.items():
        b.inputs[k.replace("_", " ")].default_value = lin(v) if isinstance(v, str) else v
    return m


def bump(m, scale, strength, dist=0.01, detail=6, rough_var=0.0):
    """fine surface wear: a noise in the normal and a little in the roughness"""
    t = m.node_tree
    b = t.nodes["Principled BSDF"]
    tc = t.nodes.new("ShaderNodeTexCoord")
    n = t.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    t.links.new(tc.outputs["Object"], n.inputs["Vector"])
    u = t.nodes.new("ShaderNodeBump")
    u.inputs["Strength"].default_value = strength
    u.inputs["Distance"].default_value = dist
    t.links.new(n.outputs["Fac"], u.inputs["Height"])
    t.links.new(u.outputs["Normal"], b.inputs["Normal"])
    if rough_var:
        r = t.nodes.new("ShaderNodeMapRange")
        r0 = b.inputs["Roughness"].default_value
        r.inputs["To Min"].default_value = max(0.02, r0 - rough_var)
        r.inputs["To Max"].default_value = r0 + rough_var
        r.inputs["From Min"].default_value = 0.3
        r.inputs["From Max"].default_value = 0.7
        t.links.new(n.outputs["Fac"], r.inputs["Value"])
        t.links.new(r.outputs["Result"], b.inputs["Roughness"])
    return m


def M(k):
    made = bpy.data.materials.get(k)
    if made:
        return made
    return {
        "gold": lambda: bump(mat("gold", (0.93, 0.60, 0.20, 1), 0.20, 1.0), 9, 0.10, 0.02, 3, 0.07),
        "brass": lambda: bump(
            mat("brass", (0.80, 0.50, 0.17, 1), 0.27, 1.0), 12, 0.16, 0.02, 4, 0.09
        ),
        "ivory": lambda: mat(
            "ivory",
            "#efe6d2",
            0.28,
            Coat_Weight=0.6,
            Coat_Roughness=0.08,
            Subsurface_Weight=0.25,
            Subsurface_Scale=0.06,
        ),
        "crystal": lambda: mat(
            "crystal",
            "#f4f8ff",
            0.16,
            Transmission_Weight=0.22,
            IOR=1.45,
            Coat_Weight=1.0,
            Coat_Roughness=0.04,
            Subsurface_Weight=0.45,
            Subsurface_Scale=0.12,
        ),
        "obsidian": lambda: mat("obsidian", "#0d0a12", 0.10, Coat_Weight=1.0, Coat_Roughness=0.03),
        "lacquer": lambda: mat("lacquer", "#170a45", 0.35, Coat_Weight=1.0, Coat_Roughness=0.06),
        "mint": lambda: mat(
            "mint",
            "#19c79c",
            0.22,
            Coat_Weight=1.0,
            Coat_Roughness=0.05,
            Emission_Color="#19e0b0",
            Emission_Strength=0.12,
        ),
        "mintgem": lambda: mat(
            "mintgem",
            "#22e6b6",
            0.05,
            Transmission_Weight=0.7,
            IOR=1.6,
            Emission_Color="#20f0c0",
            Emission_Strength=0.55,
        ),
        "uvgem": lambda: mat(
            "uvgem",
            "#6a30ff",
            0.05,
            Transmission_Weight=0.6,
            IOR=1.6,
            Emission_Color="#5a18ff",
            Emission_Strength=0.6,
        ),
        "velvet": lambda: mat(
            "velvet", "#7c0f22", 0.9, Sheen_Weight=0.8, Sheen_Roughness=0.4, Sheen_Tint="#ff8a96"
        ),
        "bordeaux": lambda: mat("bordeaux", "#a3101f", 0.55, Coat_Weight=0.15, Coat_Roughness=0.2),
        "dial": lambda: mat("dial", "#f3ead6", 0.4, Coat_Weight=0.5, Coat_Roughness=0.1),
        "ink": lambda: mat("ink", "#100818", 0.35),
    }[k]()


# ---------- lamp, camera, render ----------
def reset(samples=96, px=512):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    c = s.cycles
    c.device = "CPU"
    c.samples = samples
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.02
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.max_bounces = 10
    c.transmission_bounces = 8
    c.glossy_bounces = 5
    c.diffuse_bounces = 3
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.sample_clamp_indirect = 6
    c.film_transparent_glass = True
    s.render.film_transparent = True
    s.render.resolution_x = s.render.resolution_y = px
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA"
    s.render.image_settings.color_depth = "8"
    s.view_settings.view_transform = "Khronos PBR Neutral"
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    t = w.node_tree
    bg = t.nodes.get("Background") or t.nodes.new("ShaderNodeBackground")
    out = t.nodes.get("World Output") or t.nodes.new("ShaderNodeOutputWorld")
    t.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs[0].default_value = (0.10, 0.085, 0.16, 1)
    bg.inputs[1].default_value = 0.55


def area(loc, target, size, power, col, sy=None):
    l = bpy.data.lights.new("a", "AREA")
    l.energy = power
    l.color = col
    l.size = size
    if sy:
        l.shape = "RECTANGLE"
        l.size_y = sy
    o = bpy.data.objects.new("a", l)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return o


def lights(key=1.0, rim=1.0, fill=1.0):
    c = (0, 0, 0.5)
    area((-1.6, -2.2, 3.6), c, 1.5, 150 * key, (1.0, 0.86, 0.66))  # the lamp over the table
    area(
        (-3.2, -1.6, 1.0), c, 0.5, 34 * fill, (1.0, 0.93, 0.82), 2.6
    )  # a tall strip that draws the edge of metal
    area((2.6, 1.8, 2.2), c, 0.8, 120 * rim, (0.46, 0.32, 1.0), 2.4)  # violet behind
    area((-2.4, 2.2, 1.0), c, 0.7, 60 * rim, (0.24, 1.0, 0.80), 2.0)  # mint behind
    area((1.8, -3.0, 0.6), c, 1.6, 26 * fill, (0.80, 0.84, 1.0))
    area(
        (0.0, -3.4, -2.6), c, 3.0, 85 * fill, (1.0, 0.80, 0.52)
    )  # and a warm one below, for faces that lean out
    area(
        (0.6, -7.5, 2.6), c, 5.0, 210 * fill, (1.0, 0.90, 0.76)
    )  # a wide card behind the camera: metal has something to reflect


def camera(target=(0, 0, 0.5), dist=5.2, elev=16, yaw=0, lens=70, shift=(0, 0)):
    cd = bpy.data.cameras.new("c")
    cd.lens = lens
    cd.shift_x, cd.shift_y = shift
    o = bpy.data.objects.new("c", cd)
    bpy.context.collection.objects.link(o)
    e, y = math.radians(elev), math.radians(yaw)
    o.location = Vector(target) + dist * Vector(
        (math.sin(y) * math.cos(e), -math.cos(y) * math.cos(e), math.sin(e))
    )
    o.rotation_euler = (Vector(target) - o.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = o


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
