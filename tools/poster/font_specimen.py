import os
from PIL import Image, ImageDraw, ImageFont
A='/System/Library/AssetsV2/com_apple_MobileAsset_Font8'
C=[('A 华康海报体',os.path.expanduser('~/Library/Fonts/24ea1fc9af3989cb49d73a1239fb8509.ttf'),0),
   ('B 圆体-简 粗',f'{A}/4a418d1fa4860652a3241e8ee457806c8557fc64.asset/AssetData/Yuanti.ttc',None),
   ('C 娃娃体',f'{A}/37618f984b05fb22375ca0987912653aba363389.asset/AssetData/WawaSC-Regular.otf',0),
   ('D 翩翩体 粗',f'{A}/a3c69464b629577766c23bcdb12ffbfe3759b923.asset/AssetData/Hanzipen.ttc',None),
   ('E 华文琥珀(现用)',os.path.expanduser('~/Library/Fonts/STHUPO.TTF'),0)]
def pick(path,idx,want):
    if idx is not None: return ImageFont.truetype(path,40,index=idx)
    for i in range(12):
        try: f=ImageFont.truetype(path,40,index=i)
        except Exception: break
        n=' '.join(f.getname())
        if 'SC' in n and any(k in n for k in want): return f
    return ImageFont.truetype(path,40,index=0)
W,rowh=1500,190
img=Image.new('RGB',(W,rowh*len(C)+40),(255,250,242)); d=ImageDraw.Draw(img)
for k,(lab,p,idx) in enumerate(C):
    y=20+k*rowh
    want=['Bold','Black','Heavy']
    f0=pick(p,idx,want); path=f0.path; index=f0.index
    ft=ImageFont.truetype(path,78,index=index); fb=ImageFont.truetype(path,30,index=index)
    d.text((30,y+8),lab+'  '+' '.join(f0.getname()),font=ImageFont.truetype('/System/Library/Fonts/Hiragino Sans GB.ttc',22),fill=(140,120,150))
    d.text((30,y+40),'垃圾屋推荐兑换表',font=ft,fill=(236,110,60),stroke_width=4,stroke_fill=(62,44,82))
    d.text((760,y+60),'T1 必换  值得强拆 3 件以上',font=fb,fill=(62,44,82))
    d.text((760,y+110),'阿斯蒙蒂斯的诱惑 · 尤姆·卡克斯的赐福',font=fb,fill=(62,44,82))
out_dir=os.path.expanduser(os.environ.get('POSTER_OUT_DIR',os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','cache','posters')))
os.makedirs(out_dir,exist_ok=True)
img.save(os.path.join(out_dir,'字体对比.png')); print('ok')
