"""Assemble capture contact sheets; never draw in the screenshots."""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ref, frames, out, fonts = map(Path, sys.argv[1:5])
out.mkdir(parents=True, exist_ok=True)
names = ['松江古渡', '水镇双营', '竹海幽径', '飞瀑寒潭', '双雁雄关']
book = Image.open(ref/'01-五关全景.png')
lefts = [69, 623, 1176, 1729, 2282]
black, paper, grey = '#202120', '#eeeee9', '#a7aba8'


def label(im, x, y, text, size, color=paper, bold=False):
    font = ImageFont.truetype(str(fonts / ('msyhbd.ttc' if bold else 'msyh.ttc')), size)
    ImageDraw.Draw(im).text((x, y), text, fill=color, font=font, anchor='lm')


def shot(i, turn=False):
    return Image.open(frames/('gl2-s%d%s.png' % (i+1, '-45' if turn else '')))


def place(board, img, x, y, w):
    board.paste(img.resize((w, round(w*16/9)), Image.Resampling.LANCZOS), (x, y))


def reference(i):
    x = lefts[i]
    return book.crop((x, 236, x+528, 1170))


def header(board, title, right):
    label(board, 40, 53, title, 37, bold=True)
    font = ImageFont.truetype(str(fonts / 'msyh.ttc'), 21)
    ImageDraw.Draw(board).text((board.width-40, 56), right, fill=grey, font=font, anchor='rm')
    ImageDraw.Draw(board).line((40, 101, board.width-40, 101), '#525451', 1)


def series(rotate):
    w, pad = 336, 14
    board = Image.new('RGB',(w*5+4*pad+80, 1504), black)
    header(board, '山河卷   /   五关转镜' if rotate else '山河卷   /   五关画面对照', 'MUT-270     ·     Creator 3.8.7     /     9∶16')
    for i, title in enumerate(names):
        x = 40 + (w+pad)*i
        label(board,x,137,'0%d     %s' % (i+1,title),25)
        place(board,shot(i) if rotate else reference(i),x,166,w)
        label(board,x,794,'45°' if rotate else '3D 实拍',19,grey)
        place(board,shot(i,rotate),x,822,w)
    label(board,40,1462,('上排为正向，下排为转镜 45°。' if rotate else '上排取自 MUT-182 v2.2.0 五关全景，下排为同关卡独立场景实拍。')+
          '    俯角 43°    /    垂直视场角 43°    /    镜距 22 m',21,grey)
    board.save(out / ('02-turn.png' if rotate else '01-compare.png'), optimize=True)


series(False)
series(True)
for i, name in enumerate(names):
    w = 540
    panel = Image.new('RGB', (1732,1182), black)
    header(panel,'0%d    /    %s' % (i+1, name), 'MUT-270     ·     Creator 3.8.7     /     9∶16')
    original = Image.open(ref / '03-飞瀑全景.png') if i == 3 else reference(i)
    for k, (title, image) in enumerate([('山河卷   v2.2.0',original), ('实拍   /   正向',shot(i)), ('实拍   /   45°',shot(i,True))]):
        x = 40 + 556*k
        label(panel,x,141,title,23)
        place(panel,image,x,180,w)
    panel.save(out / ('stage-%02d.png' % (i+1)), optimize=True)
