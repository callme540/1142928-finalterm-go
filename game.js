(() => {
  'use strict';
  const SIZE = 9, EMPTY = 0, BLACK = 1, WHITE = -1, KOMI = 6.5;
  const LETTERS = ['A','B','C','D','E','F','G','H','J'];
  const canvas = document.querySelector('#board');
  const ctx = canvas.getContext('2d');
  const ui = Object.fromEntries(['status','moveNum','blackCaptures','whiteCaptures','blackPlayer','whitePlayer','lastMove','toast'].map(id => [id, document.getElementById(id)]));
  const emptyBoard = () => Array.from({length: SIZE}, () => Array(SIZE).fill(EMPTY));
  const clone = b => b.map(row => row.slice());
  let state = { board: emptyBoard(), turn: BLACK, captures: {1:0,'-1':0}, passes:0, aiPasses:0, moves:0, previous:null, last:null, ended:false };
  let undoStack = [], hover = null, hintMove=null, audio = null, musicTimer = null, soundOn = true;
  let config={name:'棋手',mode:'local',difficulty:'easy',hints:true,boardColor:'honey',stoneColor:'classic'},aiBusy=false;
  const neighbors = (x,y) => [[x+1,y],[x-1,y],[x,y+1],[x,y-1]].filter(([a,b]) => a>=0&&a<SIZE&&b>=0&&b<SIZE);

  // Flood fill a connected string and count distinct liberties (shared liberties count once).
  function inspectString(board,x,y){
    const color=board[y][x], queue=[[x,y]], stones=[], seen=new Set(), liberties=new Set();
    while(queue.length){const [a,b]=queue.pop(), key=b*SIZE+a;if(seen.has(key))continue;seen.add(key);stones.push([a,b]);
      for(const [nx,ny] of neighbors(a,b)){const cell=board[ny][nx], k=ny*SIZE+nx;if(cell===EMPTY)liberties.add(k);else if(cell===color&&!seen.has(k))queue.push([nx,ny]);}}
    return {stones,liberties:liberties.size};
  }
  function positionKey(board){return board.map(r=>r.join(',')).join(';');}
  function save(){undoStack.push({board:clone(state.board),turn:state.turn,captures:{...state.captures},passes:state.passes,aiPasses:state.aiPasses,moves:state.moves,previous:state.previous,last:state.last&&{...state.last},ended:state.ended});}

  function play(x,y,byAI=false){
    if(state.ended||state.board[y][x]!==EMPTY||aiBusy&&!byAI||config.mode==='ai'&&state.turn===WHITE&&!byAI)return;
    const next=clone(state.board); next[y][x]=state.turn; let taken=0;
    const adjacent=new Set();
    for(const [a,b] of neighbors(x,y)) if(next[b][a]===-state.turn) adjacent.add(b*SIZE+a);
    for(const k of adjacent){const a=k%SIZE,b=Math.floor(k/SIZE);if(next[b][a]!==-state.turn)continue;const group=inspectString(next,a,b);if(group.liberties===0){for(const [gx,gy] of group.stones)next[gy][gx]=EMPTY;taken+=group.stones.length;}}
    if(inspectString(next,x,y).liberties===0){toast('自殺手：落子後己方棋串沒有氣');return;}
    // Simple ko: reject an immediate one-stone recreation of the position before the last move.
    if(state.previous && positionKey(next)===state.previous){toast('劫：須先在別處應一手才能回提');return;}
    save();state.previous=positionKey(state.board);state.board=next;state.captures[String(state.turn)]+=taken;state.turn=-state.turn;state.passes=0;state.moves++;state.last={x,y,color:-state.turn};playSound('stone');render();if(config.mode==='ai'&&state.turn===WHITE&&!state.ended)window.setTimeout(aiMove,420);
  }
  function updateHint(){hintMove=null;const panel=document.querySelector('#hintPanel');panel.hidden=!config.hints||state.ended||(config.mode==='ai'&&state.turn===WHITE);if(panel.hidden){draw();return;}let best=-Infinity;for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++)if(state.board[y][x]===EMPTY){const b=clone(state.board);b[y][x]=state.turn;let captured=0;for(const[a,z]of neighbors(x,y))if(b[z][a]===-state.turn){const g=inspectString(b,a,z);if(!g.liberties){captured+=g.stones.length;g.stones.forEach(([gx,gy])=>b[gy][gx]=EMPTY);}}if(!inspectString(b,x,y).liberties||state.previous&&positionKey(b)===state.previous)continue;let near=0;for(const[a,z]of neighbors(x,y))if(state.board[z][a])near++;const center=4-Math.max(Math.abs(4-x),Math.abs(4-y)),value=captured*12+near*1.5+center*.12;if(value>best){best=value;hintMove={x,y,captured};}}const text=document.querySelector('#hintText');text.textContent=hintMove?hintMove.captured?`建議落於 ${LETTERS[hintMove.x]}${SIZE-hintMove.y}，可提 ${hintMove.captured} 子。`:`建議落於 ${LETTERS[hintMove.x]}${SIZE-hintMove.y}，先連結棋形並保持氣。`:'目前沒有合法落點，考慮虛手。';draw();}
  function endGame(){if(state.ended||aiBusy||(config.mode==='ai'&&state.turn===WHITE))return;if(state.passes<1){toast('先虛手或與對手確認，再結束計分');return;}state.ended=true;render();showScore();}
  function pass(byAI=false){if(state.ended||aiBusy||(!byAI&&config.mode==='ai'&&state.turn===WHITE))return;if(byAI){state.aiPasses++;const tally=score();if(state.aiPasses>=3&&tally.black-tally.white>=20){aiResign();return;}}save();state.previous=positionKey(state.board);state.last=null;state.passes++;state.turn=-state.turn;state.moves++;playSound('pass');if(state.passes>=2){state.ended=true;render();showScore();}else{render();if(config.mode==='ai'&&state.turn===WHITE)window.setTimeout(aiMove,420);}}
  function score(){
    const owned={1:0,'-1':0},seen=new Set();
    for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++)if(state.board[y][x]===EMPTY&&!seen.has(y*SIZE+x)){
      const q=[[x,y]],region=[],border=new Set();seen.add(y*SIZE+x);
      while(q.length){const [a,b]=q.pop();region.push([a,b]);for(const [nx,ny] of neighbors(a,b)){const c=state.board[ny][nx],k=ny*SIZE+nx;if(c===EMPTY&&!seen.has(k)){seen.add(k);q.push([nx,ny]);}else if(c!==EMPTY)border.add(c);}}
      if(border.size===1){const c=[...border][0];owned[String(c)]+=region.length;}
    }
    const black=owned['1']+state.board.flat().filter(v=>v===BLACK).length;
    const white=owned['-1']+state.board.flat().filter(v=>v===WHITE).length+KOMI;
    return {black,white,territory:owned};
  }
  function showScore(){const s=score(),result=document.querySelector('#result');document.querySelector('#finalBlack').textContent=s.black.toFixed(1).replace('.0','');document.querySelector('#finalWhite').textContent=s.white.toFixed(1).replace('.0','');const title=document.querySelector('#winnerTitle'),note=document.querySelector('#winnerNote');if(s.black>s.white){title.textContent='黑方勝';note.textContent=`黑方以 ${(s.black-s.white).toFixed(1)} 子領先`;}else if(s.white>s.black){title.textContent='白方勝';note.textContent=`白方以 ${(s.white-s.black).toFixed(1)} 子領先`;}else{title.textContent='平手';note.textContent='雙方分數相同';}result.classList.add('show');}
  function resign(){if(state.ended||aiBusy||(config.mode==='ai'&&state.turn===WHITE))return;if(!window.confirm(`${state.turn===BLACK?config.name:'白方'}確定認輸？`))return;state.ended=true;render();const winner=-state.turn;document.querySelector('#winnerTitle').textContent=winner===BLACK?'黑方勝':'白方勝';document.querySelector('#winnerNote').textContent=`${state.turn===BLACK?config.name:'白方'}認輸`;document.querySelector('#finalBlack').textContent='—';document.querySelector('#finalWhite').textContent='—';document.querySelector('.komi-note').textContent='本局以認輸結束';document.querySelector('#result').classList.add('show');}

  function geometry(){const w=canvas.clientWidth,p=w*.065;return {w,p,step:(w-2*p)/(SIZE-1)};}
  function drawStone(x,y,color,alpha=1){const {p,step}=geometry(),cx=p+x*step,cy=p+y*step,r=step*.43,g=ctx.createRadialGradient(cx-r*.33,cy-r*.4,r*.05,cx,cy,r);
    const palettes={classic:[['#626760','#30342f','#111511'],['#fff','#f1eee5','#cbc6ba']],ink:[['#596d5e','#26382c','#142219'],['#fffdf4','#eee9d7','#c9c2ad']],plum:[['#74536e','#39263b','#1e1522'],['#fff','#f0e9f1','#c9bdcc']]},colors=palettes[config.stoneColor]||palettes.classic,st=color===BLACK?colors[0]:colors[1];g.addColorStop(0,st[0]);g.addColorStop(.55,st[1]);g.addColorStop(1,st[2]);
    ctx.save();ctx.globalAlpha=alpha;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle=g;ctx.shadowColor='#49391e55';ctx.shadowBlur=5;ctx.shadowOffsetY=2;ctx.fill();ctx.restore();}
  function draw(){const {w,p,step}=geometry();if(!w)return;ctx.clearRect(0,0,w,w);const wood=ctx.createLinearGradient(0,0,w,w);wood.addColorStop(0,'#e8cd91');wood.addColorStop(1,'#dcb96f');ctx.fillStyle=wood;ctx.fillRect(0,0,w,w);
    const boardColors={honey:['#e8cd91','#dcb96f','#80663b'],dark:['#80664d','#604a38','#34271f'],jade:['#9cb6a1','#75917c','#385246']},bc=boardColors[config.boardColor]||boardColors.honey;wood.addColorStop(0,bc[0]);wood.addColorStop(1,bc[1]);ctx.fillStyle=wood;ctx.fillRect(0,0,w,w);ctx.strokeStyle=bc[2];ctx.lineWidth=Math.max(1,w/650);for(let i=0;i<SIZE;i++){const q=p+i*step;ctx.beginPath();ctx.moveTo(p,q);ctx.lineTo(w-p,q);ctx.stroke();ctx.beginPath();ctx.moveTo(q,p);ctx.lineTo(q,w-p);ctx.stroke();}
    for(const x of [2,4,6])for(const y of [2,4,6]){ctx.beginPath();ctx.arc(p+x*step,p+y*step,Math.max(2,w*.006),0,Math.PI*2);ctx.fillStyle='#715832';ctx.fill();}
    if(hintMove&&state.board[hintMove.y][hintMove.x]===EMPTY){const hx=p+hintMove.x*step,hy=p+hintMove.y*step;ctx.beginPath();ctx.arc(hx,hy,step*.18,0,Math.PI*2);ctx.strokeStyle='#8a6b2e';ctx.lineWidth=Math.max(2,w*.006);ctx.stroke();}if(hover&&state.board[hover.y][hover.x]===EMPTY&&!state.ended)drawStone(hover.x,hover.y,state.turn,.34);
    for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++)if(state.board[y][x])drawStone(x,y,state.board[y][x]);
    if(state.last){const cx=p+state.last.x*step,cy=p+state.last.y*step;ctx.beginPath();ctx.arc(cx,cy,Math.max(2.5,w*.012),0,Math.PI*2);ctx.fillStyle=state.last.color===BLACK?'#eee2c5':'#61785f';ctx.fill();}}
  function update(){ui.status.textContent=state.ended?'棋局結束 · 雙方虛手':aiBusy?'AI 思考中…':state.turn===BLACK?'黑棋回合':'白棋回合';document.querySelector('#passBtn').disabled=state.ended||aiBusy||(config.mode==='ai'&&state.turn===WHITE);document.querySelector('#undoBtn').disabled=!undoStack.length||aiBusy;ui.moveNum.textContent=String(state.moves).padStart(2,'0');ui.blackCaptures.textContent=state.captures['1'];ui.whiteCaptures.textContent=state.captures['-1'];ui.blackPlayer.classList.toggle('active',!state.ended&&state.turn===BLACK);ui.whitePlayer.classList.toggle('active',!state.ended&&state.turn===WHITE);
    ui.lastMove.textContent=state.last?`${state.last.color===BLACK?'黑':'白'}方落於 ${LETTERS[state.last.x]}${SIZE-state.last.y}`:state.passes?`${state.passes===2?'雙方已虛手':'對手'} · 虛手`:'等待第一手落子';draw();}
  function render(){update();updateHint();}
  function aiResign(){state.ended=true;aiBusy=false;render();document.querySelector('#winnerTitle').textContent='黑方勝';document.querySelector('#winnerNote').textContent='AI 評估局勢後認輸';document.querySelector('#finalBlack').textContent='勝';document.querySelector('#finalWhite').textContent='認輸';document.querySelector('.komi-note').textContent='AI 已判定局勢無法挽回';document.querySelector('#result').classList.add('show');}
  function aiMove(){if(aiBusy||state.ended||state.turn!==WHITE)return;aiBusy=true;ui.status.textContent='AI 思考中…';const current=score(),lead=current.white-current.black,resignMargin=config.difficulty==='easy'?34:config.difficulty==='hard'?25:19;if(state.moves>=42&&lead < -resignMargin){aiResign();return;}const candidates=[];for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++)if(state.board[y][x]===EMPTY){const b=clone(state.board);b[y][x]=WHITE;let captured=0;for(const[a,z]of neighbors(x,y))if(b[z][a]===BLACK){const g=inspectString(b,a,z);if(!g.liberties){captured+=g.stones.length;g.stones.forEach(([gx,gy])=>b[gy][gx]=EMPTY);}}if(!inspectString(b,x,y).liberties)continue;if(state.previous&&positionKey(b)===state.previous)continue;const center=4-Math.max(Math.abs(4-x),Math.abs(4-y)),friendly=neighbors(x,y).filter(([a,z])=>b[z][a]===WHITE).length,enemy=neighbors(x,y).filter(([a,z])=>b[z][a]===BLACK).length;let value=center*.55+friendly*.9+enemy*.45+captured*3+Math.random()*.35;if(config.difficulty==='hard')value+=center*.3+friendly*.4;if(config.difficulty==='hell')value+=center*.6+friendly*.7+enemy*.5+candidates.length*.0001;candidates.push({x,y,value});}if(candidates.length){candidates.sort((a,b)=>b.value-a.value);const best=candidates[0],passTurn=state.moves>=34&&best.value<(config.difficulty==='easy'?1.05:config.difficulty==='hard'?.72:.42);if(passTurn){aiBusy=false;pass(true);return;}const pick=config.difficulty==='easy'?candidates[Math.floor(Math.random()*Math.min(12,candidates.length))]:best;aiBusy=false;play(pick.x,pick.y,true);}else{aiBusy=false;pass(true);}}
  let toastTimer;function toast(text){ui.toast.textContent=text;ui.toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>ui.toast.classList.remove('show'),2300);}
  function coordinates(e){const r=canvas.getBoundingClientRect(),{p,step}=geometry(),x=Math.round((e.clientX-r.left-p)/step),y=Math.round((e.clientY-r.top-p)/step);return x>=0&&x<SIZE&&y>=0&&y<SIZE?{x,y}:null;}
  canvas.addEventListener('pointermove',e=>{hover=coordinates(e);draw();});canvas.addEventListener('pointerleave',()=>{hover=null;draw();});canvas.addEventListener('click',e=>{const c=coordinates(e);if(c)play(c.x,c.y);});
  document.querySelector('#passBtn').onclick=pass;
  document.querySelector('#finishBtn').onclick=endGame;
  document.querySelector('#resignBtn').onclick=resign;
  document.querySelector('#undoBtn').onclick=()=>{if(!undoStack.length){toast('目前沒有可悔的棋');return;}let old=undoStack.pop();if(config.mode==='ai'&&state.moves>=2&&undoStack.length){old=undoStack.pop();}state=old;state.ended=false;document.querySelector('#result').classList.remove('show');render();};
  document.querySelector('#resetBtn').onclick=()=>{state={board:emptyBoard(),turn:BLACK,captures:{1:0,'-1':0},passes:0,aiPasses:0,moves:0,previous:null,last:null,ended:false};undoStack=[];render();toast('新棋局開始，黑棋先行');};
  function playSound(kind){if(!soundOn)return;try{audio??=new(window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume();const o=audio.createOscillator(),g=audio.createGain();o.type='sine';o.frequency.value=kind==='stone'?175:310;g.gain.setValueAtTime(.0001,audio.currentTime);g.gain.exponentialRampToValueAtTime(kind==='stone'?.1:.06,audio.currentTime+.015);g.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+.2);o.connect(g);g.connect(audio.destination);o.start();o.stop(audio.currentTime+.22);}catch{}}
  function startMusic(){if(!audio||musicTimer||!soundOn)return;const notes=[196,246.94,293.66,246.94,174.61,220,261.63,220];let i=0;musicTimer=setInterval(()=>{if(!soundOn)return;const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=notes[i++%notes.length];g.gain.value=.008;o.connect(g);g.connect(audio.destination);o.start();g.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+1.2);o.stop(audio.currentTime+1.25);},1100);}
  document.querySelector('#soundToggle').onclick=()=>{soundOn=!soundOn;document.querySelector('#soundLabel').textContent=soundOn?'聲音開啟':'聲音關閉';document.querySelector('#soundIcon').textContent=soundOn?'♫':'♪';if(!soundOn){clearInterval(musicTimer);musicTimer=null;}else{audio??=new(window.AudioContext||window.webkitAudioContext)();audio.resume();playSound('pass');startMusic();}};
  const welcome=document.querySelector('#welcome'),setup=document.querySelector('#setup');document.querySelector('#enterBtn').onclick=()=>{welcome.classList.add('leaving');setTimeout(()=>{welcome.hidden=true;setup.classList.add('open');},650);};document.querySelector('#closeSetup').onclick=()=>setup.classList.remove('open');document.querySelector('#mode').onchange=e=>document.querySelector('#difficultyField').classList.toggle('disabled',e.target.value!=='ai');document.querySelector('#mode').dispatchEvent(new Event('change'));
  document.querySelector('#startGame').onclick=()=>{config={name:document.querySelector('#playerName').value.trim()||'棋手',mode:document.querySelector('#mode').value,difficulty:document.querySelector('#difficulty').value,hints:document.querySelector('#hints').checked,boardColor:document.querySelector('#boardColor').value,stoneColor:document.querySelector('#stoneColor').value};document.querySelector('#blackPlayer strong').textContent=config.name;document.querySelector('#whitePlayer strong').textContent=config.mode==='ai'?`AI · ${config.difficulty==='easy'?'簡單':config.difficulty==='hard'?'困難':'地獄'}`:'白方';document.body.dataset.board=config.boardColor;setup.classList.remove('open');render();if(config.hints)toast('提示：優先在中央與己方棋串附近佈局');};
  document.querySelector('#resultClose').onclick=()=>document.querySelector('#result').classList.remove('show');document.querySelector('#resultNewGame').onclick=()=>{document.querySelector('#result').classList.remove('show');document.querySelector('#resetBtn').click();};
  function resizeCanvas(){const rect=canvas.getBoundingClientRect(),dpr=window.devicePixelRatio||1;canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);draw();}
  new ResizeObserver(resizeCanvas).observe(canvas);render();
})();
