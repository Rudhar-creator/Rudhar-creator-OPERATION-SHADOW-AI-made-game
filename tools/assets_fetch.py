# Downloads the CC0 source textures and HDRIs from Poly Haven (https://polyhaven.com, licence CC0 1.0) into
# assets/raw/<asset id>/. Run from the project root:   python -I tools/assets_fetch.py
# Files already present with the right checksum are skipped. Nothing here is needed to run the game:
# the processed copies in assets/photo and assets/hdr are what tools/assets.mjs packs into dist/assets.js.
import hashlib, json, os, sys, urllib.request

API = 'https://api.polyhaven.com/files/'
UA = {'User-Agent': 'texture-fetch/1.0'}
RES = '1k'
# asset id -> maps wanted (Poly Haven map names)
PBR = ['Diffuse', 'nor_gl', 'Rough', 'Displacement']
TEXTURES = {
    'asphalt_track': PBR, 'concrete_pavement': PBR, 'herringbone_pavement_03': PBR,
    'concrete_wall_006': PBR, 'red_bricks_04': PBR, 'weathered_brown_planks': PBR, 'plywood': PBR, 'hessian_230': PBR,
    'corrugated_iron_02': PBR + ['arm'], 'metal_plate': PBR + ['arm'], 'rusty_metal_04': PBR + ['arm'],
}
HDRIS = ['rathaus']


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
        return r.read()


def fetch(url, path, md5):
    if os.path.exists(path) and hashlib.md5(open(path, 'rb').read()).hexdigest() == md5:
        return 0
    data = get(url)
    if md5 and hashlib.md5(data).hexdigest() != md5:
        raise SystemExit(f'checksum mismatch: {url}')
    with open(path, 'wb') as f:
        f.write(data)
    return len(data)


def main():
    root = os.path.join('assets', 'raw')
    total = 0
    for aid, maps in TEXTURES.items():
        files = json.loads(get(API + aid))
        d = os.path.join(root, aid); os.makedirs(d, exist_ok=True)
        for m in maps:
            e = files.get(m, {}).get(RES, {}).get('jpg')
            if not e:
                print(f'  {aid}: no {m} map'); continue
            n = fetch(e['url'], os.path.join(d, os.path.basename(e['url'])), e.get('md5')); total += n
        print(f'{aid}: ok'); sys.stdout.flush()
    for aid in HDRIS:
        files = json.loads(get(API + aid))
        e = files['hdri'][RES]['hdr']
        d = os.path.join(root, aid); os.makedirs(d, exist_ok=True)
        total += fetch(e['url'], os.path.join(d, os.path.basename(e['url'])), e.get('md5'))
        print(f'{aid}: ok'); sys.stdout.flush()
    print(f'downloaded {total / 1e6:.1f} MB')


main()
