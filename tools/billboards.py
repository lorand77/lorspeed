"""
Draws the billboards for the other Lor games: assets/billboards/<design>.webp (docs/look.md, "Billboards").

    python3 tools/billboards.py [design ...]      e.g. chess-1; all 16 without a name

Each sign is an SVG drawing below (1200 x 600), photographed by the server's Python Playwright, then
aged: bleached, stained, with peeling paint or rust. Same result every time. Needs the fonts URW Gothic
and URW Bookman on this computer (Ubuntu has them: fonts-urw-base35); Barlow is the game's own.
"""
import base64
import functools
import io
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from scipy.ndimage import zoom

ROOT = Path(__file__).resolve().parent.parent
W, H = 1200, 600
BAR = 'Barlow Semi Condensed'
BOOK = 'URW Bookman'

def attributes(a): return ''.join(' %s="%s"' % (k.replace('_', '-'), v) for k, v in a.items())
def poly(points, **a): return '<polygon points="%s"%s/>' % (' '.join('%.1f,%.1f' % p for p in points), attributes(a))
def rect(x, y, w, h, **a): return f'<rect x="{x}" y="{y}" width="{w}" height="{h}"{attributes(a)}/>'
def circle(x, y, r, **a): return f'<circle cx="{x}" cy="{y}" r="{r}"{attributes(a)}/>'
def path(d, **a): return f'<path d="{d}"{attributes(a)}/>'
def group(transform, *parts): return f'<g transform="{transform}">{"".join(parts)}</g>'
def text(s, x, y, size, fill, font='URW Gothic', weight=600, anchor='middle', width=None, **a):
    fit = f' textLength="{width}" lengthAdjust="spacingAndGlyphs"' if width else ''
    return f'<text x="{x}" y="{y}" font-family="{font}" font-weight="{weight}" font-size="{size}" fill="{fill}" text-anchor="{anchor}"{fit}{attributes(a)}>{s}</text>'

# ---- shapes
def king(fill,edge,cross,hi):
    s=''.join(path(d) for d in ['M 117 58 L 139 58 L 141 67 L 115 67 Z','M 86 70 Q 128 60 170 70 L 154 106 L 102 106 Z','M 96 104 L 160 104 Q 164 104 164 108 L 164 112 Q 164 116 160 116 L 96 116 Q 92 116 92 112 L 92 108 Q 92 104 96 104 Z','M 108 115 C 108 142 100 166 88 183 L 168 183 C 156 166 148 142 148 115 Z','M 86 180 L 170 180 Q 175 180 175 185 L 175 187 Q 175 192 170 192 L 86 192 Q 81 192 81 187 L 81 185 Q 81 180 86 180 Z','M 72 210 C 72 199 82 191 94 191 L 162 191 C 174 191 184 199 184 210 Z','M 72 208 L 184 208 Q 190 208 190 214 L 190 216 Q 190 222 184 222 L 72 222 Q 66 222 66 216 L 66 214 Q 66 208 72 208 Z'])
    return f'<g fill="{fill}" stroke="{edge}" stroke-width="3" stroke-linejoin="round">{s}{path("M 120 24 L 133 24 L 133 47 L 147 47 L 147 59 L 120 59 Z",fill=cross)}</g>'+path('M 114 118 C 114 142 108 162 98 178 L 106 178 C 114 162 119 142 119 118 Z',fill=hi)+path('M 96 76 L 106 102 L 112 102 L 104 74 Z',fill=hi)
def rook(f,h): # 0..120 x 0..200, foot at y=200
    return poly([(22,0),(40,0),(40,14),(52,14),(52,0),(70,0),(70,14),(82,14),(82,0),(100,0),(100,40),(86,52),(92,160),(108,176),(112,200),(10,200),(14,176),(30,160),(36,52),(22,40)],fill=f)+poly([(82,14),(82,0),(100,0),(100,40),(86,52),(92,160),(108,176),(112,200),(86,200),(76,160),(74,52),(82,40)],fill=h)
def pawn(f,h):
    return circle(60,72,30,fill=f)+path('M34 100 L86 100 L80 112 C80 140 88 158 104 172 L108 200 L12 200 L16 172 C32 158 40 140 40 112 Z',fill=f)+path('M68 100 L86 100 L80 112 C80 140 88 158 104 172 L108 200 L82 200 C80 170 68 150 68 112 Z',fill=h)+path('M70 44 A30 30 0 0 1 70 100 A44 44 0 0 0 70 44 Z',fill=h)
def queen(f,h):
    return poly([(8,40),(34,74),(36,22),(56,66),(60,10),(64,66),(84,22),(86,74),(112,40),(94,110),(26,110)],fill=f)+path('M32 110 L88 110 C84 140 92 160 106 176 L110 200 L10 200 L14 176 C28 160 36 140 32 110Z',fill=f)+path('M72 110 L88 110 C84 140 92 160 106 176 L110 200 L84 200 C82 170 74 150 72 110Z',fill=h)+''.join(circle(x,y,7,fill=f) for x,y in[(8,38),(36,20),(60,8),(84,20),(112,38)])
def knight(f,e,line):
    return path('M58 172 C56 134 96 122 94 92 C80 102 66 106 54 116 C42 124 28 114 28 100 C28 88 44 72 50 60 C54 46 64 36 78 30 L80 8 L98 26 C136 30 158 66 156 116 C155 138 150 156 148 172 Z',fill=f,stroke=e,stroke_width=5,stroke_linejoin='round')+circle(76,56,6,fill=e)+circle(38,101,4,fill=e)+path('M104 34 C132 48 144 84 140 128 M100 48 C122 62 130 92 126 124',fill='none',stroke=line,stroke_width=6,stroke_linecap='round')+path('M44 174 L160 174 L166 200 L38 200 Z',fill=f,stroke=e,stroke_width=5,stroke_linejoin='round')
def hexp(x,y,r,sq=1,rot=0): return [(x+r*math.cos(math.radians(60*i+30+rot)),y+sq*r*math.sin(math.radians(60*i+30+rot))) for i in range(6)]
STAR1='105.1,70.3 93.3,54.1 128,22 162.7,54.1 150.9,70.3 177.7,89.7 189.5,73.5 230.7,96.6 210.9,139.5 191.9,133.3 181.7,164.9 200.7,171 191.5,217.4 144.6,211.8 144.6,191.8 111.4,191.8 111.4,211.8 64.5,217.4 55.3,171 74.3,164.9 64.1,133.3 45.1,139.5 25.3,96.6 66.5,73.5 78.3,89.7'
def star(f,e,w=5,shield=True):
    s=f'<polygon points="{STAR1}" fill="{f}" stroke="{e}" stroke-width="{w}" stroke-linejoin="round"/>'
    if shield: s+=circle(128,130,50,fill='#D7C493')+group('',path('M 100 98 L 156 98 L 156 127.7 C 156 150.8 142 159.4 128 164 C 114 159.4 100 150.8 100 127.7 Z',fill='#8B1E2D',stroke='#C8A24A',stroke_width=4),LL)
    return s
LL='<polygon points="113.2,106.9 130.6,106.9 130.6,109.4 126.2,110.3 126.2,144.1 138,144.1 142.3,136.1 144.8,136.1 142.9,149.1 113.2,149.1 113.2,146.6 118.2,145.7 118.2,110.3 113.2,109.4" fill="#C8A24A"/>'
def cube(x,y,s,top,left,right): # iso cube, (x,y) = top corner of its top face
    a,b=s*.866,s*.5
    return poly([(x,y),(x+a,y+b),(x,y+2*b),(x-a,y+b)],fill=top)+poly([(x-a,y+b),(x,y+2*b),(x,y+2*b+s),(x-a,y+b+s)],fill=left)+poly([(x+a,y+b),(x,y+2*b),(x,y+2*b+s),(x+a,y+b+s)],fill=right)
def grass(x,y,s): 
    a,b=s*.866,s*.5; o=cube(x,y,s,'#7fae45','#8a5b38','#6b432a')
    n=8; dl=[.32,.2,.38,.25,.34,.18,.3,.4]; dr=[.36,.22,.3,.4,.2,.34,.24,.3]
    l=[(x-a,y+b)]+[(x,y+2*b)]; 
    pl=[(x-a,y+b),(x,y+2*b)]; pr=[(x+a,y+b),(x,y+2*b)]
    for i in range(n-1,-1,-1):
        for k in (i+1,i): pl.append((x-a+a*k/n,y+b+b*k/n+dl[i]*s))
        for k in (i+1,i): pr.append((x+a-a*k/n,y+b+b*k/n+dr[i]*s))
    return o+poly(pl,fill='#5f8d33')+poly(pr,fill='#4a7227')
PIX={'L':['X..','X..','X..','X..','XXX'],'O':['XXX','X.X','X.X','X.X','XXX'],'R':['XXX','X.X','XX.','X.X','X.X'],'C':['XXX','X..','X..','X..','XXX'],'A':['XXX','X.X','XXX','X.X','X.X'],'F':['XXX','X..','XX.','X..','X..'],'T':['XXX','.X.','.X.','.X.','.X.']}
def pixels(word,x,y,s,f,sh):
    o='';
    for i,ch in enumerate(word):
        for r,row in enumerate(PIX[ch]):
            for c,v in enumerate(row):
                if v=='X': o+=rect(x+(i*4+c)*s+s*.28,y+r*s+s*.28,s+.5,s+.5,fill=sh)
    for i,ch in enumerate(word):
        for r,row in enumerate(PIX[ch]):
            for c,v in enumerate(row):
                if v=='X': o+=rect(x+(i*4+c)*s,y+r*s,s+.5,s+.5,fill=f)
    return o
def sky(cols,h=600): n=len(cols); return ''.join(rect(0,i*h/n,W,h/n+1,fill=c) for i,c in enumerate(cols))
def frame(c,w=16,i=18): return rect(i,i,W-2*i,H-2*i,fill='none',stroke=c,stroke_width=w)
SIGNS = {}
# ==== LorChess
def board(y0,y1,a,b,n=9,rows=6):
    o=rect(0,y0,W,y1-y0,fill=a); vx=600
    ys=[y0+(y1-y0)*(i/rows)**1.7 for i in range(rows+1)]
    X=lambda k,y: vx+(k-n)*(30+(y-y0)*1.05)
    for r in range(rows):
        for k in range(0,2*n):
            if (r+k)%2: o+=poly([(X(k,ys[r]),ys[r]),(X(k+1,ys[r]),ys[r]),(X(k+1,ys[r+1]),ys[r+1]),(X(k,ys[r+1]),ys[r+1])],fill=b)
    return o
SIGNS['chess-1']=sky(['#e9a23c','#efb452','#f3c46d','#f6d48b','#f8e0a8'],412)+circle(820,300,95,fill='#fbeec4')+group('translate(520 20) scale(1.95)',king('#a8472c','#a8472c','#a8472c','#7d2f20'))+group('translate(930 190) scale(1.1)',rook('#b9573a','#8c3a27'))+group('translate(425 250) scale(.8)',queen('#c56a48','#9a452f'))+group('translate(1085 285) scale(.62)',pawn('#c56a48','#9a452f'))+board(408,600,'#f1d9a4','#8c3a27')+text('LORCHESS',52,150,112,'#4a1d14',anchor='start',width=560)+text('Your move, partner.',56,212,46,'#4a1d14',font=BOOK,anchor='start',font_style='italic')
ck=''.join(rect(i*50,j*50+y,50,50,fill='#2B1D14') for y in(0,500) for j in range(2) for i in range(24) if (i+j)%2)
SIGNS['chess-2']=rect(0,0,W,H,fill='#F7EBD3')+ck+group('translate(5 105) scale(1.58)',king('#2B1D14','#F7EBD3','#E0A93B','#5A4334'))+text('LORCHESS',350,350,170,'#2B1D14',font=BAR,weight=700,anchor='start',width=800)+text('64 SQUARES. NO SPEED LIMIT.',354,430,58,'#a8472c',font=BAR,weight=600,anchor='start',width=792)
SIGNS['chess-3']=rect(0,0,W,H,fill='#2f5d50')+group('translate(20 45) scale(2.5)',knight('#f2e4c4','#20372f','#b98a4a'))+text('LORCHESS',800,230,128,'#f2e4c4',font=BOOK,width=640)+rect(490,270,620,8,fill='#d99a3a')+text('OPEN ALL KNIGHT',800,390,92,'#e8b04c',font=BOOK,width=620)+text('next to the rook, on the left',800,480,44,'#f2e4c4',font=BOOK,font_style='italic')
SIGNS['chess-4']=rect(0,0,W,H,fill='#24303a')+group('translate(300 300) rotate(45)',rect(-195,-195,390,390,rx=26,fill='#efb526',stroke='#1c1c1c',stroke_width=10))+group('translate(188 400) rotate(97.8) scale(1.15) translate(-190 -216)',king('#1c1c1c','#efb526','#1c1c1c','#1c1c1c'))+path('M165 405 L435 405',stroke='#1c1c1c',stroke_width=10)+text('CHECKMATE',850,210,118,'#efe6d2',font=BAR,weight=700,width=580)+text('AHEAD',850,335,118,'#efe6d2',font=BAR,weight=700)+rect(560,375,580,6,fill='#efb526')+text('LORCHESS',850,485,96,'#efb526',width=580)
# ==== LorConquest
def flag(x,y,h,c,g='#C8A24A',s=1): return rect(x-3*s,y-h,6*s,h,fill='#3b2a1c')+path(f'M{x+3*s} {y-h} q{30*s} {-14*s} {58*s} 2 t{52*s} 0 v{56*s} q{-26*s} {12*s} {-52*s} 0 t{-58*s} 0 Z',fill=c)+circle(x+56*s,y-h+28*s,12*s,fill=g)
def hills(): return path('M0 420 Q220 330 480 400 T1200 340 V600 H0Z',fill='#8aa06a')+path('M0 500 Q300 400 640 470 T1200 430 V600 H0Z',fill='#6d8752')
fort=f'<g transform="translate(560 205) scale(2.2 1.05)"><g transform="translate(0 26)"><polygon points="{STAR1}" fill="#7a5b3c" stroke="#7a5b3c" stroke-width="6"/></g><g transform="translate(0 13)"><polygon points="{STAR1}" fill="#a98858" stroke="#a98858" stroke-width="6"/></g>{star("#e6d3a5","#6b4a2e",4,False)}<polygon points="{STAR1}" transform="translate(128 130) scale(.62) translate(-128 -130)" fill="#93a869" stroke="#6b4a2e" stroke-width="4"/></g>'
hut=lambda x,y,w,h: rect(x,y,w,h,fill='#e9dcc0')+poly([(x-8,y),(x+w+8,y),(x+w-14,y-26),(x+14,y-26)],fill='#a5442f')
SIGNS['conquest-1']=sky(['#7fa6b5','#93b5bd','#a9c3c1','#c4d2c3','#e2dcc0'],470)+hills()+fort+hut(770,325,90,40)+hut(870,353,70,34)+hut(740,370,60,32)+flag(842,325,200,'#8B1E2D',s=1.35)+text('LORCONQUEST',50,150,104,'#3d1218',font=BOOK,anchor='start',width=700)+text('Europe, 1440.',54,225,52,'#3d1218',font=BOOK,anchor='start',font_style='italic')+text('Yours, if you hurry.',54,285,52,'#3d1218',font=BOOK,anchor='start',font_style='italic')
SIGNS['conquest-2']=rect(0,0,W,H,fill='#7d1b29')+frame('#C8A24A',8,24)+frame('#C8A24A',3,38)+group('translate(40 60) scale(1.85)',star('#EADBB8','#2A1E14'))+text('LOR',535,265,170,'#EADBB8',font=BOOK,anchor='start',width=330)+text('CONQUEST',535,410,140,'#EADBB8',font=BOOK,anchor='start',width=600)+text('118 countries. One winner.',540,495,48,'#d9b65c',font=BOOK,anchor='start',font_style='italic',width=590)
sword=lambda: poly([(-9,-210),(0,-235),(9,-210),(9,60),(-9,60)],fill='#cfd3cf',stroke='#30343a',stroke_width=4)+rect(-52,58,104,16,rx=6,fill='#c39a3e',stroke='#30343a',stroke_width=4)+rect(-8,74,16,58,fill='#5b3a22',stroke='#30343a',stroke_width=4)+circle(0,142,15,fill='#c39a3e',stroke='#30343a',stroke_width=4)
SIGNS['conquest-3']=rect(0,0,W,H,fill='#e2cf9f')+group('translate(245 330) rotate(42)',sword())+group('translate(245 330) rotate(-42)',sword())+group('translate(245 300) scale(2.7) translate(-128 -130)',path('M 100 98 L 156 98 L 156 127.7 C 156 150.8 142 159.4 128 164 C 114 159.4 100 150.8 100 127.7 Z',fill='#8B1E2D',stroke='#C8A24A',stroke_width=4),LL)+text('TOLL ROAD',810,190,120,'#5a1a20',font=BOOK,width=640)+text('Cars: 1 ducat',810,290,66,'#3a2a1a',font=BOOK)+text('Armies: 200 ducats',810,370,66,'#3a2a1a',font=BOOK)+rect(490,410,640,6,fill='#5a1a20')+text('LORCONQUEST',810,510,84,'#5a1a20',font=BOOK,width=640)
def struck(s,x,y,sz,w,ang): return text(s,x,y,sz,'#f2efe4',font=BAR,weight=600,width=w)+f'<line x1="{x-w/2-20}" y1="{y-sz*.34+ang}" x2="{x+w/2+20}" y2="{y-sz*.34-ang}" stroke="#d4452f" stroke-width="14" stroke-linecap="round"/>'
SIGNS['conquest-4']=rect(0,0,W,H,fill='#1f4a86')+rect(20,20,1160,560,rx=30,fill='none',stroke='#f2efe4',stroke_width=10)+text('WELCOME TO',600,115,60,'#f2efe4',font=BAR,weight=600,width=330)+struck('FRANCE',330,225,96,300,8)+struck('MILAN',850,225,96,250,-7)+struck('AUSTRIA',330,335,96,330,-9)+struck('VENICE',850,335,96,280,8)+text('(ask again tomorrow)',600,415,52,'#f2efe4',font=BOOK,font_style='italic')+rect(60,448,1080,4,fill='#f2efe4')+text('LORCONQUEST',600,545,92,'#f0c85a',font=BAR,weight=700,width=760)
# ==== LorCiv
def tiles(x0,y0,r,sq,rows,cols,pat,pal):
    o=''
    for j in range(rows):
        for i in range(cols):
            k=pat[j][i] if i<len(pat[j]) else ' '
            if k==' ': continue
            x=x0+(i+(j%2)/2)*r*1.732; y=y0+j*r*1.5*sq
            o+=poly([(a,b+16) for a,b in hexp(x,y,r-3,sq)],fill='#5d4630')+poly(hexp(x,y,r-3,sq),fill=pal[k])
            if k=='f': o+=''.join(poly([(x+d-15,y+e),(x+d+15,y+e),(x+d,y+e-44)],fill='#33553a') for d,e in((-26,2),(22,-2),(0,20)))
            if k=='m': o+=poly([(x-44,y+14),(x-8,y-54),(x+18,y+14)],fill='#8d7a68')+poly([(x-8,y-54),(x+18,y+14),(x,y+14)],fill='#6d5c4e')+poly([(x-6,y+18),(x+26,y-30),(x+50,y+18)],fill='#9d8a76')
            if k=='c': o+=''.join(rect(x+d,y-h+12,w,h,fill=c) for d,h,w,c in((-46,40,26,'#efe2c4'),(-18,76,30,'#f7ecd0'),(14,52,30,'#e3d2ae')))+poly([(x-22,y-64),(x+16,y-64),(x-3,y-92)],fill='#b5432f')+poly([(x-50,y-28),(x-16,y-28),(x-33,y-46)],fill='#b5432f')+poly([(x+10,y-40),(x+48,y-40),(x+29,y-60)],fill='#b5432f')
            if k=='w': o+=path(f'M{x-34} {y} q9 -9 18 0 t18 0 t18 0 M{x-14} {y+18} q9 -9 18 0 t18 0',fill='none',stroke='#cfe3e2',stroke_width=5)
    return o
pal={'g':'#93a955','f':'#6f8f4a','d':'#dcb765','m':'#c2a271','w':'#4f8f9d','c':'#a9b862'}
SIGNS['civ-1']=sky(['#f0c9a0','#f3d3ac','#f6deba','#f8e7ca'],600)+circle(1010,130,62,fill='#e07a43')+tiles(95,300,96,.62,4,8,['      ff','  dgcmgf','wddggfg','wwwdggmw'],pal)+text('LORCIV',55,165,150,'#8a2f1f',anchor='start',width=560)+text('From mud hut to empire.',58,235,50,'#5d3220',font=BOOK,anchor='start',font_style='italic')
def hexletters():
    o='';cols=['#c9512f','#e0a336','#5f8f57','#2f7d86','#c9512f','#e0a336']
    for i,ch in enumerate('LORCIV'):
        x=128+i*189; y=250+(24 if i%2 else -24)
        o+=poly(hexp(x,y,108,1),fill=cols[i],stroke='#f4e6c8',stroke_width=9)+text(ch,x,y+48,138,'#f8efd9',font=BAR,weight=700)
    return o
SIGNS['civ-2']=rect(0,0,W,H,fill='#1e4a54')+hexletters()+text('JUST ONE MORE TURN',600,520,88,'#f4e6c8',font=BAR,weight=700,width=980)
def wheel(x,y,r): return circle(x,y,r,fill='#a8a195',stroke='#4b443b',stroke_width=9)+circle(x,y,r*.8,fill='none',stroke='#847c70',stroke_width=5)+circle(x,y,r*.2,fill='#4b443b')+path(f'M{x-r*.75} {y-r*.3} l40 22 l-8 34 M{x+r*.4} {y+r*.72} l10 -44 l34 -10 M{x+r*.3} {y-r*.8} l-18 30',fill='none',stroke='#6d655a',stroke_width=6)
SIGNS['civ-3']=rect(0,0,W,H,fill='#d8a54e')+wheel(245,300,185)+text('TYRES!',800,215,170,'#5a2a18',font=BOOK,width=560)+text('Hand-carved since 4000 BC',800,300,50,'#5a2a18',font=BOOK,font_style='italic',width=600)+poly(hexp(800,440,1,1),fill='none')+rect(500,350,600,170,rx=14,fill='#5a2a18')+text('LORCIV',800,488,140,'#f3dca6',font=BOOK,width=520)
def bend(): return path('M255 520 C255 420 380 420 380 340 C380 250 215 270 215 190 C215 140 250 118 300 118',fill='none',stroke='#1c1c1c',stroke_width=34)+poly([(296,70),(296,166),(372,118)],fill='#1c1c1c')
SIGNS['civ-4']=rect(0,0,W,H,fill='#efb526')+rect(18,18,1164,564,rx=34,fill='none',stroke='#1c1c1c',stroke_width=12)+bend()+text('JUST ONE',790,190,130,'#1c1c1c',font=BAR,weight=700,width=620)+text('MORE TURN',790,325,130,'#1c1c1c',font=BAR,weight=700,width=620)+rect(480,380,620,130,rx=12,fill='#1c1c1c')+text('LORCIV',790,482,104,'#efb526',font=BAR,weight=700,width=420)
# ==== LorCraft
# LorCraft's own pixels (assets/source/billboards/lorcraft-blocks.png: 16 x 16 each, in this order, made by its
# src/render/textures.ts), lit like its block icons (its src/ui/icons.ts: top 1.06, left 0.82, right 0.64).
BLOCKS = ['grass_top', 'grass_side', 'dirt', 'water', 'oak_leaves', 'oak_log']
@functools.cache
def pixels_of(name, light):
    n = BLOCKS.index(name) * 16
    a = np.asarray(Image.open(ROOT / 'assets/source/billboards/lorcraft-blocks.png').convert('RGBA')).astype(float)[:, n:n + 16].copy()
    holes = a[..., 3] < 128  # between the leaves: their own colour, dark
    if holes.any(): a[holes, :3] = a[~holes, :3].mean(0) * 0.55
    a[..., 3] = 255
    a[..., :3] = np.clip(a[..., :3] * light, 0, 255)
    f = io.BytesIO()
    Image.fromarray(a.astype('uint8'), 'RGBA').save(f, 'PNG')
    return 'data:image/png;base64,' + base64.b64encode(f.getvalue()).decode()
def face(name, light, matrix):
    return f'<image href="{pixels_of(name, light)}" width="16.12" height="16.12" preserveAspectRatio="none" style="image-rendering:pixelated" transform="matrix({" ".join("%.4f" % v for v in matrix)})"/>'
def block(x,y,s,top,side):
    a,b=s*.866/16,s*.5/16; q=s/16
    return face(top,1.06,(a,b,-a,b,x,y))+face(side,.82,(a,b,0,q,x-16*a,y+16*b))+face(side,.64,(a,-b,0,q,x,y+32*b))
def grass(x,y,s): return block(x,y,s,'grass_top','grass_side')
def blockland():
    o='';s=60;a=s*.866;b=s*.5
    hgt=[[3,3,2,2,1,1,1],[3,2,2,1,1,1,0],[2,2,1,1,1,0,0],[2,1,1,1,0,0,0],[1,1,1,0,0,0,-1]]
    for d in range(12):
        for i in range(5):
            j=d-i
            if 0<=j<7:
                h=hgt[i][j]; x=850+(j-i)*a; y=250+(i+j)*b-h*s
                if h==-1 or (i>=3 and j>=5): o+=block(x,y+16,s,'water','water'); continue
                if h>=1: o+=block(x,y+s,s,'dirt','dirt')
                o+=grass(x,y,s)
                if (i,j) in((0,2),(1,5),(3,1)):
                    for q in(1,2): o+=block(x,y-q*s*.62+s*.12,s*.62,'oak_log','oak_log')
                    o+=block(x,y-3.0*s,s*1.25,'oak_leaves','oak_leaves')
    return o
def strip(): return ''.join(f'<image href="{pixels_of("grass_side", 0.8)}" x="{i*160-40}" y="455" width="160.5" height="160" style="image-rendering:pixelated"/>' for i in range(8))
SIGNS['craft-1']=sky(['#7db4cf','#92c0d2','#a9ccd3','#c3d8d1','#dfe3cc'],600)+rect(1040,50,100,100,fill='#f6d36b')+blockland()+pixels('LORCRAFT',50,80,17,'#fff6df','#3b4a33')+text('Dig in.',52,262,84,'#3b4a33',font=BOOK,anchor='start',font_style='italic')
SIGNS['craft-2']=rect(0,0,W,H,fill='#2f5a7a')+strip()+grass(205,75,185)+pixels('LORCRAFT',410,130,24,'#fbf3da','#1c3548')+text('ONE BLOCK AT A TIME',785,350,56,'#fbf3da',font=BAR,weight=700,width=740)
def pick(): return rect(-13,-150,26,370,rx=8,fill='#8a5a33',stroke='#33261b',stroke_width=5)+path('M-190 -78 Q0 -230 190 -78 Q100 -128 26 -128 L26 -108 L-26 -108 L-26 -128 Q-100 -128 -190 -78Z',fill='#8f979b',stroke='#33261b',stroke_width=6,stroke_linejoin='round')
SIGNS['craft-3']=rect(0,0,W,H,fill='#c9b48a')+group('translate(235 300) rotate(32) scale(1.1)',pick())+text('MIND THE HOLE',800,200,110,'#3a2c1c',font=BOOK,width=640)+text('(you dug it)',800,285,60,'#7a3a20',font=BOOK,font_style='italic')+pixels('LORCRAFT',490,365,20,'#3f6f35','#e8d9b4')
def bricks(): # a board made of blocks, some missing (the hole is see-through)
    miss={(10,0),(11,0),(11,1),(11,2),(10,1),(9,0),(11,3),(0,5),(1,5),(0,4),(11,5),(8,0),(10,5)}
    o=''
    for i in range(12):
        for j in range(6):
            if (i,j) in miss: continue
            c=['#d98b3a','#d28434','#df9343','#cf7f31'][(i*7+j*3)%4]
            o+=rect(i*100,j*100,100.5,100.5,fill=c)+path(f'M{i*100} {j*100+100} V{j*100} H{i*100+100}',fill='none',stroke='#efb271',stroke_width=5)+path(f'M{i*100+100} {j*100} V{j*100+100} H{i*100}',fill='none',stroke='#a8611f',stroke_width=5)
    return o
SIGNS['craft-4']=bricks()+text('STILL',55,170,150,'#2c1c10',font=BAR,weight=700,anchor='start',width=360)+text('BUILDING',55,320,150,'#2c1c10',font=BAR,weight=700,anchor='start',width=640)+pixels('LORCRAFT',230,380,24,'#fff3d8','#5c3412')
WOOD={'chess-3','conquest-3','civ-3','craft-3'}; ROAD={'chess-4','conquest-4','civ-4'}
def noise(seed,scale,oct=4,sx=1,sy=1):
    r=np.random.default_rng(seed); o=np.zeros((H,W)); amp=1;tot=0
    for k in range(oct):
        nx=max(2,int(W/scale*2**k*sx));ny=max(2,int(H/scale*2**k*sy)); g=r.random((ny+2,nx+2))
        z=zoom(g,(H/(ny+1)+.02,W/(nx+1)+.02),order=1)[:H,:W]; z=np.pad(z,((0,H-z.shape[0]),(0,W-z.shape[1])),mode='edge'); o+=z*amp; tot+=amp; amp*=.55
    return o/tot
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def aged(name,im,seed):
    a=np.asarray(im.convert('RGBA')).astype(float)/255; c=a[...,:3]; al=a[...,3]
    grey=c.mean(2,keepdims=True); c=grey+(c-grey)*.86; c=c*.93+.045     # bleached
    big=noise(seed,320)[...,None]; c=c*(.86+.26*big)
    yy,xx=np.mgrid[0:H,0:W]
    if name in WOOD:
        n=6; ph=H/n; k=(yy//ph).astype(int); r=np.random.default_rng(seed); tone=r.uniform(.86,1.08,n+1)[np.minimum(k,n)][...,None]
        g=noise(seed+1,70,4,.12,3)[...,None]; c=c*tone*(.8+.4*g)
        d=np.minimum(yy%ph,ph-yy%ph); gap=ss(4.5,1.5,d)[...,None]; c=c*(1-gap)+np.array([.12,.08,.05])*gap
        worn=ss(.63,.70,noise(seed+2,150,5,.35,2.2))[...,None]; wood=np.array([.55,.44,.33])*(.7+.6*g); c=c*(1-worn*.85)+wood*worn*.85
    else:
        for x in range(200,W,200): # paper or tin panels
            d=np.abs(xx-x); s=ss(2.5,.5,d)[...,None]; c=c*(1-.45*s)
        edge=np.minimum(np.minimum(xx,W-xx),np.minimum(yy,H-yy)); inner=ss(30,130,edge)*.085; chips=ss(.665,.69,noise(seed+3,110,6)-inner); chips=np.maximum(chips,ss(.60,.63,noise(seed+4,60,5))*ss(60,8,edge))[...,None]
        rust=np.array([.46,.25,.14])*(.6+.8*noise(seed+5,25,3)[...,None]) if name in ROAD or name.endswith('2') else np.array([.78,.73,.62])*(.8+.4*big)
        c=c*(1-chips)+rust*chips
        st=noise(seed+6,40,3,2.2,.12); run=ss(.6,.78,st)*ss(0,1,1-yy/H*.8); c=c*(1-.3*run[...,None])+np.array([.36,.2,.1])*.3*run[...,None]
        for bx in list(range(30,W,190)):
            for by in(26,H-26): 
                r=np.hypot(xx-bx,yy-by); b=ss(7,5,r)[...,None]; c=c*(1-b)+np.array([.25,.22,.2])*b
    c=c*(.97+.06*np.random.default_rng(seed+9).random((H,W,1)))
    return Image.fromarray((np.clip(np.dstack([c,al]),0,1)*255).astype('uint8'),'RGBA')

def main():
    wanted = sys.argv[1:] or list(SIGNS)
    fonts = ''.join("@font-face{font-family:'%s';font-weight:%d;src:url(data:font/woff2;base64,%s)}" % (BAR, w, base64.b64encode((ROOT / f'assets/fonts/barlow-semi-condensed-{w}.woff2').read_bytes()).decode()) for w in (600, 700))
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={'width': W, 'height': H})
        for name in wanted:
            page.set_content(f'<style>{fonts}body{{margin:0;background:transparent}}</style><svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">{SIGNS[name]}</svg>')
            page.evaluate('document.fonts.ready')
            page.wait_for_timeout(60)
            clean = Image.open(io.BytesIO(page.screenshot(omit_background=True)))
            out = ROOT / f'assets/billboards/{name}.webp'
            aged(name, clean, sum(map(ord, name)) * 7).resize((1024, 512), Image.LANCZOS).save(out, quality=82, method=6)
            print(out.relative_to(ROOT), f'{out.stat().st_size / 1000:.0f} kB')
        browser.close()


if __name__ == '__main__':
    main()
