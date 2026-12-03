/**
 * Phone measurement page for `<sensor-lab>`, opened by scanning the QR code.
 *
 * Plain HTML (no React, no login, not in an iframe, so the browser's permission prompts work).
 * The student picks sensors (preselected via ?s=acc_g,gyro from the page) and taps Ready: the
 * phone asks for permissions and starts reading. Start/Stop then works on the phone or on the
 * Eduskript page (commands arrive over SSE, ?role=phone), so a phone clamped into a case needs no
 * further touch. While recording, a batch is posted every 500 ms to /api/sensor/<token>.
 * Status posts: ready / start / stop / off (+ recording as the answer to hello), so the page
 * knows what the phone is doing.
 *
 * Needs HTTPS (sensor APIs are secure-context only), so it does not work over plain-http LAN dev.
 * iOS: motion/orientation permission is requested on the Ready tap; the microphone via
 * getUserMedia; GPS via the browser's location prompt. If the screen turns off or the page is
 * hidden, recording stops (browsers pause sensors then); the wake lock tries to prevent that.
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
[hidden]{display:none!important}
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
<button id="arm">Ready</button>
<button id="btn" hidden>Start</button>
<div id="status">Choose sensors, then tap Ready. After that the measurement can also be started and stopped on the Eduskript page.</div>
<p class="hint"><a href="#" id="disarm" hidden>Change sensors</a></p>
<p class="hint">Keep this page open and the screen on while measuring. The data goes only to the Eduskript page that showed the QR code; nothing is stored on the server.</p>
<script>
(function(){
  var SENSORS=${js(SENSORS)}, SELECTED=${js(selected)}, URL_='/api/sensor/'+${js(token)}, MAX=${MAX_ROWS_PER_BATCH};
  var list=document.getElementById('list'), armBtn=document.getElementById('arm'), btn=document.getElementById('btn'),
      disarmLink=document.getElementById('disarm'), st=document.getElementById('status');
  // armed: sensors are read (live values shown here); recording: samples are also sent to the page.
  var armed=false, recording=false, t0=0, buf={}, got={}, timer=0, wake=null, stops=[], lastShow={};
  var boxes={}, vals={};
  Object.keys(SENSORS).forEach(function(k){
    var s=SENSORS[k], l=document.createElement('label'); l.className='s';
    l.innerHTML='<input type="checkbox"><div><div class="name"></div><div class="val"></div></div>';
    l.querySelector('.name').textContent=s.label;
    boxes[k]=l.querySelector('input'); boxes[k].checked=SELECTED.indexOf(k)>=0;
    vals[k]=l.querySelector('.val'); list.appendChild(l);
  });
  function fmt(v){ return v==null?'–':(Math.abs(v)>=1000?v.toFixed(0):v.toFixed(2)); }
  function push(k,vs){
    if(!armed||!boxes[k].checked) return;
    var now=performance.now(); got[k]=true;
    if(recording) (buf[k]=buf[k]||[]).push([now-t0].concat(vs));
    if(!lastShow[k]||now-lastShow[k]>150){ lastShow[k]=now; vals[k].className='val';
      vals[k].textContent=SENSORS[k].cols.map(function(c,i){return c+' '+fmt(vs[i])+' '+SENSORS[k].units[i];}).join('  '); }
  }
  function num(v){ return typeof v==='number'&&isFinite(v)?v:null; }
  function setStatus(text,ok){ st.textContent=text; st.className=ok?'ok':''; }
  function idleText(){ return 'Ready. Start here or on the Eduskript page.'; }
  function post(body){
    return fetch(URL_,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive:true})
      .then(function(r){ if(!r.ok) throw 0; return r.json(); })
      .then(function(j){ if(recording) setStatus(j.listeners?'Measuring… data arrives on the page.':'Measuring, but the Eduskript page is not open.',!!j.listeners); })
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
  function lockScreen(){ if(navigator.wakeLock&&!wake) navigator.wakeLock.request('screen').then(function(w){ wake=w; w.addEventListener('release',function(){ wake=null; }); }).catch(function(){}); }
  // Tap "Ready": permissions (iOS needs them inside the tap) + start reading the sensors.
  function arm(){
    if(!window.isSecureContext){ setStatus('Sensors need HTTPS.'); return; }
    var want=Object.keys(SENSORS).filter(function(k){return boxes[k].checked;});
    if(!want.length){ setStatus('Select at least one sensor.'); return; }
    var motion=want.some(function(k){return k==='acc_g'||k==='acc'||k==='gyro';}), orient=want.indexOf('orient')>=0;
    var perms=[];
    if(motion&&typeof DeviceMotionEvent!=='undefined'&&DeviceMotionEvent.requestPermission) perms.push(DeviceMotionEvent.requestPermission());
    if(orient&&typeof DeviceOrientationEvent!=='undefined'&&DeviceOrientationEvent.requestPermission) perms.push(DeviceOrientationEvent.requestPermission());
    armed=true; got={}; stops=[];
    want.forEach(function(k){ vals[k].className='val'; vals[k].textContent='…'; });
    if(want.indexOf('sound')>=0) startSound();
    if(want.indexOf('gps')>=0) startGps();
    Promise.all(perms).then(function(res){
      if(res.some(function(p){return p!=='granted';})) throw 0;
      if(motion){ window.addEventListener('devicemotion',onMotion); stops.push(function(){ window.removeEventListener('devicemotion',onMotion); }); }
      if(orient){ window.addEventListener('deviceorientation',onOrient); stops.push(function(){ window.removeEventListener('deviceorientation',onOrient); }); }
    }).catch(function(){ setStatus('Motion access was denied.'); });
    Object.keys(boxes).forEach(function(k){ boxes[k].disabled=true; });
    armBtn.hidden=true; btn.hidden=false; disarmLink.hidden=false; btn.textContent='Start'; btn.className='';
    setStatus(idleText(),true); lockScreen(); post({data:{},status:'ready'});
    setTimeout(function(){ if(!armed) return; want.forEach(function(k){ if(!got[k]&&vals[k].className==='val'&&k!=='gps'){ vals[k].className='val na'; vals[k].textContent='No data: not available on this phone or not allowed.'; } }); },2000);
  }
  function disarm(){
    if(recording) stop();
    stops.forEach(function(f){ try{f();}catch(e){} }); stops=[]; armed=false;
    Object.keys(boxes).forEach(function(k){ boxes[k].disabled=false; });
    armBtn.hidden=false; btn.hidden=true; disarmLink.hidden=true;
    setStatus('Choose sensors, then tap Ready.'); post({data:{},status:'off'});
    if(wake){ wake.release().catch(function(){}); wake=null; }
  }
  function start(){
    if(!armed||recording) return;
    recording=true; t0=performance.now(); buf={};
    post({data:{},status:'start'}); timer=setInterval(function(){ flush(); },500);
    btn.textContent='Stop'; btn.className='stop'; setStatus('Measuring…',true);
  }
  function stop(){
    if(!recording) return;
    clearInterval(timer); for(var i=0;i<20&&Object.keys(buf).some(function(k){return buf[k].length;});i++) flush();
    recording=false; flush('stop');
    btn.textContent='Start'; btn.className=''; setStatus(idleText(),true);
  }
  armBtn.addEventListener('click',arm);
  btn.addEventListener('click',function(){ recording?stop():start(); });
  disarmLink.addEventListener('click',function(e){ e.preventDefault(); disarm(); });
  // Commands from the Eduskript page (start/stop; hello = "tell me your state").
  var es=new EventSource(URL_+'?role=phone');
  es.onmessage=function(m){
    var ev; try{ ev=JSON.parse(m.data); }catch(e){ return; }
    if(ev.type!=='command') return;
    if(ev.command==='start') start();
    else if(ev.command==='stop') stop();
    else if(ev.command==='hello') post({data:{},status:recording?'recording':armed?'ready':'off'});
  };
  document.addEventListener('visibilitychange',function(){
    if(document.hidden){ if(recording) stop(); } else if(armed) lockScreen();
  });
  window.addEventListener('pagehide',function(){ if(armed) post({data:{},status:'off'}); });
})();
</script></body></html>`
}
