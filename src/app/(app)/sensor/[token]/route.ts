/**
 * Phone measurement page for `<sensor-lab>`, opened by scanning the QR code.
 *
 * Plain HTML (no React, no login, not in an iframe, so the browser's permission prompts work).
 * The student picks sensors (preselected via ?s=acc_g,gyro from the page), taps Start, and the
 * page posts a batch every 500 ms to /api/sensor/<token>, which relays it to the Eduskript page.
 *
 * Needs HTTPS (sensor APIs are secure-context only), so it does not work over plain-http LAN dev.
 * iOS: motion/orientation permission is requested on the Start tap; the microphone via
 * getUserMedia; GPS via the browser's location prompt.
 *
 * @see src/lib/sensor/sensors.ts, src/app/api/sensor/[token]/route.ts, src/components/markdown/sensor-lab.tsx
 */

import { NextRequest, NextResponse } from 'next/server'
import { SENSORS, SENSOR_TOKEN_RE, MAX_ROWS_PER_BATCH, parseSensorList } from '@/lib/sensor/sensors'

interface RouteParams { params: Promise<{ token: string }> }

export async function GET(request: NextRequest, { params }: RouteParams) {
  const { token } = await params
  if (!SENSOR_TOKEN_RE.test(token)) {
    return new NextResponse('Invalid sensor link', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }
  const selected = parseSensorList(request.nextUrl.searchParams.get('s'))
  return new NextResponse(phonePage(token, selected), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  })
}

// JSON inside <script>: escape "<" so no value can close the tag.
const js = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c')

function phonePage(token: string, selected: string[]): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<meta name="robots" content="noindex">
<title>Eduskript sensors</title>
<style>
:root{color-scheme:light dark;--fg:#1e1e1e;--muted:#6b7280;--bg:#fff;--card:#f1f3f5;--accent:#1971c2;--ok:#2f9e44;--warn:#e8590c}
@media (prefers-color-scheme:dark){:root{--fg:#e9ecef;--muted:#adb5bd;--bg:#141517;--card:#25262b;--accent:#4dabf7;--ok:#51cf66;--warn:#ff922b}}
*{box-sizing:border-box}
body{margin:0;padding:20px 16px 40px;background:var(--bg);color:var(--fg);font:16px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;max-width:32rem;margin-inline:auto}
h1{font-size:1.2rem;margin:0 0 12px}
label.s{display:flex;align-items:flex-start;gap:12px;padding:12px;border-radius:10px;background:var(--card);margin-bottom:8px}
label.s input{width:22px;height:22px;margin:2px 0 0}
.name{font-weight:600}
.val{font-family:ui-monospace,monospace;font-size:.85rem;color:var(--muted);min-height:1.2em;word-break:break-all}
.val.na{color:var(--warn)}
button{display:block;width:100%;font:inherit;font-size:1.25rem;padding:16px;border-radius:12px;border:0;background:var(--accent);color:#fff;margin:16px 0 8px}
button.stop{background:var(--warn)}
#status{color:var(--muted);text-align:center;min-height:1.4em}
#status.ok{color:var(--ok)}
.hint{color:var(--muted);font-size:.85rem;text-align:center}
</style></head><body>
<h1>Eduskript sensors</h1>
<div id="list"></div>
<button id="btn">Start</button>
<div id="status"></div>
<p class="hint">Keep this page open and the screen on while measuring. The data goes only to the Eduskript page that showed the QR code; nothing is stored on the server.</p>
<script>
(function(){
  var SENSORS=${js(SENSORS)}, SELECTED=${js(selected)}, URL_='/api/sensor/'+${js(token)}, MAX=${MAX_ROWS_PER_BATCH};
  var list=document.getElementById('list'), btn=document.getElementById('btn'), st=document.getElementById('status');
  var running=false, t0=0, buf={}, got={}, timer=0, wake=null, stops=[], lastShow={};
  var boxes={}, vals={};
  Object.keys(SENSORS).forEach(function(k){
    var s=SENSORS[k], l=document.createElement('label'); l.className='s';
    l.innerHTML='<input type="checkbox"><div><div class="name"></div><div class="val"></div></div>';
    l.querySelector('.name').textContent=s.label;
    boxes[k]=l.querySelector('input'); boxes[k].checked=SELECTED.indexOf(k)>=0;
    vals[k]=l.querySelector('.val'); list.appendChild(l);
  });
  function on(k){ return running&&boxes[k].checked; }
  function now(){ return performance.now()-t0; }
  function fmt(v){ return v==null?'–':(Math.abs(v)>=1000?v.toFixed(0):v.toFixed(2)); }
  function push(k,vs){
    if(!on(k)) return; var t=now(); (buf[k]=buf[k]||[]).push([t].concat(vs)); got[k]=true;
    if(!lastShow[k]||t-lastShow[k]>150){ lastShow[k]=t; vals[k].className='val';
      vals[k].textContent=SENSORS[k].cols.map(function(c,i){return c+' '+fmt(vs[i])+' '+SENSORS[k].units[i];}).join('  '); }
  }
  function num(v){ return typeof v==='number'&&isFinite(v)?v:null; }
  function setStatus(text,ok){ st.textContent=text; st.className=ok?'ok':''; }
  function post(body){
    return fetch(URL_,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive:true})
      .then(function(r){ if(!r.ok) throw 0; return r.json(); })
      .then(function(j){ if(running) setStatus(j.listeners?'Measuring… data arrives on the page.':'Measuring, but the Eduskript page is not open.',!!j.listeners); })
      .catch(function(){ setStatus('Connection problem, retrying…'); });
  }
  function flush(status){
    var data={}, n=0, keys=Object.keys(buf);
    keys.forEach(function(k){ var take=buf[k].splice(0,Math.floor(MAX/keys.length)); if(take.length){ data[k]=take; n+=take.length; } });
    if(n||status) post(status?{data:data,status:status}:{data:data});
  }
  function onMotion(e){
    var a=e.accelerationIncludingGravity, b=e.acceleration, r=e.rotationRate;
    if(a&&a.x!=null) push('acc_g',[num(a.x),num(a.y),num(a.z)]);
    if(b&&b.x!=null) push('acc',[num(b.x),num(b.y),num(b.z)]);
    if(r&&r.alpha!=null) push('gyro',[num(r.beta),num(r.gamma),num(r.alpha)]);
  }
  function onOrient(e){ if(e.beta!=null) push('orient',[num(e.alpha),num(e.beta),num(e.gamma)]); }
  function startSound(){
    var AC=window.AudioContext||window.webkitAudioContext; if(!AC||!navigator.mediaDevices) return;
    var ctx=new AC(); ctx.resume();
    navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}}).then(function(ms){
      var an=ctx.createAnalyser(); an.fftSize=2048; ctx.createMediaStreamSource(ms).connect(an);
      var d=new Float32Array(an.fftSize);
      var iv=setInterval(function(){ an.getFloatTimeDomainData(d); var s=0; for(var i=0;i<d.length;i++) s+=d[i]*d[i];
        push('sound',[Math.max(-120,20*Math.log10(Math.sqrt(s/d.length)||1e-6))]); },33);
      stops.push(function(){ clearInterval(iv); ms.getTracks().forEach(function(t){t.stop();}); ctx.close(); });
    }).catch(function(){ vals.sound.className='val na'; vals.sound.textContent='Microphone access denied.'; });
  }
  function startGps(){
    if(!navigator.geolocation) return;
    var id=navigator.geolocation.watchPosition(function(p){ var c=p.coords;
      push('gps',[c.latitude,c.longitude,num(c.speed),num(c.accuracy)]); },
      function(){ vals.gps.className='val na'; vals.gps.textContent='Location access denied.'; },
      {enableHighAccuracy:true,maximumAge:0});
    stops.push(function(){ navigator.geolocation.clearWatch(id); });
  }
  function start(){
    if(!window.isSecureContext){ setStatus('Sensors need HTTPS.'); return; }
    var want=Object.keys(SENSORS).filter(function(k){return boxes[k].checked;});
    if(!want.length){ setStatus('Select at least one sensor.'); return; }
    var motion=want.some(function(k){return k==='acc_g'||k==='acc'||k==='gyro';}), orient=want.indexOf('orient')>=0;
    // iOS: permission requests must start synchronously inside the tap.
    var perms=[];
    if(motion&&typeof DeviceMotionEvent!=='undefined'&&DeviceMotionEvent.requestPermission) perms.push(DeviceMotionEvent.requestPermission());
    if(orient&&typeof DeviceOrientationEvent!=='undefined'&&DeviceOrientationEvent.requestPermission) perms.push(DeviceOrientationEvent.requestPermission());
    running=true; t0=performance.now(); buf={}; got={}; stops=[];
    want.forEach(function(k){ vals[k].className='val'; vals[k].textContent='…'; });
    if(want.indexOf('sound')>=0) startSound();
    if(want.indexOf('gps')>=0) startGps();
    Promise.all(perms).then(function(res){
      if(res.some(function(p){return p!=='granted';})) throw 0;
      if(motion){ window.addEventListener('devicemotion',onMotion); stops.push(function(){ window.removeEventListener('devicemotion',onMotion); }); }
      if(orient){ window.addEventListener('deviceorientation',onOrient); stops.push(function(){ window.removeEventListener('deviceorientation',onOrient); }); }
    }).catch(function(){ setStatus('Motion access was denied.'); });
    post({data:{},status:'start'}); timer=setInterval(function(){ flush(); },500);
    btn.textContent='Stop'; btn.className='stop';
    Object.keys(boxes).forEach(function(k){ boxes[k].disabled=true; });
    if(navigator.wakeLock) navigator.wakeLock.request('screen').then(function(w){wake=w;}).catch(function(){});
    setTimeout(function(){ if(!running) return; want.forEach(function(k){ if(!got[k]&&vals[k].className==='val'&&k!=='gps'){ vals[k].className='val na'; vals[k].textContent='No data: not available on this phone or not allowed.'; } }); },2000);
  }
  function stop(){
    stops.forEach(function(f){ try{f();}catch(e){} }); stops=[];
    clearInterval(timer); for(var i=0;i<20&&Object.keys(buf).some(function(k){return buf[k].length;});i++) flush(); flush('stop'); running=false;
    btn.textContent='Start'; btn.className=''; setStatus('Stopped. Tap Start for a new run.');
    Object.keys(boxes).forEach(function(k){ boxes[k].disabled=false; });
    if(wake){ wake.release().catch(function(){}); wake=null; }
  }
  btn.addEventListener('click',function(){ running?stop():start(); });
  document.addEventListener('visibilitychange',function(){ if(document.hidden&&running) stop(); });
})();
</script></body></html>`
}
