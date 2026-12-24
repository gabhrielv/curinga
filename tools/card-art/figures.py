"""The figures of the chess chaos cards, one function each. `render.py` renders them."""

import math
import numpy as np, bpy
from studio import *


# ---------- the horse, whose head every leaping piece wears; it faces -x ----------
def horse_field(P):
    neck = cone(P, (0.13, 0, 0.0), (0.215, 0, 0.34), 0.27, 0.215, 0.66)
    neck = smin(neck, cone(P, (0.215, 0, 0.34), (0.14, 0, 0.66), 0.215, 0.165, 0.62), 0.10)
    neck = smin(neck, cone(P, (0.14, 0, 0.66), (-0.02, 0, 0.86), 0.165, 0.125, 0.66), 0.08)
    head = cone(P, (-0.03, 0, 0.865), (-0.40, 0, 0.575), 0.128, 0.070, 0.80)
    d = smin(neck, head, 0.05)
    d = smin(d, ell(P, (-0.045, 0, 0.745), (0.135, 0.108, 0.145)), 0.035)  # the cheek
    d = smin(d, ell(P, (-0.425, 0, 0.548), (0.078, 0.070, 0.072)), 0.05)  # the muzzle
    d = smin(d, ell(P, (-0.365, 0, 0.488), (0.062, 0.046, 0.040)), 0.03)  # the chin
    ay = np.abs(P[1])
    Q = (P[0], ay, P[2])
    d = smin(d, ell(Q, (-0.150, 0.082, 0.830), (0.075, 0.030, 0.026)), 0.03)  # the brow
    d = smax(d, -ell(Q, (-0.155, 0.112, 0.785), (0.046, 0.034, 0.030)), 0.018)  # the eye's socket
    d = smax(d, -ell(Q, (-0.462, 0.056, 0.565), (0.024, 0.026, 0.017)), 0.012)  # the nostril
    d = smax(d, -cone(P, (-0.52, 0, 0.512), (-0.345, 0, 0.538), 0.010, 0.006), 0.010)  # the mouth
    ear = cone(Q, (0.000, 0.062, 0.93), (-0.028, 0.088, 1.135), 0.047, 0.006)
    ear = smax(ear, -cone(Q, (-0.045, 0.078, 0.95), (-0.056, 0.094, 1.10), 0.030, 0.004), 0.012)
    d = smin(d, ear, 0.03)
    return d


def mane_field(P):
    """a crest of overlapping locks, like the plume of a helmet"""
    d = None
    ctl = [
        (-0.10, 0.985),
        (0.00, 1.045),
        (0.115, 1.020),
        (0.215, 0.935),
        (0.290, 0.820),
        (0.345, 0.690),
        (0.385, 0.550),
        (0.405, 0.405),
        (0.405, 0.255),
    ]
    root = [
        (-0.12, 0.90),
        (-0.02, 0.90),
        (0.06, 0.86),
        (0.12, 0.79),
        (0.17, 0.70),
        (0.20, 0.59),
        (0.22, 0.47),
        (0.23, 0.34),
        (0.23, 0.20),
    ]
    for (x, z), (rx, rz) in zip(ctl, root):
        dx, dz = x - rx, z - rz
        k = cone(P, (rx, 0, rz), (x + dx * 0.16, 0, z + dz * 0.16), 0.092, 0.046, 0.98)
        d = k if d is None else smin(d, k, 0.022)
    return d


def horse(skin, mane, eye, step=0.011, base=True, metal=None, bridle=True):
    lo, hi = (-0.56, -0.24, -0.02), (0.52, 0.24, 1.18)
    metal = metal or mane
    cut = lambda P: np.maximum(horse_field(P), -P[2])
    obs = [
        sdf_mesh("horse", cut, lo, hi, step, skin),
        sdf_mesh("mane", lambda P: np.maximum(mane_field(P), -P[2] + 0.02), lo, hi, step, mane),
    ]
    if bridle:

        def strap(P):
            h = horse_field(P)
            n = np.array([-0.79, 0, -0.61])
            a = np.abs((P[0] + 0.315) * n[0] + (P[2] - 0.64) * n[2]) - 0.017
            return np.maximum(np.maximum(h - 0.012, a), P[0] + 0.16)

        obs.append(sdf_mesh("strap", strap, lo, hi, step * 0.8, metal))
    for s in (-1, 1):
        obs.append(ball("eye", (-0.158, s * 0.084, 0.785), 0.031, eye, 3, (1.25, 0.8, 0.9)))
    if base:
        obs.append(
            lathe(
                "base",
                [
                    (0, -0.30),
                    (0.46, -0.30),
                    (0.47, -0.285),
                    (0.47, -0.21),
                    (0.40, -0.21),
                    (0.40, -0.13),
                    (0.36, -0.13),
                    (0.36, -0.06),
                    (0.31, -0.06),
                    (0.30, 0.02),
                    (0, 0.02),
                ],
                skin,
                8,
                bevel=0.008,
                at=(0.10, 0, 0),
            )
        )
        obs.append(
            lathe(
                "fillet",
                [(0, -0.225), (0.478, -0.225), (0.478, -0.195), (0, -0.195)],
                metal,
                8,
                bevel=0.006,
                at=(0.10, 0, 0),
            )
        )
        obs.append(
            lathe(
                "fillet2",
                [(0, -0.075), (0.372, -0.075), (0.372, -0.045), (0, -0.045)],
                metal,
                8,
                bevel=0.006,
                at=(0.10, 0, 0),
            )
        )
    return obs


def crown(gold, gem, R=0.30, h=0.34, n=8, lining=None):
    """a band and points that open outwards, a ball on each point"""
    obs = []
    me_v, me_f = [], []
    N = n * 8
    th = 0.022

    def top(a):
        u = (a * n / (2 * math.pi)) % 1
        t = abs(2 * u - 1)
        return 0.15 + (h - 0.15) * (t**1.0)

    rings = [(0.0, 0), (0.5, 0), (1.0, 0)]
    for side in (0, 1):
        for j in range(7):
            for i in range(N):
                a = 2 * math.pi * i / N
                z = top(a) * j / 6
                r = R * (1 + 0.32 * (z / h) ** 1.5) - side * th
                me_v.append((r * math.cos(a), r * math.sin(a), z))
    for j in range(6):
        for i in range(N):
            k = (i + 1) % N
            me_f.append([j * N + i, j * N + k, (j + 1) * N + k, (j + 1) * N + i])
            o = 7 * N
            me_f.append([o + j * N + k, o + j * N + i, o + (j + 1) * N + i, o + (j + 1) * N + k])
    for i in range(N):
        k = (i + 1) % N
        o = 7 * N
        me_f.append([6 * N + i, 6 * N + k, o + 6 * N + k, o + 6 * N + i])
        me_f.append([k, i, o + i, o + k])
    obs.append(solid("crown", me_v, me_f, gold, 0.005, 2, 40))
    obs += [
        torus("rim", (0, 0, 0.012), R + 0.004, 0.028, gold),
        torus("rim2", (0, 0, 0.118), R + 0.012, 0.014, gold),
    ]
    for i in range(n):
        a = 2 * math.pi * (i) / n
        r = R * 1.32 + 0.0
        obs.append(ball("pt", (r * math.cos(a), r * math.sin(a), h + 0.10 * R), 0.15 * R, gold, 3))
        a += math.pi / n
        obs.append(
            ball(
                "gem",
                ((R + 0.012) * math.cos(a), (R + 0.012) * math.sin(a), 0.066),
                0.036 + 0.05 * (R - 0.15),
                gem,
                2,
                (1, 1, 1.05),
            )
        )
    if lining:
        obs.append(ball("cap", (0, 0, 0.10), R * 0.94, lining, 4, (1, 1, 0.72)))
    return obs


# ---------- the figures ----------
def lava():
    rock = mat("rock", "#1d1520", 0.62, Coat_Weight=0.35, Coat_Roughness=0.25)
    t = rock.node_tree
    b = t.nodes["Principled BSDF"]
    bump(rock, 7, 0.55, 0.03, 8)
    at = t.nodes.new("ShaderNodeAttribute")
    at.attribute_name = "m"
    cr = t.nodes.new("ShaderNodeValToRGB")
    e = cr.color_ramp.elements
    e[0].position = 0.30
    e[0].color = (0, 0, 0, 1)
    e[1].position = 0.92
    e[1].color = (1.0, 0.42, 0.05, 1)
    for p, c in ((0.42, (0.45, 0.01, 0.0, 1)), (0.68, (1.0, 0.10, 0.004, 1))):
        k = e.new(p)
        k.color = c
    t.links.new(at.outputs["Fac"], cr.inputs["Fac"])
    t.links.new(cr.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 1.25

    def height(x, y):
        r = np.sqrt(x * x + y * y)
        a = np.arctan2(y, x)
        return r, a

    streams = [
        (-1.95, 0.105, 1.0),
        (-0.95, 0.075, 0.74),
        (-2.75, 0.07, 0.62),
        (0.2, 0.08, 0.8),
        (2.2, 0.09, 0.9),
    ]

    def flow(P):
        r, a = height(P[0], P[1])
        w = 0.10 * np.sin(r * 9 + 1.0)
        m = np.zeros_like(r)
        for s, k, reach in streams:
            da = np.abs((a - s - w + np.pi) % (2 * np.pi) - np.pi) * np.maximum(r, 0.12)
            width = k * (0.75 + 0.9 * r)
            m = np.maximum(
                m, np.clip(1.25 - da / width, 0, 1) * np.clip((reach * 0.86 - r) * 7, 0, 1)
            )
        return np.maximum(m, np.clip((0.30 - r) * 8, 0, 1) * np.clip((P[2] - 0.60) * 8, 0, 1))

    def f(P):
        r, a = height(P[0], P[1])
        prof = 0.86 * np.exp(-2.5 * r) + 0.10 - 0.05 * r
        prof = np.minimum(prof, 0.735)
        ridge = (
            0.050
            * np.sin(a * 7 + 2 * np.sin(a * 2))
            * np.clip(r * 2.4, 0, 1)
            * np.clip(1.4 - r, 0, 1)
        )
        n = noise(P, 3.2, 3, 4) * 0.085
        d = (P[2] - prof - ridge) * 0.62 - n
        d = d - 0.030 * flow(P)  # the lava stands proud of the rock
        d = smax(d, -ell(P, (0, 0, 0.86), (0.200, 0.200, 0.215)), 0.03)
        return smax(smax(d, r - 0.80 + 0.05 * np.sin(a * 5) + n, 0.05), -P[2], 0.03)

    sdf_mesh("vol", f, (-0.95, -0.95, -0.03), (0.95, 0.95, 1.0), 0.014, rock, mask=flow)
    hot = mat("hot", "#2a0600", 0.6, Emission_Strength=0.92, Specular_IOR_Level=0.0)
    hotter = mat("hotter", "#ffb040", 0.5, Emission_Color="#ff9a20", Emission_Strength=0.9)
    tt = hot.node_tree
    g = tt.nodes.new("ShaderNodeNewGeometry")
    sx = tt.nodes.new("ShaderNodeSeparateXYZ")
    rm = tt.nodes.new("ShaderNodeValToRGB")
    el = rm.color_ramp.elements
    el[0].position = 0.60
    el[0].color = (1.0, 0.36, 0.02, 1)
    el[1].position = 1.0
    el[1].color = (0.95, 0.06, 0.004, 1)
    dv = tt.nodes.new("ShaderNodeMath")
    dv.operation = "MULTIPLY"
    dv.inputs[1].default_value = 0.74
    tt.links.new(g.outputs["Position"], sx.inputs[0])
    tt.links.new(sx.outputs["Z"], dv.inputs[0])
    tt.links.new(dv.outputs[0], rm.inputs["Fac"])
    tt.links.new(rm.outputs["Color"], tt.nodes["Principled BSDF"].inputs["Emission Color"])
    ball("pool", (0, 0, 0.655), 0.165, hotter, 4, (1, 1, 0.20))

    def tongue(P, pts, r0):
        """a flame: fat at the root, a waist, a point; pts are its spine"""
        d = None
        n = len(pts) - 1
        for i in range(n):
            ra, rb = [
                r0 * (1 - (j / n)) ** 0.80 * (1 + 0.55 * math.sin(math.pi * min(1, (j / n) * 1.7)))
                + 0.004
                for j in (i, i + 1)
            ]
            k = cone(P, pts[i], pts[i + 1], ra, rb, 0.8)
            d = k if d is None else smin(d, k, 0.035)
        return d

    def jet(P):
        d = tongue(
            P,
            [
                (0, 0, 0.58),
                (-0.03, 0, 0.78),
                (0.03, 0, 0.98),
                (0.10, 0, 1.16),
                (0.055, 0, 1.33),
                (0.075, 0, 1.50),
            ],
            0.125,
        )
        d = smin(
            d,
            tongue(
                P,
                [
                    (-0.05, -0.03, 0.58),
                    (-0.15, -0.05, 0.76),
                    (-0.21, -0.06, 0.92),
                    (-0.165, -0.05, 1.06),
                    (-0.20, -0.05, 1.20),
                ],
                0.085,
            ),
            0.05,
        )
        d = smin(
            d,
            tongue(
                P,
                [
                    (0.06, 0.02, 0.58),
                    (0.17, 0.02, 0.74),
                    (0.245, 0.02, 0.88),
                    (0.225, 0.02, 1.00),
                    (0.29, 0.02, 1.12),
                ],
                0.075,
            ),
            0.05,
        )
        for c, r in (
            ((-0.34, -0.06, 1.24), 0.024),
            ((0.36, 0.0, 1.27), 0.020),
            ((-0.10, -0.04, 1.42), 0.022),
        ):
            d = np.minimum(d, ell(P, c, (r, r, r * 1.7)))
        return d

    sdf_mesh("jet", jet, (-0.42, -0.24, 0.50), (0.42, 0.24, 1.56), 0.011, hot)
    core = mat(
        "flamecore",
        "#401400",
        0.6,
        Emission_Color="#ffc23a",
        Emission_Strength=0.95,
        Specular_IOR_Level=0.0,
    )
    sdf_mesh(
        "jet2",
        lambda P: smin(
            tongue(
                P,
                [
                    (0.0, -0.11, 0.58),
                    (-0.02, -0.12, 0.74),
                    (0.03, -0.12, 0.90),
                    (0.055, -0.115, 1.03),
                    (0.045, -0.10, 1.15),
                ],
                0.066,
            ),
            tongue(
                P,
                [
                    (-0.07, -0.10, 0.58),
                    (-0.135, -0.115, 0.74),
                    (-0.165, -0.115, 0.86),
                    (-0.155, -0.10, 0.96),
                ],
                0.036,
            ),
            0.03,
        ),
        (-0.3, -0.26, 0.5),
        (0.3, 0.02, 1.25),
        0.010,
        core,
    )
    l = bpy.data.lights.new("h", "POINT")
    l.energy = 20
    l.color = (1, 0.36, 0.08)
    l.shadow_soft_size = 0.2
    o = bpy.data.objects.new("h", l)
    bpy.context.collection.objects.link(o)
    o.location = (0, -0.25, 1.25)
    lights(1.0, 0.9, 0.8)
    camera((0, 0, 0.60), 5.2, 20, 0, 88)


def ice():
    ice = mat(
        "ice",
        "#bfeaff",
        0.06,
        Transmission_Weight=0.82,
        IOR=1.31,
        Coat_Weight=0.6,
        Coat_Roughness=0.03,
        Emission_Color="#4fc4ff",
        Emission_Strength=0.10,
    )
    bump(ice, 5, 0.18, 0.02, 3)
    core = mat("core", "#2f9be8", 0.25, Emission_Color="#1f8fe8", Emission_Strength=0.75)
    snow = bump(
        mat("snow", "#eef6ff", 0.75, Subsurface_Weight=0.5, Subsurface_Scale=0.08),
        14,
        0.35,
        0.02,
        6,
    )
    rs = np.random.default_rng(4)

    def shard(base, tip, r, tw):
        b, t = Vector(base), Vector(tip)
        d = t - b
        L = d.length
        q = Vector((0, 0, 1)).rotation_difference(d)
        for k, m in ((1.0, ice), (0.42, core)):
            ob = lathe(
                "sh",
                [
                    (0, 0),
                    (r * 0.80 * k, 0),
                    (r * k, L * 0.30),
                    (r * 0.90 * k, L * 0.70 if k == 1 else L * 0.62),
                    (0.004, L if k == 1 else L * 0.86),
                ],
                m,
                6,
                tw,
                bevel=0.010 if k == 1 else 0,
            )
            ob.rotation_mode = "QUATERNION"
            ob.rotation_quaternion = q
            ob.location = b

    shard((0, 0.05, 0.02), (0.03, 0.02, 1.34), 0.225, 0.2)
    shard((-0.20, -0.05, 0.02), (-0.50, -0.12, 0.98), 0.165, 0.6)
    shard((0.22, -0.04, 0.02), (0.52, -0.10, 0.88), 0.160, 0.1)
    shard((-0.10, -0.24, 0.0), (-0.20, -0.42, 0.58), 0.115, 0.4)
    shard((0.16, -0.26, 0.0), (0.26, -0.44, 0.50), 0.105, 0.9)
    shard((-0.40, 0.02, 0.0), (-0.78, 0.02, 0.50), 0.105, 0.3)
    shard((0.40, 0.04, 0.0), (0.76, 0.06, 0.44), 0.095, 0.5)
    shard((0.18, 0.25, 0.0), (0.27, 0.30, 1.08), 0.13, 0.7)

    def drift(P):
        r = np.sqrt(P[0] ** 2 + (P[1] * 1.15) ** 2)
        return smax(
            (P[2] - 0.17 * np.exp(-2.2 * r * r) - 0.03) * 0.8 - 0.045 * noise(P, 3.5, 9, 4),
            r - 0.74 - 0.10 * noise(P, 2.5, 5, 2),
            0.09,
        )

    sdf_mesh(
        "drift",
        lambda P: smax(drift(P), -P[2] - 0.09, 0.04),
        (-0.95, -0.85, -0.14),
        (0.95, 0.85, 0.30),
        0.014,
        snow,
    )
    lights(1.1, 1.1, 1.0)
    area((0, 2.8, 1.2), (0, 0, 0.6), 2.2, 110, (0.55, 0.82, 1.0))
    camera((0, 0, 0.60), 5.2, 14, 0, 88)


def wall():
    st = bump(mat("stone", "#7d7688", 0.72, Coat_Weight=0.15), 6, 0.55, 0.03, 9, 0.12)
    dk = bump(mat("mortar", "#2a2433", 0.9), 9, 0.4, 0.02)
    br = M("brass")
    rs = np.random.default_rng(11)
    obs = []

    def block(x, z, w, h, y=0, d=0.23):
        j = lambda s: float(rs.normal(0, s))
        n = lambda v: v - 0.006
        obs.append(
            finish(
                cube(
                    (x + j(0.003), y + j(0.012), z),
                    (n(w / 2 - 0.007), d + abs(j(0.008)), n(h / 2 - 0.007)),
                    st,
                ),
                0.020,
                3,
            )
        )

    H = 0.185
    W = 1.46
    for r in range(4):
        z = 0.13 + H * (r + 0.5)
        off = 0.5 if r % 2 else 0
        n = 4
        w = W / n
        xs = np.arange(-W / 2, W / 2 + 1e-6, w)
        cuts = [-W / 2] + [x for x in (xs + w * off) if -W / 2 + 0.05 < x < W / 2 - 0.05] + [W / 2]
        for a, b in zip(cuts, cuts[1:]):
            block((a + b) / 2, z, b - a, H)
    obs.append(cube((0, 0, 0.13 + 2 * H), (W / 2 - 0.03, 0.19, 2 * H - 0.01), dk))
    zt = 0.13 + 4 * H
    obs.append(finish(cube((0, 0, zt + 0.030), (W / 2 + 0.045, 0.275, 0.030), br), 0.012))
    obs.append(finish(cube((0, 0, 0.065), (W / 2 + 0.075, 0.315, 0.065), st), 0.022))
    obs.append(finish(cube((0, 0, 0.147), (W / 2 + 0.035, 0.262, 0.016), br), 0.008))
    for i in range(4):
        x = -W / 2 + 0.145 + i * (W - 0.29) / 3
        block(x, zt + 0.06 + 0.115, 0.265, 0.23, d=0.225)
        obs.append(finish(cube((x, 0, zt + 0.312), (0.150, 0.250, 0.022), br), 0.010))
    # a slit window lit from behind
    obs.append(
        finish(
            prism(
                "slit",
                [(-0.050, 0.36), (0.050, 0.36), (0.050, 0.60), (0, 0.67), (-0.050, 0.60)],
                -0.262,
                -0.20,
                M("mintgem"),
            ),
            0.006,
        )
    )
    obs.append(
        prism(
            "frame",
            [(-0.082, 0.325), (0.082, 0.325), (0.082, 0.615), (0, 0.715), (-0.082, 0.615)],
            -0.252,
            -0.19,
            br,
            0.010,
        )
    )
    group(obs, rot=(0, 0, 24))
    lights(1.25, 1.0, 1.1)
    camera((0, 0, 0.62), 5.2, 17, 0, 84)


def cube(c, h, m):
    x, y, z = h
    v = [
        (c[0] + a * x, c[1] + b * y, c[2] + d * z)
        for a in (-1, 1)
        for b in (-1, 1)
        for d in (-1, 1)
    ]
    return solid(
        "cube",
        v,
        [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]],
        m,
    )


def shield_outline(k=1.0, n=26):
    """half by quadratic arcs: a heater shield, point down, about 1 wide and 1.25 tall"""
    q = lambda a, b, c, t: tuple(
        (1 - t) ** 2 * a[i] + 2 * t * (1 - t) * b[i] + t * t * c[i] for i in (0, 1)
    )
    R = [q((0, 0.62), (0.30, 0.56), (0.53, 0.60), i / 8) for i in range(8)] + [
        q((0.53, 0.60), (0.60, -0.28), (0, -0.70), i / n) for i in range(n + 1)
    ]
    pts = R + [(-x, z) for x, z in R[1:-1][::-1]]
    return [(x * k, z * k) for x, z in pts]


def dome(name, pts, m, depth, y0, rings=9):
    """a polygon in (x, z) swollen towards the viewer"""
    n = len(pts)
    v, f = [], []
    for j in range(rings):
        s = 1 - j / rings
        v += [(x * s, y0 - depth * (1 - s**2.2), z * s) for x, z in pts]
    v.append((0, y0 - depth, 0))
    for j in range(rings - 1):
        for i in range(n):
            k = (i + 1) % n
            f.append([j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i])
    for i in range(n):
        f.append([(rings - 1) * n + i, (rings - 1) * n + (i + 1) % n, len(v) - 1])
    ob = solid(name, v, f, m, 0, 2, 70)
    return ob


def shield():
    g, br = M("gold"), M("brass")
    out = shield_outline()
    obs = [prism("rim", out, -0.045, 0.10, g, 0.030, 4)]
    field = mat("field", "#0c9a78", 0.20, Coat_Weight=1.0, Coat_Roughness=0.04, Metallic=0.35)
    bump(field, 10, 0.05, 0.01, 2)
    obs.append(dome("field", shield_outline(0.86), field, 0.15, -0.045))
    obs.append(
        tube("inner", [(x, -0.066, z) for x, z in shield_outline(0.80)], 0.011, g, close=True)
    )
    P2 = shield_outline(0.93)
    for i in range(0, len(P2), 6):
        obs.append(ball("rivet", (P2[i][0], -0.062, P2[i][1]), 0.030, br, 3, (1, 0.7, 1)))
    boss = [horse(M("ivory"), g, M("ink"), 0.013, base=False)]
    h = group(boss[0], (-0.070, -0.165, -0.255), (0, 0, 0), 0.60)
    h.scale = (0.63, 0.46, 0.63)
    gr = group(obs, (0, 0, 0.66), (0, 0, 0))
    h.parent = gr
    gr.rotation_euler = (math.radians(-6), 0, math.radians(20))
    lights(1.0, 1.1, 1.2)
    camera((0, 0, 0.63), 5.2, 6, 0, 92)


def haste():
    g, br, bx = M("gold"), M("brass"), M("bordeaux")
    obs = []
    R = 0.50

    def disc(prof, m, n=96, bev=0.0):
        o = lathe("d", prof, m, n, 0, bev, sharp=35)
        o.rotation_euler = (math.pi / 2, 0, 0)
        obs.append(o)
        return o

    disc(
        [
            (0, -0.10),
            (R * 0.86, -0.10),
            (R, -0.05),
            (R * 1.02, 0.02),
            (R, 0.10),
            (R * 0.93, 0.135),
            (R * 0.87, 0.125),
            (R * 0.85, 0.085),
            (0, 0.085),
        ],
        g,
    )
    disc([(0, 0.086), (R * 0.85, 0.086), (R * 0.85, 0.090), (0, 0.090)], M("dial"))
    pie = [(0, 0)] + [
        (R * 0.62 * math.sin(a), R * 0.62 * math.cos(a))
        for a in np.linspace(0, 2 * math.pi * 0.30, 28)
    ]
    obs.append(prism("pie", pie, -0.100, -0.088, bx, 0.002))
    for i in range(12):
        a = i * math.pi / 6
        big = i % 3 == 0
        o = finish(
            cube((0, 0, 0), (0.016 if big else 0.009, 0.007, 0.050 if big else 0.032), M("ink")),
            0.003,
        )
        o.location = (R * 0.735 * math.sin(a), -0.094, R * 0.735 * math.cos(a))
        o.rotation_euler = (0, a, 0)
        obs.append(o)

    def hand(a, L, w, y, m):
        c, s = math.cos(a), math.sin(a)
        p = [(-w, -0.09), (w, -0.09), (w * 0.75, L * 0.72), (0, L), (-w * 0.75, L * 0.72)]
        obs.append(
            prism("hand", [(x * c + z * s, -x * s + z * c) for x, z in p], y - 0.010, y, m, 0.003)
        )

    hand(0, R * 0.64, 0.024, -0.112, M("ink"))
    hand(2 * math.pi * 0.30, R * 0.66, 0.020, -0.128, br)
    obs.append(ball("hub", (0, -0.130, 0), 0.040, g, 3, (1, 0.6, 1)))
    obs.append(
        lathe(
            "neck",
            [
                (0, 0.48),
                (0.070, 0.48),
                (0.070, 0.58),
                (0.105, 0.585),
                (0.115, 0.60),
                (0.115, 0.70),
                (0.105, 0.715),
                (0, 0.72),
            ],
            g,
            20,
            bevel=0.006,
        )
    )
    obs.append(torus("ring", (0, 0, 0.80), 0.125, 0.026, g, (math.pi / 2, 0, 0)))
    for s in (-1, 1):
        o = lathe(
            "btn",
            [(0, 0.50), (0.045, 0.50), (0.045, 0.565), (0.068, 0.57), (0.068, 0.625), (0, 0.635)],
            br,
            16,
            bevel=0.005,
        )
        o.rotation_euler = (0, s * math.radians(38), 0)
        obs.append(o)
    # Hermes' wings, three tiers of stepped feathers
    for s in (-1, 1):
        for t in range(5):
            L = 0.66 - 0.085 * t
            a = math.radians(38 - 19 * t)
            w = 0.085
            p = [
                (0, -w * 0.55),
                (L * 0.25, -w),
                (L * 0.80, -w * 0.80),
                (L, w * 0.10),
                (L * 0.72, w * 0.62),
                (L * 0.2, w * 0.62),
            ]
            c, k = math.cos(a), math.sin(a)
            o = prism(
                "f",
                [(s * (0.40 + x * c - z * k), 0.14 - 0.055 * t + x * k + z * c) for x, z in p],
                0.030 + 0.020 * t,
                0.062 + 0.020 * t,
                g if t % 2 == 0 else br,
                0.012,
            )
            obs.append(o)
    gr = group(obs, (0, 0, 0.60), (-6, 0, 14))
    lights(1.0, 1.0, 1.25)
    camera((0, 0, 0.66), 5.2, 6, 0, 82)


def mutation():
    g = M("gold")
    h = group(horse(M("crystal"), g, M("mintgem"), 0.0105), (0.0, 0, 0.30), (0, 0, 0))
    c = group(crown(g, M("mintgem"), 0.185, 0.27, 7, M("velvet")), (0.025, 0, 1.235), (0, 8, 0))
    w = group([], (0, 0, 0), (0, 0, 30))
    h.parent = w
    c.parent = w
    lights(1.1, 1.2, 1.0)
    camera((0, 0, 0.80), 5.2, 9, 0, 86)


def wing(side, m_glass, m_lead, z0):
    """a stained-glass butterfly wing: cells of glass between leads"""
    obs = []
    S = lambda p: (side * p[0], p[1])
    upper = [
        (0.05, 0.10),
        (0.16, 0.42),
        (0.42, 0.74),
        (0.74, 0.86),
        (0.90, 0.74),
        (0.88, 0.48),
        (0.72, 0.20),
        (0.40, 0.04),
    ]
    lower = [
        (0.05, 0.02),
        (0.38, -0.02),
        (0.64, -0.10),
        (0.74, -0.32),
        (0.62, -0.54),
        (0.42, -0.58),
        (0.24, -0.40),
        (0.10, -0.16),
    ]

    def rnd_(P, n=8):
        out = []
        N = len(P)
        for i in range(N):
            p0, p1, p2, p3 = [np.array(P[(i + k - 1) % N]) for k in range(4)]
            for t in np.linspace(0, 1, n, endpoint=False):
                out.append(
                    tuple(
                        0.5
                        * (
                            (2 * p1)
                            + (-p0 + p2) * t
                            + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                            + (-p0 + 3 * p1 - 3 * p2 + p3) * t**3
                        )
                    )
                )
        return out

    for P, root, tips, cols in (
        (
            upper,
            (0.05, 0.10),
            [(0.30, 0.62), (0.62, 0.83), (0.905, 0.66), (0.80, 0.33)],
            m_glass[:5],
        ),
        (lower, (0.05, 0.0), [(0.66, -0.13), (0.70, -0.44), (0.40, -0.575)], m_glass[5:]),
    ):
        O = rnd_(P)
        obs.append(
            tube("edge", [(*[S(p)[0]], 0, S(p)[1]) for p in O[::2]], 0.026, m_lead, close=True)
        )
        rt = np.array(root)
        ang = [math.atan2(p[1] - rt[1], p[0] - rt[0]) for p in tips]
        sg = 1 if P is upper else -1
        A = np.array([math.atan2(p[1] - rt[1], p[0] - rt[0]) for p in O])
        order = sorted(ang, reverse=True)
        lim = [9] + order + [-9]
        for i in range(len(lim) - 1):
            cell = [
                p
                for p, a in zip(O, A)
                if lim[i + 1] - 0.02 <= a <= lim[i] + 0.02
                and math.hypot(p[0] - rt[0], p[1] - rt[1]) > 0.06
            ]
            if len(cell) > 2:
                obs.append(
                    prism(
                        "cell",
                        [S(p) for p in [tuple(rt)] + cell],
                        -0.010,
                        0.010,
                        cols[i % len(cols)],
                    )
                )
        for t in tips:
            obs.append(
                tube(
                    "lead",
                    [
                        (S(root)[0], 0, root[1]),
                        (S(((root[0] + t[0]) / 2, 0))[0], 0, (root[1] + t[1]) / 2 + 0.02 * sg),
                        (S(t)[0], 0, t[1]),
                    ],
                    0.014,
                    m_lead,
                    taper=[1.5, 1, 1],
                )
            )
        mid = [
            (rt[0] + 0.60 * (p[0] - rt[0]), rt[1] + 0.60 * (p[1] - rt[1]))
            for p in O
            if math.hypot(p[0] - rt[0], p[1] - rt[1]) > 0.14
        ]
        obs.append(tube("arc", [(S(p)[0], 0, S(p)[1]) for p in mid[::3]], 0.012, m_lead))
    return obs


def metamorphosis():
    g = M("gold")
    gl = lambda k, c, e: mat(
        k,
        c,
        0.12,
        Transmission_Weight=0.35,
        Coat_Weight=1.0,
        Coat_Roughness=0.04,
        Emission_Color=c,
        Emission_Strength=e,
    )
    A = [
        gl("w1", "#5a1dff", 0.9),
        gl("w2", "#8a3cff", 0.9),
        gl("w3", "#2fd9ff", 0.6),
        gl("w4", "#22e6b6", 0.65),
        gl("w5", "#7a2bff", 0.9),
        gl("w6", "#22e6b6", 0.65),
        gl("w7", "#8a3cff", 0.9),
        gl("w8", "#ffb23a", 0.5),
    ]
    cr = M("crystal")
    body = [
        lathe(
            "pawn",
            [
                (0, 0),
                (0.30, 0),
                (0.312, 0.014),
                (0.312, 0.056),
                (0.276, 0.06),
                (0.276, 0.10),
                (0.24, 0.104),
                (0.235, 0.15),
                (0.185, 0.18),
                (0.135, 0.36),
                (0.100, 0.54),
                (0, 0.54),
            ],
            cr,
            8,
            bevel=0.007,
        ),
        lathe("f1", [(0, 0.052), (0.320, 0.052), (0.320, 0.074), (0, 0.074)], g, 8, bevel=0.004),
        lathe(
            "col",
            [(0, 0.535), (0.17, 0.535), (0.185, 0.555), (0.185, 0.585), (0.13, 0.61), (0, 0.61)],
            g,
            8,
            bevel=0.007,
        ),
        ball("head", (0, 0, 0.735), 0.165, cr, 3),
    ]
    for s in (-1, 1):
        body.append(
            tube(
                "ant",
                [
                    (s * 0.045, -0.03, 0.86),
                    (s * 0.10, -0.05, 1.03),
                    (s * 0.21, -0.06, 1.13),
                    (s * 0.285, -0.06, 1.09),
                ],
                0.013,
                g,
            )
        )
        body.append(ball("tip", (s * 0.29, -0.06, 1.085), 0.028, g, 3))
    group(body, (0, 0, 0.02))
    for s in (-1, 1):
        w = group(wing(s, A, g, 0), (0, 0.10, 0.60), (0, 0, s * 22))
        w.scale = (0.94, 1, 0.80)
    lights(1.0, 1.2, 1.1)
    area((0, 2.6, 1.0), (0, 0, 0.6), 2.0, 90, (0.8, 0.7, 1.0))
    camera((0, 0, 0.66), 5.2, 9, 0, 78)


def rook(m, metal, at=(0, 0, 0)):
    obs = [
        lathe(
            "rook",
            [
                (0, 0),
                (0.30, 0),
                (0.312, 0.014),
                (0.312, 0.056),
                (0.276, 0.06),
                (0.276, 0.10),
                (0.245, 0.104),
                (0.24, 0.15),
                (0.205, 0.18),
                (0.186, 0.42),
                (0.166, 0.74),
                (0.23, 0.80),
                (0.245, 0.815),
                (0.245, 0.90),
                (0, 0.90),
            ],
            m,
            8,
            bevel=0.008,
            at=at,
        ),
        lathe(
            "rf",
            [(0, 0.052), (0.320, 0.052), (0.320, 0.076), (0, 0.076)],
            metal,
            8,
            bevel=0.004,
            at=at,
        ),
        lathe(
            "rf2",
            [(0, 0.735), (0.196, 0.735), (0.196, 0.765), (0, 0.765)],
            metal,
            8,
            bevel=0.005,
            at=at,
        ),
    ]
    for i in range(6):
        a = i * math.pi / 3 + 0.25
        p = [
            ((0.250 if k else 0.150) * math.cos(a + d), (0.250 if k else 0.150) * math.sin(a + d))
            for k, d in ((1, -0.34), (1, 0), (1, 0.34), (0, 0.30), (0, -0.30))
        ]
        n = len(p)
        v = [(at[0] + x, at[1] + y, at[2] + 0.89) for x, y in p] + [
            (at[0] + x, at[1] + y, at[2] + 1.06) for x, y in p
        ]
        obs.append(
            solid(
                "merlon",
                v,
                [list(range(n))[::-1], list(range(n, 2 * n))]
                + [[k, (k + 1) % n, n + (k + 1) % n, n + k] for k in range(n)],
                m,
                0.010,
            )
        )
    return obs


def arrow(m, cx, cz, R, a0, a1, r, y):
    """an arc from angle a0 to a1 with a broad head"""
    s = 1 if a1 > a0 else -1
    w = r
    N = 40
    A = np.linspace(a0, a1, N)
    o = [(cx + (R + w) * math.cos(a), cz + (R + w) * math.sin(a)) for a in A]
    i = [(cx + (R - w) * math.cos(a), cz + (R - w) * math.sin(a)) for a in A][::-1]
    e = A[-1]
    tip = e + s * 0.36
    head = [
        (cx + (R + w * 2.5) * math.cos(e), cz + (R + w * 2.5) * math.sin(e)),
        (cx + R * math.cos(tip), cz + R * math.sin(tip)),
        (cx + (R - w * 2.5) * math.cos(e), cz + (R - w * 2.5) * math.sin(e)),
    ]
    return prism("arrow", o + head + i, y - 0.05, y + 0.05, m, 0.016, 4)


def role_swap():
    g = M("gold")
    a = group(horse(M("ivory"), g, M("ink"), 0.013), (0, 0, 0), (0, 0, 14))
    a.location = (-0.38, -0.10, 0.43)
    a.scale = (0.84,) * 3
    b = group(rook(M("obsidian"), g), (0.42, 0.02, 0.18), (0, 0, 0), 1.06)
    arrow(M("mint"), 0, 0.68, 0.74, math.radians(140), math.radians(52), 0.050, 0.16)
    arrow(g, 0, 0.68, 0.74, math.radians(-40), math.radians(-128), 0.050, -0.36)
    lights(1.15, 1.2, 1.2)
    camera((0, 0, 0.68), 5.2, 8, 0, 82)


def fog():
    fog = mat(
        "fog",
        "#e6e2ff",
        0.95,
        Subsurface_Weight=1.0,
        Subsurface_Scale=0.28,
        Emission_Color="#8f7dff",
        Emission_Strength=0.10,
        Specular_IOR_Level=0.1,
    )
    fog.node_tree.nodes["Principled BSDF"].inputs["Subsurface Radius"].default_value = (
        0.9,
        0.8,
        1.0,
    )
    rs = np.random.default_rng(8)
    puffs = [
        (-0.62, -0.18, 0.20, 0.20),
        (-0.36, -0.36, 0.24, 0.25),
        (-0.02, -0.42, 0.20, 0.27),
        (0.34, -0.36, 0.26, 0.26),
        (0.62, -0.16, 0.22, 0.22),
        (0.44, 0.10, 0.36, 0.26),
        (-0.46, 0.10, 0.32, 0.24),
        (0.0, 0.12, 0.18, 0.3),
        (-0.80, -0.04, 0.12, 0.13),
        (0.82, -0.04, 0.13, 0.14),
        (0.16, -0.52, 0.12, 0.17),
        (-0.24, -0.52, 0.12, 0.16),
    ]

    def f(P):
        d = None
        for x, y, z, r in puffs:
            k = ell(P, (x, y, z), (r, r, r * 0.92))
            d = k if d is None else smin(d, k, 0.05)
        d = d - 0.075 * np.abs(noise(P, 3.4, 21, 3)) - 0.02 * noise(P, 9, 5, 2)
        return smax(d, -P[2], 0.08)

    sdf_mesh("fog", f, (-1.05, -0.8, -0.02), (1.05, 0.5, 0.80), 0.014, fog)
    group(
        horse(M("obsidian"), M("gold"), M("mintgem"), 0.0105, base=False),
        (-0.02, 0, 0.27),
        (0, 0, 28),
        1.06,
    )
    lights(1.05, 1.5, 1.0)
    camera((0, 0, 0.66), 5.2, 9, 0, 80)


def coronation():
    g = M("gold")
    c = group(crown(g, M("mintgem"), 0.50, 0.56, 7, M("velvet")), (0, 0, 0.36), (-7, 0, 11))
    cu = mat(
        "cushion", "#3a12b8", 0.8, Sheen_Weight=1.0, Sheen_Roughness=0.35, Sheen_Tint="#b7a0ff"
    )

    def f(P):
        x, y = np.abs(P[0]) / 0.80, np.abs(P[1]) / 0.62
        e = np.clip(1 - np.maximum(x, y) ** 3.2, 0, 1)
        return (np.abs(P[2] - 0.17) - 0.185 * np.sqrt(e) + 0.012) * 0.55

    sdf_mesh(
        "cush",
        lambda P: np.maximum(f(P), box(P, (0, 0, 0.17), (0.80, 0.62, 0.25), 0.06)),
        (-0.86, -0.68, -0.08),
        (0.86, 0.68, 0.42),
        0.013,
        cu,
    )
    pipe = [
        (sx, sy)
        for sx, sy in [
            (-0.79, -0.61),
            (0, -0.60),
            (0.79, -0.61),
            (0.78, 0),
            (0.79, 0.61),
            (0, 0.60),
            (-0.79, 0.61),
            (-0.78, 0),
        ]
    ]
    tube(
        "pipe",
        [
            (x, y, 0.17)
            for x, y in [
                (-0.79, -0.61),
                (-0.79, -0.61),
                (0.79, -0.61),
                (0.79, -0.61),
                (0.79, 0.61),
                (0.79, 0.61),
                (-0.79, 0.61),
                (-0.79, 0.61),
            ]
        ],
        0.024,
        g,
        close=True,
    )
    for sx in (-1, 1):
        for sy in (-1, 1):
            ball("t", (sx * 0.80, sy * 0.62, 0.16), 0.055, g, 3)
    lights(1.0, 1.0, 1.2)
    camera((0, 0, 0.56), 5.2, 17, 0, 84)


# One figure per card, by the end of its id: `chess.ice` is drawn by `ice`.
def sand():
    grain = bump(mat("sand", "#d9a24e", 0.85, Sheen_Weight=0.3), 60, 0.5, 0.012, 8, 0.1)

    def dune(P):
        r = np.sqrt(P[0] ** 2 + (P[1] * 1.1) ** 2)
        hill = 0.52 * np.exp(-3.4 * r * r) + 0.018 * np.sin(24 * r + 2 * P[0])
        return smax((P[2] - hill) * 0.6 - 0.02 * noise(P, 3, 2, 3), r - 0.80, 0.10)

    sdf_mesh(
        "dune",
        lambda P: smax(dune(P), -P[2] - 0.08, 0.04),
        (-0.95, -0.9, -0.14),
        (0.95, 0.9, 0.75),
        0.014,
        grain,
    )
    # a crystal pawn sunk to its waist
    pawn = [
        lathe(
            "body",
            [(0, 0), (0.30, 0), (0.24, 0.12), (0.13, 0.40), (0.11, 0.62), (0, 0.62)],
            M("crystal"),
            48,
        ),
        torus("collar", (0, 0, 0.62), 0.135, 0.035, M("gold")),
        ball("head", (0, 0, 0.82), 0.20, M("crystal")),
    ]
    group(pawn, loc=(0.04, -0.04, 0.26), rot=(8, 17, 0), scale=1.1)
    lights(1.15, 1.0, 1.0)
    camera((0, 0, 0.52), 5.2, 17, 0, 88)


FIGURES = (
    lava,
    ice,
    wall,
    coronation,
    role_swap,
    shield,
    haste,
    mutation,
    metamorphosis,
    fog,
    sand,
)
