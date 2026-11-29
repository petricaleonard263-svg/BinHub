const base='https://api.github.com/repos/petricaleonard263-svg/BinHub/contents/whitelist.json';
const json=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store'}});
const decode=s=>new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)));
const encode=s=>btoa(Array.from(new TextEncoder().encode(s),c=>String.fromCharCode(c)).join(''));
export default {async fetch(req,env){try{
 const u=new URL(req.url); const id=s=>/^\d{1,16}$/.test(String(s));
 if(u.pathname==='/health')return json({ok:true});
 if(req.method==='GET'&&u.pathname==='/shop'){
 const r=await fetch('https://games.roblox.com/v1/games?universeIds=10779606870');
 if(!r.ok)throw Error('Shop lookup failed');const g=(await r.json()).data?.[0];
 if(!g||g.id!==10779606870||!g.rootPlaceId)throw Error('Shop not found');
 return json({placeId:g.rootPlaceId});}

 const headers={Authorization:`Bearer ${env.GITHUB_TOKEN}`,'User-Agent':'BinHub','Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
 async function read(){const r=await fetch(base+'?ref=main',{headers,cache:'no-store'});if(!r.ok)throw Error('GitHub read '+r.status);const f=await r.json();return {sha:f.sha,db:JSON.parse(decode(f.content))};}
 if(req.method==='GET'&&u.pathname==='/validate'){const key=u.searchParams.get('universe');if(!id(key))return json({error:'invalid universe'},400);const r=await fetch('https://games.roblox.com/v1/games?universeIds='+key);if(!r.ok)throw Error('metadata unavailable');const g=(await r.json()).data?.[0];return g?json({ok:true,name:g.name}):json({error:'unknown universe'},404);}
 if(req.method==='GET'&&u.pathname==='/status'){
 const universe=u.searchParams.get('universe');if(!id(universe))return json({error:'invalid universe'},400);
 const {db}=await read();const row=db.licenses[universe];const expiresAt=row?.expiresAt||0;return json({active:expiresAt>Date.now()/1000,expiresAt,creatorId:row?.creatorId||0,creatorType:row?.creatorType||''});}
 if(req.method!=='POST'||u.pathname!=='/purchase')return json({error:'not found'},404);
 if(!env.BINHUB_API_KEY||req.headers.get('X-BinHub-Key')!==env.BINHUB_API_KEY)return json({error:'unauthorized'},401);
 const p=await req.json();if(p.productId!==3737423781||!id(p.universeId)||!id(p.buyerId)||typeof p.purchaseId!=='string'||p.purchaseId.length>150)return json({error:'invalid receipt'},400);
 const key=String(p.universeId);
 const gameRes=await fetch('https://games.roblox.com/v1/games?universeIds='+key);if(!gameRes.ok)throw Error('Roblox metadata unavailable');const g=(await gameRes.json()).data?.[0];if(!g||String(g.id)!==key)return json({error:'invalid experience'},400);
 for(let n=0;n<5;n++){
 const {sha,db}=await read();if(Object.hasOwn(db.receipts,p.purchaseId)){const old=db.receipts[p.purchaseId];if(old.universeId!==key)return json({error:'receipt target mismatch'},409);return json({ok:true,duplicate:true,expiresAt:old.expiresAt});}
 const now=Math.floor(Date.now()/1000), expiresAt=Math.max(now,db.licenses[key]?.expiresAt||0)+120;
 db.licenses[key]={mapName:g.name,universeId:g.id,placeId:p.placeId||g.rootPlaceId,rootPlaceId:g.rootPlaceId,creatorId:g.creator.id,creatorType:g.creator.type,creatorUsername:g.creator.name,buyerId:p.buyerId,buyerUsername:String(p.buyerUsername||'').slice(0,100),accountCreatedApprox:p.accountCreatedApprox||null,purchasedAt:new Date(now*1000).toISOString(),expiresAt,expiresAtISO:new Date(expiresAt*1000).toISOString()};
 db.receipts[p.purchaseId]={universeId:key,expiresAt};
 const r=await fetch(base,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({message:'Record BinHub license',content:encode(JSON.stringify(db,null,2)+'\n'),sha,branch:'main'})});if(r.ok)return json({ok:true,expiresAt});if(r.status!==409&&r.status!==422)throw Error('GitHub write '+r.status);
 }return json({error:'retry'},503);
 }catch(e){console.error(e.message);return json({error:'temporary backend failure'},503);}}};
