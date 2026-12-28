from PIL import Image, ImageDraw
import os
os.makedirs('pics', exist_ok=True)
for name, colour, size in (('cover', (255, 0, 255), (1200, 600)), ('ana', (255, 220, 0), (600, 600)), ('post', (0, 200, 255), (800, 600)), ('ben', (0, 160, 0), (600, 600)), ('bencover', (200, 90, 0), (1200, 600))):
    im = Image.new('RGB', size, colour); d = ImageDraw.Draw(im); d.text((20, 20), name, fill=(0, 0, 0)); im.save(f'pics/{name}.png')
