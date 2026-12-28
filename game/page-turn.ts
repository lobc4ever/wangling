import type { Journey } from './journey.ts';
import type { Painting } from './overlay.ts';
import { draftState, drawDraft, drawRecord, resultState } from './ink-pages.ts';
import type { Motion } from './ink-pages.ts';
import { clamp } from './field.ts';
import { prepareSheet, screen } from './paper.ts';

export const FADE_IN = 460, FADE_OUT = 320, STAMP_HOLD = 420;
type Action = Parameters<Journey['action']>[0];
type Exit = {
  paint:(p:Painting,ms:number)=>void;
  hold:number;
  age:number;
  token:object;
};

// Composite the finished page once. Fading its individual ink strokes would
// expose the paper through the text and leave the illustration fully opaque.
function fade(p:Painting,value:number) {
  const ctx=p.pen;
  if (!ctx || value>=1) return;
  const t=clamp(value,0,1);
  ctx.save();
  ctx.globalCompositeOperation='destination-in';
  ctx.globalAlpha=t*t*(3-2*t);
  ctx.fillStyle='#000000';
  ctx.fillRect(screen.x,screen.y,screen.w,screen.h);
  ctx.restore();
}

export class PageTurn {
  private token?:object;
  private selected=-1;
  private motion:Motion={age:0,changed:0};
  private exit?:Exit;
  private reward?:Exit;
  private draft?:ReturnType<typeof draftState>;
  private record?:ReturnType<typeof resultState>;
  private systemReduced=false;
  private readonly j:Journey;
  constructor(j:Journey) {
    this.j=j;
    prepareSheet();
  }
  private get reduced() {
    return this.systemReduced || this.j.run.reducedEffects || this.j.run.ink==='off';
  }
  private get current() {
    const j=this.j;
    return j.screen==='play' ? j.run.summary ?? j.run.offer ?? undefined : undefined;
  }
  get locked() { return !!this.exit || !!this.reward && this.current!==this.reward.token; }

  private snapshot(key:Action):Exit|undefined {
    const token=this.current;
    if (!token || this.reduced) return;
    const j=this.j;
    if (j.run.summary) {
      const state=resultState(j);
      return {token,age:0,hold:0,paint:p=>drawRecord(p,state,1000)};
    }
    const state=draftState(j.run);
    const all=key==='video', stamp=all || key==='primary';
    const video=j.videoAvailable?'ready':'off';
    return {token,age:0,hold:stamp?STAMP_HOLD:0,paint:(p,ms)=>drawDraft(p,state,
      {age:1000,changed:1000,stamp:stamp?ms:undefined,all},video)};
  }

  dispatch(key:Action) {
    if (this.locked) return;
    const frame=this.snapshot(key);
    this.j.action(key);
    if (frame && this.current!==frame.token) {
      this.reward=undefined;
      this.exit=frame;
    } else if (key==='video' && this.j.pending) this.reward=frame;
  }

  // Called ahead of both the battle clock and Creator's stage swap. A new
  // stage can be saved immediately, but cannot consume time behind a fade.
  advance(ms:number,systemReduced=false) {
    this.systemReduced=systemReduced;
    if (this.reward && !this.j.pending) {
      if (this.current!==this.reward.token) this.exit=this.reward;
      this.reward=undefined;
    }
    if (this.exit) {
      this.exit.age+=ms;
      if (!this.reduced && this.exit.age<this.exit.hold+FADE_OUT) return true;
      this.exit=undefined;
    }
    this.sync();
    this.motion.age+=ms;
    this.motion.changed+=ms;
    return false;
  }
  private sync() {
    if (this.token!==this.current) {
      this.token=this.current;
      this.record=this.token && this.j.run.summary ? resultState(this.j) : undefined;
      this.draft=this.token && !this.record ? draftState(this.j.run) : undefined;
      this.motion={age:0,changed:120};
      this.selected=this.j.run.selected;
    }
    if (this.selected!==this.j.run.selected) {
      this.selected=this.j.run.selected;
      if (this.draft) this.draft.selected=this.selected;
      this.motion.changed=0;
    }
  }
  background() {
    this.exit=undefined;
    this.reward=undefined;
  }
  draw(p:Painting) {
    if (this.exit) {
      const {age,hold,paint}=this.exit;
      paint(p,age);
      fade(p,1-(age-hold)/FADE_OUT);
      return true;
    }
    this.sync();
    if (!this.token) return false;
    const j=this.j;
    const motion=this.reduced ? {age:1000,changed:1000} : this.motion;
    if (this.record) drawRecord(p,this.record,motion.age);
    else drawDraft(p,this.draft!,motion,j.pending?'waiting':j.videoAvailable?'ready':'off');
    fade(p,motion.age/FADE_IN);
    return true;
  }
}
