#!/usr/local/bin/python3
"""Import the second GPT green-screen decor pack (1536×1024).

Functional category icons on the top right are intentionally NOT imported.
"""
from __future__ import annotations
import json, math, sys
from pathlib import Path
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'web'/'assets'/'decor'
CROPS=[
 ('ribbon-navy-main','ribbons',(50,380,505,475)),
 ('ribbon-white-gold','ribbons',(55,505,455,570)),
 ('ribbon-white-leaves','ribbons',(20,625,550,710)),
 ('core-navy-crown','emblems',(20,835,400,985)),
 ('core-white-star','emblems',(380,855,720,970)),
 ('core-navy-loop','emblems',(720,855,1060,970)),
 ('title-flourish','flourishes',(20,30,500,195)),
 ('divider-starline','dividers',(50,550,455,595)),
 ('divider-dots','dividers',(540,550,1000,585)),
 ('divider-dash','dividers',(540,590,1000,625)),
 ('divider-diamond','dividers',(540,650,1000,685)),
 ('divider-wave','dividers',(540,745,1000,800)),
 ('corner-flourish-left','corners',(1050,480,1210,600)),
 ('corner-frame-right','corners',(1220,480,1390,600)),
 ('corner-curve-right','corners',(1400,480,1530,600)),
 ('corner-blue-left','corners',(1050,600,1210,720)),
 ('corner-curve2','corners',(1220,600,1390,720)),
 ('corner-laurel','corners',(1400,600,1530,720)),
 ('bullet-diamond-blue','bullets',(1080,390,1130,440)),
 ('bullet-diamond-gold','bullets',(1150,390,1200,440)),
 ('bullet-star','bullets',(1220,390,1270,440)),
 ('bullet-blue-star','bullets',(1290,390,1340,440)),
 ('bullet-dot','bullets',(1360,390,1410,440)),
 ('bullet-ring','bullets',(1430,390,1480,440)),
 ('tab-navy','ribbons',(25,742,145,805)),
 ('tab-white','ribbons',(160,742,280,805)),
 ('frame-gold','frames',(860,115,1000,300)),
 ('frame-blue','frames',(530,115,680,300)),
 ('frame-minimal','frames',(695,115,850,300)),
 ('flourish-swirl','flourishes',(1050,750,1210,850)),
 ('flourish-swoosh','flourishes',(1220,750,1530,900)),
]

def key_green(image):
    image=image.convert('RGBA'); px=image.load(); w,h=image.size
    for y in range(h):
        for x in range(w):
            r,g,b,a=px[x,y]
            if a==0: continue
            dist=math.sqrt(r*r+(g-255)**2+b*b)
            if dist<55: px[x,y]=(0,0,0,0); continue
            if g>max(r,b)+8:
                alpha=max(0,min(255,int(255-(g-max(r,b))*4)))
                px[x,y]=(r,max(r,b),b,min(a,alpha))
    return image

def trim(image,pad=3,threshold=8):
    a=image.getchannel('A').point(lambda v:255 if v>threshold else 0)
    bbox=a.getbbox()
    if not bbox: return image
    x0,y0,x1,y1=bbox
    return image.crop((max(0,x0-pad),max(0,y0-pad),min(image.width,x1+pad),min(image.height,y1+pad)))

def band(image):
    a=image.getchannel('A'); w,h=image.size
    rows=[y for y in range(h) if sum(1 for x in range(w) if a.getpixel((x,y))>35)>w*0.04]
    if not rows: return 0.0,1.0
    return min(rows)/h,(max(rows)-min(rows)+1)/h

def main():
    src=Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'data'/'decor-source'/'gpt-decor-green-v2.png'
    sheet=key_green(Image.open(src).convert('RGB'))
    items=[]
    for key,cat,box in CROPS:
        crop=trim(sheet.crop(box),3,8)
        path=OUT/cat/f'{key}.png'; path.parent.mkdir(parents=True,exist_ok=True); crop.save(path)
        item={'key':key,'category':cat,'file':f'/assets/decor/{cat}/{key}.png','w':crop.width,'h':crop.height}
        if key == 'core-navy-crown':
            # 只用深蓝铭牌本体做文字带，避免皇冠/麦穗把文字带拉高
            px = crop.load(); w, h = crop.size
            rows = []
            for y in range(h):
                navy = 0
                for x in range(w):
                    r, g, b, a = px[x, y]
                    if a > 80 and b > r + 20 and b > g + 10 and r < 90:
                        navy += 1
                if navy > w * 0.25:
                    rows.append(y)
            if rows:
                item['bandTop'] = round(min(rows) / h, 4)
                item['bandHeight'] = round((max(rows) - min(rows) + 1) / h, 4)
        if cat=='ribbons':
            bt,bh=band(crop); item['bandTop']=round(bt,4); item['bandHeight']=round(bh,4)
            cap=min(120,crop.width//3)
            for suffix,part in [('-left',crop.crop((0,0,cap,crop.height))),('-mid',crop.crop((cap,0,crop.width-cap,crop.height))),('-right',crop.crop((crop.width-cap,0,crop.width,crop.height)))]:
                p=OUT/cat/f'{key}{suffix}.png'; part.save(p)
                items.append({'key':f'{key}{suffix}','category':cat,'file':f'/assets/decor/{cat}/{key}{suffix}.png','w':part.width,'h':part.height,'segmentOf':key,'bandTop':item['bandTop'],'bandHeight':item['bandHeight']})
        items.append(item)
    (OUT/'decor-index.json').write_text(json.dumps({'items':items},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(items,ensure_ascii=False,indent=1))
    return 0
if __name__=='__main__': raise SystemExit(main())
