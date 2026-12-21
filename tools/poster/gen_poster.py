import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
S=os.path.dirname(os.path.abspath(__file__))
ROOT=os.path.abspath(os.path.join(S,'..','..'))
F_BODY=os.environ.get('POSTER_FONT_BODY',os.path.expanduser('~/Library/Fonts/SIMYOU.TTF'))
F_CN=os.environ.get('POSTER_FONT_CN',os.path.expanduser('~/Library/Fonts/STHUPO.TTF'))
F_EN=os.environ.get('POSTER_FONT_EN','/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf')
import math
MIAO=os.environ.get('MIAO','')   # '', 'orange', 'purple'
OUT_DIR=os.path.expanduser(os.environ.get('POSTER_OUT_DIR',os.path.join(ROOT,'cache','posters')))
os.makedirs(OUT_DIR,exist_ok=True)
OUT={'':os.path.join(OUT_DIR,'垃圾屋推荐兑换表-新排序.png'),
     'orange':os.path.join(OUT_DIR,'垃圾屋推荐兑换表-妙音天女在橙色.png'),
     'purple':os.path.join(OUT_DIR,'垃圾屋推荐兑换表-妙音天女在紫色.png')}[MIAO]

TIERS=[
 [('Rh-',3182),('未知的纹章',835),('渴求之镰',3651),('红贽人形',752),('奈亚拉托提普',870),
  ('盛夏清忆',4531),('阿斯蒙蒂斯的诱惑',4346),('恰卡纳',3965)],
 [('尤姆·卡克斯的赐福',3444),('闪电杯',21166),('欧米图之祭',3743),
  ('雷霆干饭王',40321),('深渊人形',2825),('赫柏的饷宴',2945),('德鲁伊的神语',4062)],
 [('时之幻象',4327),('地脉制式便携终端',21136),('静籁永恒',698),('愿望杯',3017),('萝卜纸巾盒',21185),
  ('崩坏能计数器max',40337),('尼禄备用义肢',40339),('林冠巫神',40299),('达盖尔的记录',3829),
  ('提丰巨人之握',4111),('拉冬的守望',4129),('自我时支配·仿制版',21172),('烈焰执行官',50019)],
]
if MIAO=='orange': TIERS[0].append(('妙音天女',4236))
if MIAO=='purple': TIERS[1].append(('妙音天女',4236))
COLX=[(213,383),(657,828),(1103,1273)]
INTERIOR=[(176,535),(625,986),(1075,1436)]
CLEAN=[[(178,193),(355,365),(526,533)],[(627,638),(800,810),(971,984)],[(1077,1084),(1246,1255),(1416,1433)]]
ROW0, PITCH, EXTRA = 525, 211, 211
Y_FILL0, Y_FILL1, YCUT = 515, 1738, 1450

o=np.asarray(Image.open(f'{S}/orig1615.jpg').convert('RGB')).astype(np.float32)

# 1) erase original cards: per-row median colour sampled from clean columns
for (x0,x1),bands in zip(INTERIOR,CLEAN):
    cols=np.array([np.median(np.concatenate([o[y,a:b+1] for a,b in bands]),0) for y in range(Y_FILL0,Y_FILL1)])
    k=31; pad=np.pad(cols,((k//2,k//2),(0,0)),mode='edge')
    sm=np.stack([np.convolve(pad[:,c],np.ones(k)/k,mode='valid') for c in range(3)],1)
    for i,y in enumerate(range(Y_FILL0,Y_FILL1)): o[y,x0:x1+1]=sm[i]
# soften the top/bottom edges of the fill
# 2) stretch: insert one row-pitch of height at YCUT
band=o[YCUT-EXTRA:YCUT]
new=np.concatenate([o[:YCUT],band,o[YCUT:]],0)
# blend the single seam (only visible in background doodles)
N=40
for k in range(N):
    a=k/N; new[YCUT+k]=o[YCUT+k]*(1-a)+band[k]*a
img=Image.fromarray(new.clip(0,255).astype(np.uint8))
W,H=img.size

# 3) card template
med=np.load(f'{S}/med.npy'); frac=np.load(f'{S}/frac.npy'); P=20
h,w=frac.shape
r,g,b=med[...,0],med[...,1],med[...,2]
purple=(b>150)&(g<150)&(b>r)
yy,xx=np.mgrid[0:h,0:w]; cx,cy=xx-P,yy-P
inwin=(cx>=12)&(cx<=110)&(cy>=12)&(cy<=113)
incard=(cx>=0)&(cx<=123)&(cy>=0)&(cy<=145)
zones=((cx<44)&(cy<42))|((cx>80)&(cy<42))|((cy>88)&(cy<122)&((cx<36)|(cx>88)))|((cy>80)&((cx<22)|(cx>101)))
deco=(frac>0.55)&~purple&zones
wings=(frac>0.6)&~incard&(cy>88)&(cy<125)&(med.mean(-1)>225)
base_alpha=np.where(incard&~inwin,255,0)
deco_alpha=np.where(deco&inwin,255,0)
tmpl=Image.fromarray(med.clip(0,255).astype(np.uint8)).convert('RGBA')
# blank the name plate interior
td=ImageDraw.Draw(tmpl)
td.rounded_rectangle([P+5,P+119,P+118,P+140],radius=6,fill=(250,251,250,255))
ta=Image.fromarray(base_alpha.astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
da=Image.fromarray(deco_alpha.astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.5))
purple_bg=tuple(int(v) for v in np.median(med[P+14:P+20,P+40:P+80].reshape(-1,3),0))

def fit_font(name,maxw):
    fs=17
    while True:
        f=ImageFont.truetype(F_BODY,fs)
        bb=f.getbbox(name,stroke_width=0)
        if bb[2]-bb[0]<=maxw or fs<=11: return f,bb
        fs-=1

def card(name,imgid):
    c=Image.new('RGBA',(w,h),(0,0,0,0))
    win=Image.new('RGBA',(99,102),purple_bg+(255,))
    ic=Image.open(f'{ROOT}/public/icons/equips/{imgid}.png').convert('RGBA').resize((102,102),Image.LANCZOS)
    win.alpha_composite(ic,(-1,0))
    c.paste(win,(P+12,P+12))
    t=tmpl.copy(); t.putalpha(ta); c.alpha_composite(t)
    t=tmpl.copy(); t.putalpha(da); c.alpha_composite(t)
    d=ImageDraw.Draw(c)
    f,bb=fit_font(name,108)
    tx=P+61.5-(bb[2]-bb[0])/2-bb[0]; ty=P+129.5-(bb[3]-bb[1])/2-bb[1]
    d.text((tx,ty),name,font=f,fill=(28,28,32,255),stroke_width=0)
    d.text((tx+0.6,ty),name,font=f,fill=(28,28,32,255))   # faux-bold like the original
    return c

for t,(c0,c1) in zip(TIERS,COLX):
    for i,(name,iid) in enumerate(t):
        row,col=divmod(i,2)
        x=(c0,c1)[col]; y=ROW0+row*PITCH
        img.alpha_composite(card(name,iid),(x-P,y-P)) if img.mode=='RGBA' else None
        if img.mode!='RGBA':
            img=img.convert('RGBA'); img.alpha_composite(card(name,iid),(x-P,y-P))

# 3b) orange panel: raid-only sub-group
RAID=[('赫朗格尼尔',3395),('哈迪斯的归宿',1423)]
g_rows=math.ceil(len(TIERS[0])/2)
LBL_Y = ROW0+(g_rows-1)*PITCH+145+49
RAID_Y = LBL_Y+40
c0,c1=COLX[0]; cxm=(INTERIOR[0][0]+INTERIOR[0][1])/2
import math
fl=ImageFont.truetype(F_CN,32); txt='牵引专用'
bb=fl.getbbox(txt); tw=bb[2]-bb[0]
BX0,BX1=c0-18,c1+124+18; BY0,BY1=LBL_Y,RAID_Y+145+16
ov=Image.new('RGBA',img.size,(0,0,0,0)); od=ImageDraw.Draw(ov)
od.rounded_rectangle([BX0,BY0,BX1,BY1],radius=22,fill=(255,255,255,70),outline=(240,160,96,255),width=4)
od.rounded_rectangle([BX0+7,BY0+7,BX1-7,BY1-7],radius=16,outline=(255,255,255,170),width=2)
img.alpha_composite(ov)
d=ImageDraw.Draw(img)
# gap in the top border behind the label (panel colour sampled just above the box)
pc=img.getpixel((int(cxm),BY0-14))
d.rectangle([cxm-tw/2-34,BY0-6,cxm+tw/2+34,BY0+9],fill=pc)
tx=cxm-tw/2-bb[0]; ty=LBL_Y-(bb[3]+bb[1])/2
d.text((tx,ty),txt,font=fl,fill=(255,255,255),stroke_width=6,stroke_fill=(255,255,255))
d.text((tx,ty),txt,font=fl,fill=(247,146,64),stroke_width=2,stroke_fill=(112,72,128))
for side in (-1,1):
    sx=cxm+side*(tw/2+20); pts=[]
    for i in range(10):
        ang=-math.pi/2+i*math.pi/5; rr=8 if i%2==0 else 3.4
        pts.append((sx+rr*math.cos(ang),LBL_Y+rr*math.sin(ang)))
    d.polygon(pts,fill=(247,146,64))
for i,(name,iid) in enumerate(RAID):
    img.alpha_composite(card(name,iid),((c0,c1)[i]-P,RAID_Y-P))

# 3c) version label
d=ImageDraw.Draw(img)
bgc=tuple(int(v) for v in np.median(np.asarray(img.convert('RGB'))[128:170,1090:1100].reshape(-1,3),0))
d.rectangle([1103,122,1232,174],fill=bgc)
fv=ImageFont.truetype(F_EN,38); vt='V.13.6' if MIAO else 'V.13.5'
vb=fv.getbbox(vt,stroke_width=4)
vx=1113-vb[0]; vy=148-(vb[3]+vb[1])/2
d.text((vx,vy),vt,font=fv,fill=(172,236,82),stroke_width=4,stroke_fill=(52,58,82))

# 4) footer: erase old signature, draw the new one
fy=1838+EXTRA
patch=img.crop((835,fy-6,1255,fy+52))
img.paste(patch,(1175,fy-6))
fe=ImageFont.truetype(F_EN,30); fc=ImageFont.truetype(F_CN,33)
p1,p2='Produced by ',os.environ.get('POSTER_AUTHOR','bh2-guide')
w1=fe.getbbox(p1)[2]; w2=fc.getbbox(p2)[2]
x0=1578-w1-w2; base=fy+36
layer=Image.new('L',img.size,0); ld=ImageDraw.Draw(layer)
ld.text((x0,base),p1,font=fe,fill=255,anchor='ls'); ld.text((x0+w1,base),p2,font=fc,fill=255,anchor='ls')
outline=layer.filter(ImageFilter.MaxFilter(5))
white=Image.new('RGBA',img.size,(255,255,255,255)); img.paste(white,(0,0),outline)
grad=Image.new('RGBA',img.size)
gd=ImageDraw.Draw(grad)
top,bot=(110,190,250),(40,105,225)
for y in range(fy,fy+44):
    k=(y-fy)/44; gd.line([(0,y),(W,y)],fill=tuple(int(top[i]+(bot[i]-top[i])*k) for i in range(3))+(255,))
img.paste(grad,(0,0),layer)

img.convert('RGB').save(OUT)
print('saved',OUT,img.size)
