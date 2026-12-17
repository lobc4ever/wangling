import { Node, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import { WIDTH, HEIGHT } from '../game/field.ts';
import type { ScreenPoint } from '../game/field.ts';
import type { Painting } from '../game/overlay.ts';
import type { Box } from '../game/controls.ts';

// One persistent surface and one quad per camera. Never rebuild UI geometry on a combat frame.
export class CanvasPainting implements Painting {
  readonly worldVfx = true;
  readonly worldSkills = true;
  readonly node: Node;
  private readonly canvas = document.createElement('canvas');
  private readonly pen: CanvasRenderingContext2D;
  private readonly texture = new Texture2D();
  private readonly frame = new SpriteFrame();
  constructor(root: Node, density: number) {
    this.canvas.width=WIDTH*density;
    this.canvas.height=HEIGHT*density;
    this.pen=this.canvas.getContext('2d')!;
    this.pen.scale(density,density);
    this.pen.lineJoin='round';
    this.pen.lineCap='round';
    this.pen.textBaseline='middle';
    this.texture.reset({width:this.canvas.width,height:this.canvas.height,mipmapLevel:1});
    this.frame.texture=this.texture;
    this.node=new Node('画卷');
    this.node.layer=root.layer;
    root.addChild(this.node);
    const sprite=this.node.addComponent(Sprite);
    sprite.sizeMode=Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame=this.frame;
    this.node.getComponent(UITransform)!.setContentSize(WIDTH,HEIGHT);
  }
  begin() { this.pen.clearRect(0,0,WIDTH,HEIGHT); }
  end() { this.texture.uploadData(this.canvas); }
  rect(box: Box, fill: string, r=0) {
    const p=this.pen;
    p.fillStyle=fill;
    const {x,y,w,h}=box;
    if (!r || w<=0 || h<=0) { p.fillRect(x,y,w,h); return; }
    r=Math.min(r,w/2,h/2);
    p.beginPath();
    p.moveTo(x+r,y);
    p.arcTo(x+w,y,x+w,y+h,r);
    p.arcTo(x+w,y+h,x,y+h,r);
    p.arcTo(x,y+h,x,y,r);
    p.arcTo(x,y,x+w,y,r);
    p.fill();
  }
  private trace(points: ScreenPoint[]) {
    const p=this.pen;
    p.beginPath();
    if (!points.length) return;
    p.moveTo(points[0].x,points[0].y);
    for (let i=1;i<points.length;i++) p.lineTo(points[i].x,points[i].y);
  }
  path(points: ScreenPoint[], stroke: string, width: number, close=false) {
    this.trace(points);
    const p=this.pen;
    if(close) p.closePath();
    p.strokeStyle=stroke;
    p.lineWidth=width;
    p.stroke();
  }
  polygon(points: ScreenPoint[], fill: string) {
    this.trace(points);
    this.pen.fillStyle=fill;
    this.pen.fill();
  }
  text(value: string, x: number, y: number, size: number, ink: string, align: CanvasTextAlign='left') {
    const p=this.pen;
    p.font=size+'px sans-serif';
    p.fillStyle=ink;
    p.textAlign=align;
    p.fillText(value,x,y);
  }
  destroy() {
    this.frame.destroy();
    this.texture.destroy();
    this.canvas.width=this.canvas.height=1;
  }
}
