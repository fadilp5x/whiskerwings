import {useState,useEffect,useRef} from "react";
import type {AudioEngine} from "../game/audio";
type Verse={arabic:string;english:string;audio:string};
type Edition={englishName:string;ayahs:{number:number;text:string;audio?:string}[]};
export function QuranReader({engine}:{engine:AudioEngine}){
 const [chapter,setChapter]=useState(1),[verse,setVerse]=useState(0),[rows,setRows]=useState<Verse[]>([]),[name,setName]=useState(""),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 const player=useRef<HTMLAudioElement>(null),advance=useRef(false);
 useEffect(()=>{
  const ctrl=new AbortController(); advance.current=false;setRows([]);setVerse(0);setName("");setError("");engine.setFM(false);
  fetch("https://api.alquran.cloud/v1/surah/"+chapter+"/editions/ar.alafasy,quran-uthmani,en.asad",{signal:ctrl.signal}).then(r=>r.json()).then(({data})=>{
   if(ctrl.signal.aborted)return;
   const [sound,ar,en]=data as Edition[];
   const items=sound.ayahs.map((a,i)=>{if(!a.audio||a.number!==ar.ayahs[i]?.number||a.number!==en.ayahs[i]?.number)throw Error();return {audio:a.audio,arabic:ar.ayahs[i].text,english:en.ayahs[i].text}});
   setName(ar.englishName);setRows(items)
  }).catch(()=>{if(!ctrl.signal.aborted)setError("Could not load this surah. Check your connection and retry.")});
  return()=>{ctrl.abort();engine.setFM(false)}
 },[chapter,retry,engine]);
 const a=rows[verse];
 return <section style={{padding:"8px 3px"}}><label>Surah <select value={chapter} onChange={e=>setChapter(Number(e.target.value))}>{Array.from({length:114},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}</select></label>
 {error&&<p>{error} <button onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}
 {a?<><strong> {name} · {chapter}:{verse+1}</strong><p lang="ar" dir="rtl" style={{fontSize:23,lineHeight:1.8}}>{a.arabic}</p><p>{a.english}</p><small>Mishary Alafasy · English translation by Muhammad Asad</small>
 <audio ref={player} controls src={a.audio} onPlay={()=>engine.setFM(true)} onPause={()=>engine.setFM(false)} onError={()=>setError("Recitation audio unavailable.")} onLoadedMetadata={()=>{if(advance.current){advance.current=false;void player.current?.play().catch(()=>engine.setFM(false))}}} onEnded={()=>{engine.setFM(false);if(verse+1<rows.length){advance.current=true;setVerse(verse+1)}}}/>
 <button disabled={!verse} onClick={()=>{advance.current=!player.current?.paused;setVerse(verse-1)}}>Previous ayah</button><button disabled={verse+1>=rows.length} onClick={()=>{advance.current=!player.current?.paused;setVerse(verse+1)}}>Next ayah</button></>:!error&&<p>Loading ayahs…</p>}</section>
}
