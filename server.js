const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const PORT = process.env.PORT || 3000;
app.use(express.static("public"));

const rooms = new Map();
const makeCode = () => String(Math.floor(1000 + Math.random() * 9000));
const cleanName = s => String(s || "Гонщик").trim().slice(0, 18) || "Гонщик";

function publicRoom(room) {
  return {
    code: room.code, state: room.state, track: room.track,
    sensitivity: room.sensitivity,
    players: [...room.players.values()].map(p => ({
      id:p.id, name:p.name, progress:p.progress, level:p.level,
      bot:p.bot, finished:p.finished, place:p.place
    }))
  };
}
function broadcast(room) { io.to(room.code).emit("state", publicRoom(room)); }

io.on("connection", socket => {
  socket.on("host:create", (_, cb) => {
    let code = makeCode();
    while (rooms.has(code)) code = makeCode();
    const room = { code, host: socket.id, players: new Map(), state:"lobby",
      track:"normal", sensitivity:"normal", startedAt:0, finishOrder:[] };
    rooms.set(code, room);
    socket.join(code);
    socket.data.room = code; socket.data.role = "host";
    cb?.({ok:true, code, state:publicRoom(room)});
  });

  socket.on("host:rejoin", ({code, key}, cb) => {
    const room = rooms.get(String(code));
    if (!room) return cb?.({ok:false, error:"Комната не найдена"});
    // A lightweight reconnect token is used for the host browser session.
    if (room.hostKey && room.hostKey !== key) return cb?.({ok:false, error:"Неверный ключ ведущего"});
    room.host = socket.id; room.hostKey ||= key || crypto.randomBytes(12).toString("hex");
    socket.join(room.code); socket.data.room=room.code; socket.data.role="host";
    cb?.({ok:true, code:room.code, key:room.hostKey, state:publicRoom(room)});
  });

  socket.on("player:join", ({code,name}, cb) => {
    const room = rooms.get(String(code || "").trim());
    if (!room) return cb?.({ok:false,error:"Неверный PIN-код"});
    if (room.players.size >= 150) return cb?.({ok:false,error:"В комнате уже 150 участников"});
    const id = socket.id;
    room.players.set(id,{id,name:cleanName(name),progress:0,level:0,bot:false,finished:false,place:null});
    socket.join(room.code); socket.data.room=room.code; socket.data.role="player";
    cb?.({ok:true, id, code:room.code});
    broadcast(room);
  });

  socket.on("player:voice", level => {
    const room=rooms.get(socket.data.room); if (!room || socket.data.role!=="player") return;
    const p=room.players.get(socket.id); if (!p || room.state!=="race" || p.finished) return;
    p.level=Math.max(0,Math.min(100,Number(level)||0));
    // Voice energy is converted into a smooth speed multiplier.
    const threshold = room.sensitivity==="high" ? 7 : room.sensitivity==="low" ? 19 : 12;
    const power = Math.max(0,(p.level-threshold)/(100-threshold));
    p.progress=Math.min(100,p.progress + (0.10 + power*1.65));
    if (p.progress>=100) {
      p.finished=true; p.level=0; p.place=++room.finishOrder.length;
      room.finishOrder.push(p.id);
      io.to(room.code).emit("finish", {id:p.id,place:p.place,name:p.name});
      if ([...room.players.values()].every(x=>x.finished || x.bot)) room.state="results";
    }
    broadcast(room);
  });

  socket.on("host:setting", ({track,sensitivity}) => {
    const room=rooms.get(socket.data.room); if(!room || socket.data.role!=="host") return;
    if(["short","normal","long"].includes(track)) room.track=track;
    if(["low","normal","high"].includes(sensitivity)) room.sensitivity=sensitivity;
    broadcast(room);
  });
  socket.on("host:bots", count => {
    const room=rooms.get(socket.data.room); if(!room || socket.data.role!=="host") return;
    const n=Math.max(0,Math.min(50,Number(count)||0));
    for(let i=0;i<n && room.players.size<150;i++){
      const id="bot-"+crypto.randomUUID();
      room.players.set(id,{id,name:"Бот "+(i+1),progress:0,level:0,bot:true,finished:false,place:null});
    }
    broadcast(room);
  });
  socket.on("host:removeBots", () => {
    const room=rooms.get(socket.data.room); if(!room || socket.data.role!=="host") return;
    for(const [id,p] of room.players) if(p.bot) room.players.delete(id);
    broadcast(room);
  });
  socket.on("host:start", () => {
    const room=rooms.get(socket.data.room); if(!room || socket.data.role!=="host") return;
    room.state="countdown"; room.finishOrder=[];
    for(const p of room.players.values()){p.progress=0;p.level=0;p.finished=false;p.place=null;}
    broadcast(room);
    setTimeout(()=>{
      if(!rooms.has(room.code)) return;
      room.state="race"; room.startedAt=Date.now(); broadcast(room);
      // Bots move at varied, human-like speeds.
      const interval=setInterval(()=>{
        if(room.state!=="race"){clearInterval(interval);return;}
        for(const p of room.players.values()) if(p.bot && !p.finished){
          p.progress=Math.min(100,p.progress+0.45+Math.random()*0.9);
          if(p.progress>=100){p.finished=true;p.place=++room.finishOrder.length;}
        }
        if([...room.players.values()].every(p=>p.finished)) room.state="results";
        broadcast(room);
      },180);
    },3000);
  });
  socket.on("host:lobby", () => {
    const room=rooms.get(socket.data.room); if(!room || socket.data.role!=="host") return;
    room.state="lobby"; broadcast(room);
  });
  socket.on("disconnect", () => {
    const code=socket.data.room, room=rooms.get(code); if(!room) return;
    if(socket.data.role==="player"){room.players.delete(socket.id);broadcast(room);}
    if(socket.data.role==="host"){room.host=null;}
  });
});

server.listen(PORT, () => console.log(`Potusim running on ${PORT}`));