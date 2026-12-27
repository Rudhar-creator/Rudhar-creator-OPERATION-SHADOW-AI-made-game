# Turns the raw Poly Haven downloads (assets/raw, see assets_fetch.py) into the game's texture sets in assets/photo:
#   <name>_c.jpg  colour (sRGB), graded to the brightness the lighting was tuned for
#   <name>_n.jpg  normal map (OpenGL convention)
#   <name>_p.jpg  packed data: R = height, G = roughness, B = metalness  (the layout the materials already use)
# and copies the night HDRI to assets/hdr/night.hdr.   Run from the project root:   python -I tools/assets_process.py
# Then pack everything into dist/assets.js with:   node tools/assets.mjs
import glob, os, shutil
from PIL import Image, ImageChops, ImageEnhance, ImageStat

RAW, OUT = os.path.join('assets', 'raw'), os.path.join('assets', 'photo')

# name: source asset, size, colour grade (sat = saturation kept, mean = target average sRGB level or None to keep,
# contrast), roughness (mean = target average 0..255 or None, gain = how much of the photographed variation to keep,
# relief = how much smoother the high spots are than the pits), metal = use the photographed metalness
SETS = {
    'asphalt':    dict(src='asphalt_track', size=1024, sat=0.35, mean=47, contrast=1.9, rough=(152, 1.5, 30)),
    'sidewalk':   dict(src='concrete_pavement', size=1024, sat=0.45, mean=70, contrast=1.25, rough=(158, 2.0, 40)),
    'plaza':      dict(src='herringbone_pavement_03', size=1024, sat=0.8, mean=60, contrast=1.2, rough=(132, 1.6, 40)),
    'concrete':   dict(src='concrete_wall_006', size=1024, sat=0.5, mean=120, contrast=1.15, rough=(214, 2.0, 20)),
    'brick':      dict(src='red_bricks_04', size=1024, sat=0.85, mean=None, contrast=1.0, rough=(None, 1.0, 0)),
    'planks':     dict(src='weathered_brown_planks', size=512, sat=0.85, mean=None, contrast=1.0, rough=(None, 1.0, 0)),
    'plywood':    dict(src='plywood', size=512, sat=0.8, mean=None, contrast=1.0, rough=(None, 1.0, 0)),
    'corrugated': dict(src='corrugated_iron_02', size=512, sat=0.6, mean=None, contrast=1.3, rough=(None, 1.0, 0), metal=True),
    'tread':      dict(src='metal_plate', size=512, sat=0.25, mean=96, contrast=1.1, rough=(None, 1.0, 0), metal=True),
    'hessian':    dict(src='hessian_230', size=512, sat=0.75, mean=None, contrast=1.0, rough=(235, 0.6, 0)),
    'rust':       dict(src='rusty_metal_04', size=512, sat=0.9, mean=None, contrast=1.0, rough=(None, 1.0, 0), metal=True),
}
HDR = ('rathaus', 'night.hdr')


def raw(src, kind):
    hits = glob.glob(os.path.join(RAW, src, f'*_{kind}_1k.jpg'))
    return Image.open(hits[0]) if hits else None


def lut(fn):
    return [max(0, min(255, int(round(fn(i))))) for i in range(256)]


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, s in SETS.items():
        size = (s['size'], s['size'])
        # ---- colour
        c = raw(s['src'], 'diff').convert('RGB').resize(size, Image.LANCZOS)
        c = ImageEnhance.Color(c).enhance(s['sat'])
        m = ImageStat.Stat(c).mean
        grey = sum(m) / 3
        target = s['mean'] if s['mean'] is not None else grey
        k = s['contrast']
        # contrast around each channel's own mean, then scale so the overall level lands on the target (keeps the tint)
        c = Image.merge('RGB', [ch.point(lut(lambda v, mc=mc: ((v - mc) * k + mc) * target / grey)) for ch, mc in zip(c.split(), m)])
        c.save(os.path.join(OUT, f'{name}_c.jpg'), quality=88, subsampling=1, optimize=True)
        # ---- normal
        n = raw(s['src'], 'nor_gl').convert('RGB').resize(size, Image.LANCZOS)
        n.save(os.path.join(OUT, f'{name}_n.jpg'), quality=90, subsampling=0, optimize=True)
        # ---- packed height / roughness / metalness
        h = raw(s['src'], 'disp').convert('L').resize(size, Image.LANCZOS)
        hm, hs = ImageStat.Stat(h).mean[0], max(1.0, ImageStat.Stat(h).stddev[0])
        h = h.point(lut(lambda v: 128 + (v - hm) / hs * 42))                 # centred on 0.5, about +-1 sd = +-0.16
        r = raw(s['src'], 'rough').convert('L').resize(size, Image.LANCZOS)
        rm = ImageStat.Stat(r).mean[0]
        rt, gain, relief = s['rough']
        rt = rm if rt is None else rt
        r = r.point(lut(lambda v: (v - rm) * gain + rt))
        if relief:
            r = ImageChops.add(r, h.point(lut(lambda v: 128 - (v - 128) * relief / 42)), 1, -128)   # high spots are worn smoother
        arm = raw(s['src'], 'arm') if s.get('metal') else None
        b = arm.convert('RGB').resize(size, Image.LANCZOS).split()[2] if arm else Image.new('L', size, 0)
        Image.merge('RGB', (h, r, b)).save(os.path.join(OUT, f'{name}_p.jpg'), quality=86, subsampling=0, optimize=True)
        st = ImageStat.Stat(c).mean
        print(f"{name:11s} colour {[round(x) for x in st]}  rough {ImageStat.Stat(r).mean[0]:.0f} +-{ImageStat.Stat(r).stddev[0]:.0f}  metal {ImageStat.Stat(b).mean[0]:.0f}  "
              f"{sum(os.path.getsize(os.path.join(OUT, f'{name}_{x}.jpg')) for x in 'cnp') // 1024} KB")
    os.makedirs(os.path.join('assets', 'hdr'), exist_ok=True)
    shutil.copyfile(glob.glob(os.path.join(RAW, HDR[0], '*.hdr'))[0], os.path.join('assets', 'hdr', HDR[1]))
    print('hdr', os.path.getsize(os.path.join('assets', 'hdr', HDR[1])) // 1024, 'KB')


main()
