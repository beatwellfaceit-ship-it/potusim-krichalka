const socket=io();
const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const isPlayer=params.get("play")==="1";
if(isPlayer){$("host").classList.add("hidden");$("player").classList.remove("hidden");$("code").value=params.get("code")||"";}
let roomCode=null, micStream=null, audioCtx=null, raf=null;
let latestState=null;
function draw(state){
 latestState=state;$("count").textContent=state.players.length;
 const cars=$("cars");cars.innerHTML="";
 const sorted=[...state.players].sort((a,b)=>a.progress-b.progress);
 sorted.forEach((p,i)=>{
  const row=document.createElement("div");row.className="carrow";
  const name=document.createElement("div");name.className="carname";name.textContent=p.name;
  const lane=document.createElement("div");lane.className="lane";
  const car=document.createElement("div");car.className="car";car.textContent=p.bot?"🚙":"🏎️";car.style.left=`${Math.min(96,p.progress)}%`;
  lane.append(car);row.append(name,lane);cars.append(row);
 });
 const leaders=[...state.players].filter(p=>p.finished).sort((a,b)=>a.place-b.place);
 $("leaders").innerHTML=leaders.slice(0,10).map(p=>`<li>${p.place}. ${escapeHtml(p.name)}</li>`).join("");
 $("status").textContent=state.state==="lobby"?"Ждём первых гонщиков…":state.state==="countdown"?"Приготовились… тишина!":state.state==="race"?"КРИЧИ! Гонка началась!":"Заезд завершён — победители!";
}
function escapeHtml(s){return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
if(!isPlayer){
 socket.emit("host:create",{},res=>{
  if(!res.ok)return;
  roomCode=res.code;$("pin").textContent=roomCode;
  const url=location.origin+location.pathname+"?play=1&code="+roomCode;
  $("joinurl").textContent=url;
  // QR is rendered by a public QR image endpoint; the PIN remains available if offline.
  const qr=document.createElement("img");qr.alt="QR-код для входа";qr.width=112;qr.height=112;qr.style.cssText="display:block;margin:8px auto 0;border-radius:8px;background:white";
  qr.src="https://api.qrserver.com/v1/create-qr-code/?size=112x112&data="+encodeURIComponent(url);
  $("pin").after(qr);
  draw(res.state);
 });
 socket.on("state",draw);
 $("bots").onclick=()=>socket.emit("host:bots",10);
 $("remove").onclick=()=>socket.emit("host:removeBots");
 $("start").onclick=()=>socket.emit("host:start");
 $("tracklen").onchange=()=>socket.emit("host:setting",{track:$("tracklen").value});
 $("sens").onchange=()=>socket.emit("host:setting",{sensitivity:$("sens").value});
}else{
 let joined=false;
 $("join").onclick=()=>{
  socket.emit("player:join",{code:$("code").value,name:$("name").value},res=>{
   if(!res.ok){$("playerstatus").textContent=res.error;return;}
   joined=true;$("join").classList.add("hidden");$("code").disabled=true;$("name").disabled=true;
   $("mic").classList.remove("hidden");$("playerstatus").textContent="Ты в игре! Включи микрофон и дождись старта.";
  });
 };
 socket.on("state",s=>{if(joined)$("playerstatus").textContent=s.state==="race"?"КРИЧИ В МИКРОФОН!":s.state==="countdown"?"Тишина перед стартом…":s.state==="results"?"Финиш! Посмотри результаты на большом экране.":"Ты в лобби. Ждём старт ведущего.";});
 $("mic").onclick=async()=>{
  try{
   micStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
   audioCtx=new (window.AudioContext||window.webkitAudioContext)();
   const source=audioCtx.createMediaStreamSource(micStream), analyser=audioCtx.createAnalyser();
   analyser.fftSize=1024;source.connect(analyser);
   const data=new Uint8Array(analyser.fftSize);$("mic").textContent="🎤 МИКРОФОН ВКЛЮЧЁН";
   const loop=()=>{
    analyser.getByteTimeDomainData(data);let sum=0;
    for(let i=0;i<data.length;i++){const v=(data[i]-128)/128;sum+=v*v;}
    const rms=Math.sqrt(sum/data.length);const level=Math.min(100,Math.max(0,(rms*450)-2));
    $("meterfill").style.width=level+"%";
    if(joined)socket.emit("player:voice",level);
    raf=requestAnimationFrame(loop);
   };loop();
  }catch(e){$("playerstatus").textContent="Не удалось включить микрофон. Разреши доступ в настройках браузера.";}
 };
 window.addEventListener("pagehide",()=>{if(raf)cancelAnimationFrame(raf);if(micStream)micStream.getTracks().forEach(t=>t.stop());});
}