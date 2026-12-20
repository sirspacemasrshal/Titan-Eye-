// Browser admin uses Supabase directly. Keep a per-account offline cache
// and retry only unacknowledged writes on reconnect.
import { useEffect,useState } from 'react';
import { supabase } from '@/lib/supabase';
import { latest, legacy, recentRow, unpack, type Recent } from './recentPlaces';
import type { StopPlace } from './stops';

function read(key:string):Recent[]{
 try{return JSON.parse(localStorage.getItem(key)??'[]')}catch{return []}
}
function store(key:string,rows:Recent[]){
 try{localStorage.setItem(key,JSON.stringify(rows))}catch{ /* Storage may be disabled. */ }
}
export function useRecents(user:string){
 const key='recent-v2:'+user, pending=key+':pending';
 const [rows,setRows]=useState(()=>latest(user,[...read(key),...read(pending),...legacy(user)]));
 useEffect(()=>{
   if(!user)return;
   let active=true;
   async function refresh(){
     const queued=latest(user,[...read(pending),...legacy(user)]);
     if(queued.length){
       const {error}=await supabase.from('recent_places').upsert(queued);
       if(!error){
         store(pending,read(pending).filter(r=>!queued.some(x=>x.id===r.id&&x.selected_at===r.selected_at)));
         localStorage.removeItem('recent-stops:'+user);
       }
     }
     const {data}=await supabase.from('recent_places').select('*').eq('user_id',user).order('selected_at',{ascending:false}).limit(20);
     if(active&&data){
       const merged=latest(user,[...read(key),...data,...read(pending)]).slice(0,20);
       store(key,merged);setRows(merged)
     }
   }
   const sync=()=>void refresh().catch(()=>{ /* Cached history remains available. */ });
   sync();window.addEventListener('online',sync);window.addEventListener('focus',sync);
   return ()=>{active=false;window.removeEventListener('online',sync);window.removeEventListener('focus',sync)};
 },[key,pending,user]);
 async function remember(p:StopPlace){
   const row=recentRow(user,p);
   const next=latest(user,[row,...rows]).slice(0,20);
   store(key,next);setRows(next);
   store(pending,latest(user,[row,...read(pending)]));
   const {error}=await supabase.from('recent_places').upsert(row);
   if(!error)store(pending,read(pending).filter(r=>r.id!==row.id||r.selected_at!==row.selected_at));
 }
 return {history:latest(user,rows).flatMap(unpack),remember};
}
