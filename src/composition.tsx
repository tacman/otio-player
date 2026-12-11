/** OTIO playback composition (Remotion). The browser player and the MP4 renderer both mount this. */
import {fadeLevel} from './fade';
import {type Cue, cueAt, subtitleAt, subtitleChunks} from './subtitles';
import {type Clipping, cameraAt, marked, pullAt, pullQuote, transform} from './clipping';
import {type CountyPopulation, type MapSpec, PALETTE, count, dotsFor, labelSide, largest, mostDots, project, radius, series, timing, valueAt, yearAt} from './map';
import type {Topology} from 'topojson-specification';
import React, {useEffect, useMemo, useState} from 'react';
import {AbsoluteFill, Easing, Img, Sequence, continueRender, delayRender, interpolate, Html5Audio as Audio, Html5Video as Video, useCurrentFrame, useVideoConfig} from 'remotion';

export type PlaybackClip = {
  id: string; assetId: string; name: string; kind: 'image' | 'audio' | 'video'; url: string;
  startFrame: number; durationFrames: number; sourceStartSeconds: number; layer: number;
  gain: number; muted: boolean; layout: 'editorial' | 'lower-third' | 'title' | 'credits' | 'chat' | 'clipping' | 'map'; caption: string; eyebrow: string; credit: string;
  /** A drawing made after this picture: the clip opens on the picture, then dissolves to the drawing. */
  drawn?: string | null;
  chat?: {previous?: {speaker: string; text: string}; outgoing?: boolean; time?: string};
  /** For the `clipping` layout: headline and quote boxes on the image, timed to the narration. */
  clipping?: Clipping | null;
  /** For the `map` layout: counties, the census years to step through, and where the shapes and counts are. */
  map?: MapSpec | null;
  /** For the `credits` layout: the roll in sections; without it the caption's text sections are shown. */
  roll?: CreditSection[] | null;
  /** Closed captions timed in seconds of the clip; without them the caption is split evenly over the clip. */
  cues?: Cue[] | null;
  fadeInFrames?: number; fadeOutFrames?: number;
  motion: {fromScale: number; toScale: number; fromX: number; toX: number; fromY: number; toY: number};
};
export type CreditSection = {
  heading: string;
  groups?: {name?: string; items: {when?: string; title?: string; by?: string}[]}[];
  lines?: string[];
};
export type Playback = {version: number; title: string; fps: number; width: number; height: number; durationFrames: number; fadeInFrames?: number; fadeOutFrames?: number; clips: PlaybackClip[]};
export type CompositionProps = {projection: Playback; motion: boolean; captions: boolean};

const EASE = Easing.bezier(0.65, 0, 0.35, 1);

/** The subtitle at `t` seconds into the clip (or `progress` 0–1 through it when the clip has no timed cues). */
function subtitle(clip: PlaybackClip, t: number, progress: number): string {
  return clip.cues?.length ? cueAt(clip.cues, t) : subtitleAt(subtitleChunks(clip.caption), progress);
}

/** A speaker's credit, " | " between lines: who, when, and an _italic_ note ("_simulated voice_"). */
function Attribution({text}: {text: string}) {
  return <div style={{marginTop: 22}}>{text.split(/\s*\|\s*/).map((line, i) => {
    const note = /^_(.+)_$/.exec(line);
    return note
      ? <div key={i} style={{fontSize: 16, fontStyle: 'italic', color: '#cfc6b8', marginTop: 6}}>{note[1]}</div>
      : <div key={i} style={{fontSize: i === 0 ? 17 : 15, letterSpacing: 1.5, textTransform: 'uppercase', color: i === 0 ? '#d9b071' : '#e5dfd5', marginTop: i === 0 ? 0 : 6}}>{line}</div>;
  })}</div>;
}
/** 0→1→0 envelope: in over [start, start+len], out over [end-len, end] (frames, clip-relative). */
function wipe(frame: number, start: number, end: number, len = 20): number {
  if (end - start <= 2 * len) return frame >= start && frame < end ? 1 : 0;
  return interpolate(frame, [start, start + len, end - len, end], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: EASE});
}
/** A left-to-right crop reveal, the way broadcast lower thirds wipe on and off. */
const reveal = (amount: number): React.CSSProperties => ({clipPath: `inset(0 ${(1 - amount) * 100}% 0 0)`});

const HEADING: React.CSSProperties = {fontSize:16,letterSpacing:4,textTransform:'uppercase',color:'#d9b071',marginBottom:22};

/** The credit roll's measure: a margin column for section names, a reading column for the credits themselves. */
const ROLL = {left: 300, width: 660, gutter: 48};
const SMALL_CAPS: React.CSSProperties = {fontSize:14,letterSpacing:3.5,textTransform:'uppercase'};

/**
 * One section of the rolling credits, set like a book's colophon rather than a stack of centred lines: the
 * section name sits in a narrow margin column in gold small caps, the credits read down a left-aligned column.
 * A maker is a name in the serif with the years after it in small grey figures; a dated source is a date column
 * and the headline; a group (a collection) gets a quiet small-caps label above its names.
 */
function CreditRollSection({section}: {section: CreditSection}) {
  return <div style={{display:'grid',gridTemplateColumns:`${ROLL.left - ROLL.gutter}px ${ROLL.width}px`,columnGap:ROLL.gutter,marginBottom:72,textAlign:'left'}}>
    <div style={{...SMALL_CAPS,color:'#d9b071',textAlign:'right',paddingTop:8,lineHeight:1.5}}>{section.heading}</div>
    <div>
      {(section.groups ?? []).map((group, i) => <div key={i} style={{marginBottom:28}}>
        {group.name && <div style={{...SMALL_CAPS,fontSize:12.5,color:'#9c9282',margin:'6px 0 10px'}}>{group.name}</div>}
        {group.items.map((item, j) => item.by
          ? <div key={j} style={{fontFamily:'Georgia, serif',fontSize:25,lineHeight:1.5,color:'#fffaf1'}}>
              {item.by}{item.when && <span style={{fontFamily:'system-ui, sans-serif',fontSize:15,color:'#9c9282',marginLeft:14,fontVariantNumeric:'tabular-nums'}}>{item.when}</span>}
            </div>
          : <div key={j} style={{display:'grid',gridTemplateColumns:'128px 1fr',columnGap:20,fontSize:19,lineHeight:1.45,marginBottom:7}}>
              <div style={{color:'#9c9282',fontVariantNumeric:'tabular-nums',fontSize:15,paddingTop:3}}>{item.when}</div>
              <div style={{fontFamily:'Georgia, serif',color:'#e9e2d6'}}>{item.title}</div>
            </div>)}
      </div>)}
      {(section.lines ?? []).map((line, i) => <div key={i} style={{fontFamily:'Georgia, serif',fontSize:20,lineHeight:1.5,color:'#e9e2d6',marginBottom:12}}>{line}</div>)}
    </div>
  </div>;
}

function Visual({clip, fps, motion, captions, level}: {clip: PlaybackClip; fps: number; motion: boolean; captions: boolean; level: number}) {
  const frame = useCurrentFrame();
  const progress = Math.min(1, Math.max(0, frame / Math.max(1, clip.durationFrames - 1)));
  const scale = motion ? interpolate(progress, [0, 1], [clip.motion.fromScale, clip.motion.toScale]) : 1;
  const x = motion ? interpolate(progress, [0, 1], [clip.motion.fromX, clip.motion.toX]) : 50;
  const y = motion ? interpolate(progress, [0, 1], [clip.motion.fromY, clip.motion.toY]) : 50;
  // Clip-relative fades: an upper layer fading in over the clip below reads as a crossfade.
  const opacity = fadeLevel(frame, clip.durationFrames, clip.fadeInFrames ?? 0, clip.fadeOutFrames ?? 0);
  const lower = clip.layout === 'lower-third';
  const title = clip.layout === 'title';
  const credits = clip.layout === 'credits';
  // A lower third identifies the scene, then gets out of the way (about five seconds).
  const lowerHold = Math.min(clip.durationFrames, Math.round(fps * 5.5));
  const lowerIn = (delay: number) => wipe(frame, 8 + delay, lowerHold - delay);
  const lowerOn = lower && frame < lowerHold;
  // Title card: each element rises in after `seconds`; all clear 1.6s before the clip ends. A card shorter than
  // five seconds (a trailer card) runs the same choreography proportionally faster, so it is still seen.
  const pace = Math.min(1, clip.durationFrames / (5 * fps));
  const titleIn = (seconds: number) => wipe(frame, Math.round(seconds * fps * pace), clip.durationFrames - Math.round(1.6 * fps * pace), Math.max(1, Math.round(0.7 * fps * pace)));
  const imageStyle: React.CSSProperties = {width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${x}% ${y}%`, transform: `scale(${scale})`, transformOrigin: `${x}% ${y}%`};
  // A picture with a drawing made after it opens on the picture as printed, then dissolves to the drawing, under
  // the same camera move; the credit line turns from "source:" to "drawing after" halfway through.
  const drawnAt = Math.min(DRAWN_AT_SECONDS, (clip.durationFrames / fps) * 0.3) * fps;
  const drawnLevel = clip.drawn && clip.kind === 'image'
    ? interpolate(frame, [drawnAt, drawnAt + DRAWN_FADE_SECONDS * fps], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
    : 0;
  if (clip.layout === 'clipping' && clip.clipping && clip.kind === 'image') {
    return <ClippingVisual clip={clip} clipping={clip.clipping} fps={fps} captions={captions} opacity={opacity} progress={progress}/>;
  }
  if (clip.layout === 'map' && clip.map) {
    return <MapVisual clip={clip} spec={clip.map} fps={fps} captions={captions} opacity={opacity} progress={progress}/>;
  }
  if (clip.layout === 'chat') {
    const outgoing=clip.chat?.outgoing ?? false;
    const previous=clip.chat?.previous;
    const enter=interpolate(frame,[0,12],[0,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp'});
    const senderColor=clip.name.startsWith('Elizabeth')?'#cf286b':'#a36a20';
    return <AbsoluteFill style={{background:'#142e2d',alignItems:'center',justifyContent:'center',fontFamily:'Arial, sans-serif'}}>
      <div data-otio-chat style={{width:1120,height:650,borderRadius:22,overflow:'hidden',boxShadow:'0 18px 65px #0008',border:'2px solid #47706b',display:'flex',flexDirection:'column'}}>
        <div style={{height:88,flexShrink:0,background:'#075e54',color:'white',display:'flex',alignItems:'center',padding:'0 28px',gap:18}}>
          <div style={{width:52,height:52,borderRadius:'50%',background:'#d0e7d3',color:'#075e54',display:'grid',placeItems:'center',fontSize:28,fontWeight:700}}>S</div>
          <div><div style={{fontSize:29,fontWeight:600}}>Sibs</div><div style={{fontSize:16,opacity:.8,marginTop:6}}>Elizabeth, Kathleen, Michael · Family group</div></div>
          <div style={{marginLeft:'auto',fontSize:19,opacity:.85}}>WhatsApp</div><div style={{fontSize:30,marginLeft:18}}>⋮</div>
        </div>
        <div style={{flex:1,position:'relative',overflow:'hidden',backgroundColor:'#eee8df',backgroundImage:'radial-gradient(#b7b4a433 1.5px, transparent 1.5px)',backgroundSize:'22px 22px',padding:'18px 38px',display:'flex',flexDirection:'column',gap:15}}>
          <div style={{alignSelf:'center',background:'#fff9',color:'#53615c',borderRadius:8,padding:'7px 16px',fontSize:15}}>The conversation that inspired the film</div>
          {previous && <div style={{alignSelf:'flex-start',maxWidth:840,background:'#fffffff0',padding:'12px 20px',borderRadius:'0 13px 13px 13px',boxShadow:'0 1px 2px #0002',fontSize:20,color:'#59615c'}}>
            <div style={{fontSize:17,fontWeight:700,color:previous.speaker.startsWith('Elizabeth')?'#cf286b':'#a36a20',marginBottom:7}}>{previous.speaker}</div>
            {previous.text.length>135?previous.text.slice(0,132)+'…':previous.text}
          </div>}
          <div style={{alignSelf:outgoing?'flex-end':'flex-start',maxWidth:850,background:outgoing?'#d9fdd3':'#fff',padding:'18px 24px 12px',borderRadius:outgoing?'15px 0 15px 15px':'0 15px 15px 15px',boxShadow:'0 2px 3px #0002',opacity:enter,transform:`translateY(${(1-enter)*12}px)`}}>
            {!outgoing && <div style={{fontSize:22,fontWeight:700,color:senderColor,marginBottom:12}}>{clip.name}</div>}
            <div style={{fontSize:27,lineHeight:1.38,color:'#15211c'}}>{clip.caption}</div>
            <div style={{fontSize:15,textAlign:'right',color:'#7b837c',marginTop:9}}>{clip.chat?.time ?? ''}{outgoing && <span style={{color:'#53bdeb',marginLeft:10}}>✓✓</span>}</div>
          </div>
        </div>
        <div style={{height:65,flexShrink:0,background:'#f0f2f5',display:'flex',alignItems:'center',gap:18,padding:'0 24px',color:'#69767b',fontSize:25}}>
          <span>＋</span><div style={{background:'white',borderRadius:10,flex:1,padding:'12px 20px',fontSize:19,color:'#9ba4a8'}}>Message</div><span style={{fontSize:22}}>◉</span>
        </div>
      </div>
    </AbsoluteFill>;
  }
  return <AbsoluteFill style={{background: 'transparent', opacity, overflow: 'hidden'}}>
    {clip.kind === 'image'
      ? <>
        <Img src={clip.url} style={imageStyle} data-otio-visual={clip.id}/>
        {clip.drawn && <Img src={clip.drawn} data-otio-drawn style={{...imageStyle, position: 'absolute', left: 0, top: 0, opacity: drawnLevel}}/>}
      </>
      : <Video src={clip.url} preload="metadata" trimBefore={Math.round(clip.sourceStartSeconds * fps)} muted={clip.muted} volume={clip.gain * level} style={imageStyle}/>}
    {credits ? <>
    <AbsoluteFill style={{background:'rgba(4,9,15,.86)', pointerEvents:'none'}}/>
    <div data-otio-credits style={{position:'absolute',left:0,right:0,top:`${(1-progress)*100}%`,transform:`translateY(-${progress*100}%)`,color:'#fffaf1'}}>
      <div style={{width:ROLL.left + ROLL.width,margin:'0 auto'}}>
      <div style={{marginLeft:ROLL.left,marginBottom:84}}>
        <div style={{width:48,height:3,background:'#d9b071',marginBottom:26}}/>
        <div style={{fontFamily:'Georgia, serif',fontSize:60,lineHeight:1.05}}>{clip.name}</div>
        {clip.eyebrow && clip.eyebrow !== 'Credits' && <div style={{fontFamily:'Georgia, serif',fontStyle:'italic',fontSize:22,color:'#bfb6a8',marginTop:12}}>{clip.eyebrow}</div>}
      </div>
      {clip.roll ? clip.roll.map((section, i) => <CreditRollSection key={i} section={section}/>)
        : clip.caption.split(/\n\s*\n/).map((section, i) => {
        const [heading, ...lines] = section.split('\n');
        return <div key={i} style={{marginBottom:56}}>
          <div style={HEADING}>{heading}</div>
          {lines.map((line, j) => <div key={j} style={{fontSize:24,lineHeight:1.6,color:'#e5dfd5'}}>{line}</div>)}
        </div>;
      })}
      </div>
    </div>
    </> : title ? <>
    <AbsoluteFill style={{background:'radial-gradient(ellipse at center, rgba(4,9,15,.55), rgba(4,9,15,.88))', pointerEvents:'none'}}/>
    {/* Staggered entrance; the text clears before the next scene dissolves in. */}
    <AbsoluteFill data-otio-title style={{alignItems:'center',justifyContent:'center',textAlign:'center',padding:'0 120px',color:'#fffaf1'}}>
      <div style={{fontSize:18,letterSpacing:5,textTransform:'uppercase',color:'#d9b071',marginBottom:26,opacity:titleIn(0.5),...reveal(titleIn(0.5))}}>{clip.eyebrow}</div>
      <div style={{fontFamily:'Georgia, serif',fontWeight:400,fontSize:84,lineHeight:1.05,color:'#fffaf1',opacity:titleIn(0.9),transform:`translateY(${(1-titleIn(0.9))*14}px)`}}>{clip.name}</div>
      <div style={{width:64,height:3,background:'#d9b071',margin:'30px auto',...reveal(titleIn(1.6))}}/>
      {captions && <div style={{fontSize:26,lineHeight:1.45,maxWidth:880,color:'#e5dfd5',opacity:titleIn(2.0)}}>{clip.caption}</div>}
    </AbsoluteFill>
    </> : lower ? <LowerThird date={clip.eyebrow ?? ''} credit={clip.credit ?? ''} label={drawnLevel > 0.5 ? 'drawing after' : 'source:'} wipeIn={lowerIn}/> : <>
    <AbsoluteFill style={{background: 'linear-gradient(180deg, rgba(4,9,15,.18), transparent 36%, rgba(4,9,15,.75))', pointerEvents: 'none'}}/>
    {clip.eyebrow && <div data-otio-eyebrow style={{position:'absolute',top:40,right:48,maxWidth:640,textAlign:'right',color:'#f6ede0',fontSize:18,fontWeight:600,letterSpacing:2,textShadow:'0 1px 4px rgba(0,0,0,.85)'}}>{clip.eyebrow}</div>}
    <div style={{position:'absolute',bottom:150,left:60,right:60,color:'#fffaf1'}}>
      <div style={{width:42,height:3,background:'#d9b071',marginBottom:22}}/>
      <h2 style={{color:'#fffaf1',fontFamily:'Georgia, serif',fontWeight:400,fontSize:66,lineHeight:1.03,margin:0,maxWidth:950}}>{clip.name}</h2>
    </div>
    </>}
    {/* Closed captions: the narration as subtitles, white on a solid box so they read on any picture. */}
    {/* While a lower third is up, captions move to the top of the frame, as broadcasters do. */}
    {captions && !title && !credits && clip.caption && <div data-otio-cc style={{position:'absolute',left:'10%',right:'10%',...(lowerOn ? {top:36} : {bottom:36}),textAlign:'center'}}>
      <span style={{background:'rgba(0,0,0,.82)',color:'#fff',font:'500 30px/1.5 Arial, Helvetica, sans-serif',padding:'3px 12px',boxDecorationBreak:'clone',WebkitBoxDecorationBreak:'clone'}}>{subtitle(clip, frame / fps, progress)}</span>
    </div>}
  </AbsoluteFill>;
}

const PAPER = '#15191d';
const GOLD = '#d9b071';

/**
 * A newspaper clipping: the whole article, a move onto its headline, then the quote, marked all at once
 * as the narrator reaches it, with the rest of the page dimmed, and lifted out beside the page. Seek-safe: everything is a function of the frame.
 */
function ClippingVisual({clip, clipping: c, fps, captions, opacity, progress}: {clip: PlaybackClip; clipping: Clipping; fps: number; captions: boolean; opacity: number; progress: number}) {
  const frame = useCurrentFrame();
  const t = frame / fps;
  const {width: W, height: H} = useVideoConfig();
  const cam = cameraAt(c, W, H, t);
  const mark = marked(c, t);
  const pullStart = pullAt(c);
  const quoteStart = c.lines.length ? c.lines[0].start : Infinity;
  const dim = interpolate(t, [quoteStart, quoteStart + 0.8], [0, 0.55], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const pull = interpolate(t, [pullStart, pullStart + 0.8], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: EASE});
  const panel = pullQuote(c);
  return <AbsoluteFill style={{background: PAPER, opacity, overflow: 'hidden'}}>
    <div data-otio-clipping={clip.id} style={{position: 'absolute', left: 0, top: 0, width: c.width, height: c.height, transformOrigin: '0 0', transform: transform(cam), boxShadow: '0 18px 50px rgba(0,0,0,.6)'}}>
      <Img src={clip.url} style={{display: 'block', width: c.width, height: c.height}}/>
      <div style={{position: 'absolute', inset: 0, background: PAPER, opacity: dim}}/>
      {c.lines.map((line, i) => {
        const [x, y, w, h] = line.box;
        return <div key={i} data-otio-mark={i} style={{position: 'absolute', left: x - 4, top: y - 4, width: w + 8, height: h + 8, overflow: 'hidden', opacity: mark}}>
          <Img src={clip.url} style={{position: 'absolute', left: 4 - x, top: 4 - y, width: c.width, height: c.height, maxWidth: 'none'}}/>
          <div style={{position: 'absolute', inset: 0, background: 'rgba(242,190,80,.62)', mixBlendMode: 'multiply'}}/>
        </div>;
      })}
    </div>
    {c.lines.length > 0 && <div data-otio-pull-quote style={{position: 'absolute', left: 0.59 * W, top: '50%', width: 0.35 * W, opacity: pull, transform: `translateY(calc(-50% + ${(1 - pull) * 16}px))`, color: '#fffaf1'}}>
      {panel.portrait
        ? <Img data-otio-portrait src={panel.portrait} style={{display: 'block', height: 0.25 * H, width: 'auto', marginBottom: 22, border: `3px solid ${GOLD}`, boxShadow: '0 10px 30px rgba(0,0,0,.55)', filter: 'grayscale(.2) contrast(1.05)'}}/>
        : <div style={{width: 48, height: 3, background: GOLD, marginBottom: 22}}/>}
      <div style={{fontFamily: 'Georgia, serif', fontSize: panel.quote.length > 90 ? 32 : 40, lineHeight: 1.22}}>{'\u201c' + panel.quote + '\u201d'}</div>
      {panel.attribution && <Attribution text={panel.attribution}/>}
    </div>}
    {captions && clip.caption && (clip.cues?.length ? !(c.speaker && t >= c.speaker.at && t < c.speaker.end) : t < quoteStart) && <div data-otio-cc style={{position: 'absolute', left: '10%', right: '10%', ...(t < LOWER_THIRD_SECONDS && (clip.credit || clip.eyebrow) ? {bottom: 104} : {bottom: 36}), textAlign: 'center'}}>
      <span style={{background: 'rgba(0,0,0,.82)', color: '#fff', font: '500 30px/1.5 Arial, Helvetica, sans-serif', padding: '3px 12px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone'}}>{subtitle(clip, t, progress)}</span>
    </div>}
    {(clip.credit || clip.eyebrow) && t < LOWER_THIRD_SECONDS && <LowerThird date={clip.eyebrow ?? ''} credit={clip.credit ?? ''} wipeIn={(delay) => wipe(frame, 8 + delay, Math.round(LOWER_THIRD_SECONDS * fps) - delay)}/>}
  </AbsoluteFill>;
}

/** JSON fetched once per URL and shared by every clip; `ready` lets a remount (a seek) draw at once. */
const jsonLoads = new Map<string, Promise<unknown>>();
const jsonReady = new Map<string, unknown>();
function loadJson(url: string): Promise<unknown> {
  let load = jsonLoads.get(url);
  if (!load) {
    load = fetch(url).then(r => {
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      return r.json();
    }).then(v => {
      jsonReady.set(url, v);
      return v;
    });
    jsonLoads.set(url, load);
    load.catch(() => jsonLoads.delete(url));
  }
  return load;
}
/** A JSON file the frame needs: the render waits for it (delayRender), the player shows the frame without it. */
function useJson<T>(url: string | null | undefined): {value: T | null; error: string | null} {
  const [state, setState] = useState<{value: T | null; error: string | null}>(() => ({value: url ? (jsonReady.get(url) as T) ?? null : null, error: null}));
  const [handle] = useState(() => url && !jsonReady.has(url) ? delayRender(`Loading ${url}`) : null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    loadJson(url).then(
      v => { if (live) setState({value: v as T, error: null}); },
      (e: Error) => { if (live) setState({value: null, error: e.message}); },
    ).finally(() => { if (handle !== null) continueRender(handle); });
    return () => { live = false; };
  }, [url, handle]);
  return state;
}

/**
 * A map of counties with a dot per named county, its area proportional to the count, growing as the year counter
 * steps through the censuses. Grey counties, no fill by value. Colours are CSS variables set on the map itself
 * (the film's palette, or the spec's overrides), so the player page and the MP4 render the same.
 */
function MapVisual({clip, spec, fps, captions, opacity, progress}: {clip: PlaybackClip; spec: MapSpec; fps: number; captions: boolean; opacity: number; progress: number}) {
  const frame = useCurrentFrame();
  const t = frame / fps;
  const {width: W, height: H} = useVideoConfig();
  const shapes = useJson<Topology>(spec.shapes.url);
  const data = useJson<CountyPopulation>(spec.data?.url);
  const density = (spec.style ?? 'density') === 'density';
  const rows = useMemo(() => series(spec, data.value), [spec, data.value]);
  // Tiny but never lost: a county of a few thousand people may have only a handful of dots.
  const dotR = 2 * H / 720;
  // One scale for every county: one key under the counter, not one per county.
  const oneScale = new Set(rows.map(r => r.perDot)).size <= 1;
  // Density dots are scattered once, for the most any year needs; each frame shows the first n of them.
  const geo = useMemo(() => shapes.value
    ? project(shapes.value, spec, W, H, undefined, density ? Object.fromEntries(rows.map(r => [r.fips, mostDots(r, spec.years)])) : {}, dotR)
    : null, [shapes.value, spec, W, H, rows, density, dotR]);
  const {from, to} = timing(spec, clip.durationFrames / fps);
  const {pos, year} = yearAt(spec.years, t, from, to);
  const max = largest(rows, spec.years);
  const rMax = 0.12 * H;
  const grow = interpolate(t, [0.3, 1.2], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: EASE});
  const vars = Object.fromEntries(Object.entries({...PALETTE, ...(spec.palette ?? {})}).map(([k, v]) => [`--${k}`, v])) as React.CSSProperties;
  const dots = geo && !density ? rows.map(r => {
    const c = geo.centres[r.fips];
    const v = valueAt(r.values, spec.years, pos);
    return c && v != null ? {...r, x: c[0], y: c[1], r: radius(v, max, rMax) * grow, shown: r.values[String(year)] ?? null} : null;
  }).filter(d => d !== null).sort((a, b) => b.r - a.r) : [];
  const error = shapes.error ?? data.error;
  const edge = (px: number) => ({paintOrder: 'stroke', stroke: 'var(--otio-map-bg)', strokeWidth: px, strokeLinejoin: 'round'} as React.CSSProperties);
  return <AbsoluteFill data-otio-map={clip.id} style={{...vars, background: 'var(--otio-map-bg)', opacity, overflow: 'hidden'}}>
    {geo && <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{position: 'absolute', inset: 0}}>
      {geo.shapes.filter(s => !s.named).map(s => <path key={s.id} d={s.d} fill={s.context ? 'var(--otio-map-context)' : 'var(--otio-map-land)'} stroke="var(--otio-map-edge)" strokeWidth={0.6} strokeLinejoin="round"/>)}
      {geo.shapes.filter(s => s.named).map(s => <path key={s.id} data-otio-county={s.id} d={s.d} fill="var(--otio-map-land)" stroke="var(--otio-map-named)" strokeWidth={2} strokeLinejoin="round"/>)}
      {geo.places.map(p => <g key={p.name} data-otio-place={p.name}>
        <circle cx={p.x} cy={p.y} r={5} fill="var(--otio-map-place)"/>
        <text x={p.x + 10} y={p.y + 6} fill="var(--otio-map-place)" style={{font: 'italic 20px Georgia, serif', ...edge(5)}}>{p.name}</text>
      </g>)}
      {density && rows.map(r => {
        const n = Math.min(geo.dots[r.fips]?.length ?? 0, dotsFor(valueAt(r.values, spec.years, pos), r.perDot));
        return <g key={r.fips} data-otio-dots={r.fips} data-n={n} fill="var(--otio-map-dot)">
          {(geo.dots[r.fips] ?? []).slice(0, n).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={dotR}/>)}
        </g>;
      })}
      {density && rows.map(r => {
        const box = geo.boxes[r.fips];
        if (!box) return null;
        const left = labelSide(r.fips, geo.centres, r.side) === 'left';
        const x = left ? box[0][0] - 14 : box[1][0] + 14;
        const y = geo.centres[r.fips][1];
        const shown = r.values[String(year)];
        return <g key={r.fips} data-otio-label={r.fips} textAnchor={left ? 'end' : 'start'}>
          <text x={x} y={y - 18} fill="var(--otio-map-muted)" style={{font: '600 17px Arial, sans-serif', letterSpacing: 2, textTransform: 'uppercase', ...edge(5)}}>{r.label}</text>
          <text x={x} y={y + 12} fill="var(--otio-map-text)" style={{font: '28px Georgia, serif', ...edge(6)}}>{shown == null ? '' : count(shown)}</text>
          {!oneScale && <text x={x} y={y + 36} fill="var(--otio-map-muted)" style={{font: 'italic 16px Georgia, serif', ...edge(5)}}>{`1 dot = ${count(r.perDot)} people`}</text>}
        </g>;
      })}
      {dots.map(d => <circle key={d.fips} data-otio-dot={d.fips} data-r={d.r.toFixed(1)} cx={d.x} cy={d.y} r={d.r} fill="var(--otio-map-dot)" fillOpacity={0.5} stroke="var(--otio-map-dot-edge)" strokeWidth={1.5}/>)}
      {dots.map(d => {
        const left = labelSide(d.fips, geo.centres, d.side) === 'left';
        const x = d.x + (left ? -1 : 1) * (Math.max(d.r, 6) + 14);
        return <g key={d.fips} data-otio-label={d.fips} opacity={grow} textAnchor={left ? 'end' : 'start'}>
          <text x={x} y={d.y - 4} fill="var(--otio-map-muted)" style={{font: '600 17px Arial, sans-serif', letterSpacing: 2, textTransform: 'uppercase', ...edge(5)}}>{d.label}</text>
          <text x={x} y={d.y + 26} fill="var(--otio-map-text)" style={{font: '28px Georgia, serif', ...edge(6)}}>{d.shown == null ? '' : count(d.shown)}</text>
        </g>;
      })}
    </svg>}
    {error && <div role="alert" style={{position: 'absolute', left: 60, bottom: 60, color: 'var(--otio-map-muted)', font: '18px Arial, sans-serif'}}>Map unavailable: {error}</div>}
    <div data-otio-year={year} style={{position: 'absolute', left: 64, top: 44, color: 'var(--otio-map-text)'}}>
      <div style={{fontSize: 16, letterSpacing: 4, textTransform: 'uppercase', color: GOLD}}>{spec.title ?? 'Population, U.S. Census'}</div>
      <div style={{fontFamily: 'Georgia, serif', fontSize: 84, lineHeight: 1.05, fontVariantNumeric: 'tabular-nums'}}>{year}</div>
      <div style={{display: 'flex', gap: 6, marginTop: 10}}>{spec.years.map((y, i) =>
        <div key={y} style={{width: 26, height: 4, background: i <= pos + 1e-6 ? GOLD : 'var(--otio-map-edge)'}}/>)}</div>
      {density && oneScale && rows.length > 0 && <div data-otio-key style={{display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, font: 'italic 18px Georgia, serif', color: 'var(--otio-map-muted)'}}>
        <svg width={dotR * 2 + 2} height={dotR * 2 + 2}><circle cx={dotR + 1} cy={dotR + 1} r={dotR} fill="var(--otio-map-dot)"/></svg>
        {`1 dot = ${count(rows[0].perDot)} people`}
      </div>}
    </div>
    {captions && clip.caption && <div data-otio-cc style={{position: 'absolute', left: '10%', right: '10%', ...(clip.credit ? {bottom: 104} : {bottom: 36}), textAlign: 'center'}}>
      <span style={{background: 'rgba(0,0,0,.82)', color: '#fff', font: '500 30px/1.5 Arial, Helvetica, sans-serif', padding: '3px 12px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone'}}>{subtitle(clip, t, progress)}</span>
    </div>}
    {/* The source stays up for the whole map, with the census year the counts on screen come from. */}
    {clip.credit && <LowerThird date={`${year} census`} credit={clip.credit} wipeIn={(delay) => wipe(frame, 8 + delay, clip.durationFrames - delay)}/>}
  </AbsoluteFill>;
}

/** The film itself: shared by the browser player and the MP4 render. */
export function Composition({projection, motion, captions}: CompositionProps) {
  const frame = useCurrentFrame();
  const level = fadeLevel(frame, projection.durationFrames, projection.fadeInFrames, projection.fadeOutFrames);
  return <AbsoluteFill style={{background:'#000',fontFamily:'Arial, sans-serif'}}>
    <AbsoluteFill data-otio-fade={level} style={{opacity:level}}>
    {projection.clips.map(clip => <Sequence key={clip.id} from={clip.startFrame} durationInFrames={clip.durationFrames} premountFor={Math.round(projection.fps)} name={clip.name}>
      {clip.kind === 'audio'
        ? <Audio src={clip.url} trimBefore={Math.round(clip.sourceStartSeconds * projection.fps)} volume={clip.gain * level} />
        : <Visual clip={clip} fps={projection.fps} motion={motion} captions={captions} level={level}/>}
    </Sequence>)}
    </AbsoluteFill>
  </AbsoluteFill>;
}

/** How long a clipping's lower third (its date and source) stays up, like a photo's. */
const LOWER_THIRD_SECONDS = 5.5;
/** A picture with a drawing: seconds on the scan before the dissolve, and the dissolve's length. */
const DRAWN_AT_SECONDS = 2;
const DRAWN_FADE_SECONDS = 1.5;

/**
 * The lower third: a small italic credit line, bottom left, wiped in and out. It says where a picture comes from,
 * not who is in it: "source: Arthur Rothstein, FSA, Jan. 1940". Without a credit, just the date if there is one.
 */
function LowerThird({date, credit, label = 'source:', wipeIn}: {date: string; credit: string; label?: string; wipeIn: (delay: number) => number}) {
  const text = [credit, date].filter(Boolean).join(', ');
  if (!text) return null;
  return <div data-otio-lower-third style={{position: 'absolute', left: 64, bottom: 56}}>
    <div data-otio-credit style={{background: 'rgba(10,12,14,.62)', color: '#efe7d8', fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 22, lineHeight: 1.2, letterSpacing: 0.3, padding: '6px 12px', whiteSpace: 'nowrap', ...reveal(wipeIn(0))}}>
      {credit && <span style={{color: '#b9ae9b'}}>{label} </span>}{text}
    </div>
  </div>;
}
