"""The button itself: a lacquered plaque with chamfered corners and one inlaid brass line, seen from the front.
CSS cuts the pictures in nine. `render.py --plaques` renders them."""

from studio import *


def cham(w, h, c):
    return [
        (-w + c, -h),
        (w - c, -h),
        (w, -h + c),
        (w, h - c),
        (w - c, h),
        (-w + c, h),
        (-w, h - c),
        (-w, -h + c),
    ]


def ortho(px, py, width):
    cd = bpy.data.cameras.new("c")
    cd.type = "ORTHO"
    cd.ortho_scale = width
    o = bpy.data.objects.new("c", cd)
    bpy.context.collection.objects.link(o)
    o.location = (0, -6, 0)
    o.rotation_euler = (math.pi / 2, 0, 0)
    s = bpy.context.scene
    s.camera = o
    s.render.resolution_x = px
    s.render.resolution_y = py


def lamps():
    area((0, -2.6, 3.4), (0, 0, 0.2), 3.4, 170, (1.0, 0.90, 0.76), 0.8)
    area((-4, -3, 0.4), (0, 0, 0), 1.0, 12, (1, 0.94, 0.86), 3)
    area((3.6, -1.6, -1.6), (0, 0, 0), 1.4, 90, (0.42, 0.28, 1.0))
    area((0, -6.4, 2.25), (0, 0, 0), 4.6, 52, (0.86, 0.80, 1.0), 0.9)


W, H, C = 1.5, 1.0, 0.17


def pillow(name, w, h, c, y0, y1, m, k=0.10, nu=64, nv=48):
    """the field swells a little, so the lamp leaves one soft band near its top edge"""
    v, f = [], []
    V = -np.cos(np.linspace(0, np.pi, nv + 1))
    U = -np.cos(np.linspace(0, np.pi, nu + 1))
    for q in V:
        z = q * h
        hw = w - max(0, abs(z) - (h - c))
        for u in U:
            v.append((u * hw, y0 - k * (1 - abs(u) ** 7) * (1 - abs(q) ** 2.6), z))
    n = nu + 1
    f = [
        [j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i]
        for j in range(nv)
        for i in range(nu)
    ]
    return solid(name, v, f, m, 0, 2, 80)


def plaque(path, base, edge, line, samples):
    reset(samples, 600)
    body = mat("body", base, 0.32, Coat_Weight=1.0, Coat_Roughness=0.10)
    rim = mat("rimm", edge, 0.30, Coat_Weight=1.0, Coat_Roughness=0.06)
    m = M(line)
    prism("rim", cham(W, H, C), -0.16, 0.0, rim, 0.055, 5)  # the thick edge
    prism(
        "line", cham(W - 0.108, H - 0.108, C - 0.046), -0.172, -0.10, m, 0.008, 3
    )  # the brass line, inlaid
    pillow("well", W - 0.130, H - 0.130, C - 0.056, -0.174, -0.10, body)  # the lacquer field
    lamps()
    ortho(612, 408 + 4, 2 * W * 612 / 600)
    render(path)


def key(path, base, emit, samples):
    reset(samples, 300)
    m = mat(
        "k",
        base,
        0.24,
        Coat_Weight=1.0,
        Coat_Roughness=0.05,
        Emission_Color=emit,
        Emission_Strength=0.10,
    )
    prism(
        "foot",
        cham(0.75, 0.5, 0.10),
        -0.06,
        0.05,
        mat("leaf", (0.90, 0.62, 0.24, 1), 0.34, 1.0),
        0.02,
        4,
    )
    prism("top", cham(0.70, 0.45, 0.085), -0.12, 0.0, m, 0.05, 6)
    pillow("face", 0.655, 0.405, 0.066, -0.121, -0.05, m, 0.07)
    lamps()
    ortho(306, 206, 1.5 * 306 / 300)
    render(path)


# name -> what draws it into a file, with so many samples a pixel
PLAQUES = {
    "plaque-chaos": lambda path, n: plaque(path, "#170946", "#0b0522", "gold", n),
    "plaque-legend": lambda path, n: plaque(path, "#520814", "#1e0308", "gold", n),
    "key-mint": lambda path, n: key(path, "#1fd6a8", "#19e0b0", n),
    "key-gold": lambda path, n: key(path, "#e9bf55", "#e9b040", n),
}
