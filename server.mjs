import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { GET, POST } from './app/api/[...path]/route.mjs';
const origin='http://127.0.0.1:8787';
const tokenFile=new URL('./data/station-token.txt',import.meta.url);
if(!existsSync(tokenFile))writeFileSync(tokenFile,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});
const token=readFileSync(tokenFile,'utf8').trim();
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml'};
const assets=new Set(['workspace.html','workspace.js','display.html','display.js','display.css','nfc-client.js','weprint-logo-transparent.png','weprint-logo.png','favicon.svg']);
const deny=(res,status,message)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({error:message}))};
const server=createServer(async(req,res)=>{
 try{
 if(req.headers.host!=='127.0.0.1:8787')return deny(res,403,'Use '+origin);
 if(req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&req.headers.origin!==origin))return deny(res,403,'Cross-origin requests are not allowed.');
 const url=new URL(req.url,origin);
 if(url.pathname.startsWith('/api/')){
   if(!['GET','POST'].includes(req.method))return deny(res,405,'Unsupported method.');
   const isDevice=url.pathname==='/api/nfc-device';
   if(isDevice){const got=Buffer.from(req.headers['oai-sites-authorization']||'');const want=Buffer.from('Bearer '+token);if(got.length!==want.length||!timingSafeEqual(got,want))return deny(res,401,'Invalid station credential.');}
   else if(req.method==='POST'&&req.headers.origin!==origin)return deny(res,403,'Same-origin POST required.');
   const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(', '):v);
   headers.delete('oai-authenticated-user-id');headers.delete('oai-authenticated-user-email');
   if(!isDevice){headers.set('oai-authenticated-user-id','local-owner');headers.set('oai-authenticated-user-email','owner@weprint.local');}
   let body; if(req.method==='POST'){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>20000)return deny(res,413,'Request too large.');chunks.push(chunk)}body=Buffer.concat(chunks);}
   const response=await (req.method==='GET'?GET:POST)(new Request(url,{method:req.method,headers,body}));res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
 }
 if(!['GET','HEAD'].includes(req.method))return deny(res,405,'Unsupported method.');
 const name=url.pathname==='/'?'workspace.html':url.pathname==='/display'?'display.html':url.pathname.slice(1);
 if(!assets.has(name))return deny(res,404,'Not found.');
 const data=readFileSync(new URL('./public/'+name,import.meta.url));res.writeHead(200,{'Content-Type':types[name.slice(name.lastIndexOf('.'))],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});res.end(req.method==='HEAD'?undefined:data);
 }catch(e){console.error(e.message);if(!res.headersSent)deny(res,500,'Local server error. Check the terminal.');else res.end();}
});
server.on('error',e=>{console.error('Cannot start:',e.message);process.exitCode=1;});
server.listen(8787,'127.0.0.1',()=>{console.log('\nWePrint Local is running.\nDashboard: '+origin+'\nDisplay: '+origin+'/display\nNFC station credential: '+token+'\nKeep this window open. Local owner access only.\n');});
