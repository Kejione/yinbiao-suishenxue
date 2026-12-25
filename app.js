"use strict";

const sounds = window.PHONEMES || [];
const recordings = Object.fromEntries(Object.entries(window.AUDIO_RECORDINGS || {}).filter(([,item])=>!item.synthetic));
const byId = Object.fromEntries(sounds.map(sound => [sound.id, sound]));
const main = document.querySelector('#main');
const nav = document.querySelector('#navigation');
const player = document.querySelector('#player');
const toast = document.querySelector('#toast');
const storageKey = 'ipa-study-progress-v1';
const groups = ['单元音', '双元音', '辅音'];
const modes = {listen:'听音选音标', read:'看音标选单词', contrast:'易混音辨析', mixed:'今日复习'};
const states = {new:'未学习', learning:'学习中', weak:'需巩固', mastered:'已掌握'};
const day = 86400000;

const paths = {
  home:'<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
  pen:'<path d="m15 4 5 5M4 20l4.8-1 12-12a2 2 0 0 0 0-2.8l-2-2a2 2 0 0 0-2.8 0L4.5 14.8 4 20z"/>',
  bars:'<path d="M5 20v-6M12 20V8M19 20V3" stroke-width="2.8"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/>',
  right:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
  chevron:'<path d="m9 5 7 7-7 7"/>',
  back:'<path d="M20 12H5m6-6-6 6 6 6"/>',
  play:'<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="currentColor" stroke-linejoin="round"/>',
  audio:'<path d="M4 10v4h4l5 5V5L8 10H4zM16 9a5 5 0 0 1 0 6m2-8a8 8 0 0 1 0 10"/>',
  check:'<path d="m5 12 4 4 10-10"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  cards:'<rect x="5" y="5" width="15" height="15" rx="2"/><path d="M16 2H5a3 3 0 0 0-3 3v11"/><path d="m11 9-3 6m7-6-3 6"/>',
  headphones:'<path d="M4 13V9a8 8 0 0 1 16 0v4M4 12h3v7H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 1-2zm16 0h-3v7h2a2 2 0 0 0 2-2v-3a2 2 0 0 0-1-2z"/>',
  book:'<path d="M12 5a8 8 0 0 0-8-2H3v16h1a8 8 0 0 1 8 2 8 8 0 0 1 8-2h1V3h-1a8 8 0 0 0-8 2zM12 5v16"/>',
  compare:'<path d="M4 7h16m-5-5 5 5-5 5M20 17H4m5-5-5 5 5 5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
};
function icon(name, size=23) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
}
function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
const e = escapeHTML;

function readState() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey));
    if (value && value.records && Array.isArray(value.history)) {
      return {accent:value.accent === 'us' ? 'us' : 'uk', records:value.records, history:value.history};
    }
  } catch (_) { /* A private browsing or cleared storage session starts fresh. */ }
  return {accent:'uk', records:{}, history:[]};
}
let state = readState();
let screen = 'home', currentId = null, session = null, sourceBack = 'progress';
let toastTimer, speakingButton = null, audioToken = 0;

function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); }
  catch (_) { notify('当前浏览器无法保存记录，请检查隐私模式或网站存储设置。'); }
}
function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3600);
}
function accentName(accent=state.accent) { return accent === 'uk' ? '英音' : '美音'; }
function available(accent=state.accent) { return sounds.filter(sound => !!sound[accent]); }
function keyFor(id, accent=state.accent) { return `${accent}:${id}`; }
function record(id, accent=state.accent) {
  return state.records[keyFor(id, accent)] || {seen:false, attempts:0, correct:0, streak:0, wrong:0, due:0, last:0};
}
function statusOf(id, accent=state.accent) {
  const item=record(id,accent);
  if (!item.seen && !item.attempts) return 'new';
  if (item.streak >= 3 && item.attempts >= 3) return 'mastered';
  if (item.attempts > 0 && (item.lastCorrect === false || item.wrong >= 2 && item.streak === 0)) return 'weak';
  return 'learning';
}
function markSeen(id, accent=state.accent) {
  if (!byId[id]?.[accent]) return;
  const item=record(id,accent);
  if (!item.seen) { state.records[keyFor(id,accent)] = {...item, seen:true}; persist(); }
}
function updateAnswer(question, correct) {
  const item={...record(question.id, question.accent)};
  const now=Date.now();
  item.seen=true;
  item.attempts++;
  item.last=now;
  item.lastCorrect=correct;
  if (correct) {
    item.correct++;
    item.streak++;
    const intervals=[0, 1, 3, 7, 14, 30];
    item.due=now+intervals[Math.min(item.streak, intervals.length-1)]*day;
  } else {
    item.wrong++;
    item.streak=0;
    item.due=now;
  }
  state.records[keyFor(question.id,question.accent)]=item;
  state.history.push({id:question.id, accent:question.accent, mode:question.mode, correct, time:now});
  if (state.history.length > 1500) state.history = state.history.slice(-1500);
  persist();
}
function stats(accent=state.accent) {
  const list=available(accent);
  const counts={new:0,learning:0,weak:0,mastered:0};
  let attempts=0,correct=0;
  for (const sound of list) {
    counts[statusOf(sound.id,accent)]++;
    const item=record(sound.id,accent);
    attempts+=item.attempts; correct+=item.correct;
  }
  return {counts, total:list.length, attempts, correct, learned:list.length-counts.new,
    percent:list.length ? Math.round(counts.mastered/list.length*100) : 0};
}
function dueSounds(accent=state.accent) {
  const now=Date.now();
  return available(accent).filter(sound=>{
    const value=record(sound.id,accent);
    return value.seen && value.due <= now;
  }).sort((a,b)=> {
    const ar=record(a.id,accent), br=record(b.id,accent);
    return Number(br.lastCorrect===false)-Number(ar.lastCorrect===false) || ar.due-br.due || br.wrong-ar.wrong;
  });
}
function rankedSounds(accent=state.accent) {
  const due=dueSounds(accent);
  const used=new Set(due.map(s=>s.id));
  const remaining=available(accent).filter(s=>!used.has(s.id));
  remaining.sort((a,b)=>{
    const ar=record(a.id,accent),br=record(b.id,accent);
    return Number(ar.seen)-Number(br.seen) || ar.due-br.due || ar.attempts-br.attempts;
  });
  return [...due,...remaining];
}
function todayCount(accent=state.accent) {
  const start=new Date();start.setHours(0,0,0,0);
  return state.history.filter(x=>x.accent===accent && x.time>=+start).length;
}

function accentSwitch() {
  return `<div class="accent-switch" role="group" aria-label="切换发音"><button data-action="accent" data-accent="uk" aria-pressed="${state.accent==='uk'}">英音</button><button data-action="accent" data-accent="us" aria-pressed="${state.accent==='us'}">美音</button></div>`;
}
function getSymbol(sound,accent=state.accent) { return sound[accent] || sound[accent==='uk'?'us':'uk']; }
function slash(symbol) { return `/${e(symbol)}/`; }
function subHeader(title, action='back') {
  return `<header class="subheader"><button class="icon-button" data-action="${action}" aria-label="返回">${icon('back',24)}</button><h1>${e(title)}</h1><span></span></header>`;
}
function progressBar(percent) { return `<div class="meter" role="progressbar" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><span style="width:${percent}%"></span></div>`; }
function renderNavigation() {
  const active=screen==='detail'||screen==='sources'&&sourceBack==='detail'?'map':screen==='quiz'||screen==='result'?'practice':screen==='sources'?'progress':screen;
  const tabs=[['home','首页',icon('home')],['map','音标','<span class="nav-ipa ipa">ɑː</span>'],['practice','练习',icon('pen')],['progress','进度',icon('bars')]];
  nav.innerHTML=tabs.map(([page,label,glyph])=>`<button class="nav-button ${page===active?'active':''}" data-action="nav" data-page="${page}" ${page===active?'aria-current="page"':''}>${glyph}<span>${label}</span></button>`).join('');
}
function renderHome() {
  const info=stats(), due=dueSounds(), next=rankedSounds().slice(0,2);
  return `<header class="header"><h1>音标随身学</h1>${accentSwitch()}</header>
  <section class="review-hero"><div class="hero-label">${icon('calendar',28)} 今日复习</div>
  <div class="hero-main"><div class="review-number"><b>${due.length}</b>个待复习</div><svg class="review-illustration" viewBox="0 0 100 85" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><rect x="28" y="18" width="57" height="53" rx="7" transform="rotate(7 28 18)"/><rect x="17" y="27" width="60" height="51" rx="7"/><path d="M67 4V13M78 7l-4 9M87 15l-8 5"/></g><text x="47" y="60" fill="white" text-anchor="middle" font-size="24" font-family="sans-serif">/ɪ/</text></svg></div>
  <p class="hero-note">${due.length?'优先巩固薄弱音标，继续今天的学习。':'今天已答 '+todayCount()+' 题 · 随时可以开启新练习'}</p>
  <button class="hero-button" data-action="practice-start" data-mode="mixed">${due.length?'开始复习':'开始练习'} ${icon('right',24)}</button></section>
  <section class="panel progress-panel"><div class="panel-head"><h2>${icon('bars',24)} 我的学习</h2><small>音标掌握进度</small></div>${progressBar(info.percent)}<div class="meter-label"><span>已掌握 ${info.counts.mastered} / ${info.total}</span><b>${info.percent}%</b></div></section>
  <section class="section"><h2 class="section-title">${icon('play',22)} 继续学习</h2><div class="continue-grid">${next.map(sound=>`<button class="continue-card" data-action="detail" data-id="${sound.id}"><span class="ipa">${slash(sound[state.accent])}</span><small>${e(sound.name)}</small><span class="chevron">${icon('chevron',19)}</span></button>`).join('')}</div></section>
  <button class="secondary" data-action="nav" data-page="map">查看完整音标地图 ${icon('right',19)}</button>`;
}
function renderChart() {
  const rows=available();
  return `<header class="header chart-header"><h1>音标地图</h1><span class="muted">${rows.length} 个音</span></header><div class="chart-accent">${accentSwitch()}</div>
    ${groups.map(group=>`<section class="section"><h2 class="section-title group-title">${group}</h2><div class="tile-grid">${rows.filter(sound=>sound.group===group).map(sound=>{const status=statusOf(sound.id);return `<button class="phoneme-tile" data-action="detail" data-id="${sound.id}" aria-label="${slash(sound[state.accent])} ${states[status]}"><span class="ipa">${slash(sound[state.accent])}</span><span class="tile-state"><i class="dot ${status}"></i>${states[status]}</span></button>`;}).join('')}</div></section>`).join('')}
    <div class="legend">${Object.entries(states).map(([key,label])=>`<span><i class="dot ${key}"></i>${label}</span>`).join('')}</div>`;
}

// A simplified articulatory schematic. It conveys relative position, not anatomy.
function mouthDiagram(sound,accent=state.accent) {
  let kind=sound.kind;
  if (sound.id==='er' && accent==='us') kind='central-r';
  const tonguePositions={
    'front-high':[45,42],'front-near':[49,51],'front-mid':[49,62],'front-low':[51,73],
    'central-low':[67,75],'central-mid':[67,57],'central-r':[65,50],
    'back-low':[88,76],'back-low-round':[88,75],'back-mid-round':[88,58],
    'back-near-round':[88,49],'back-high-round':[88,42],
    'glide-front-up':[49,60],'glide-open-front':[63,74],'glide-round-front':[86,61],
    'glide-mid-back':[68,58],'glide-open-back':[63,74],'glide-center':[51,51],
  };
  const contact={bilabial:[23,66],labiodental:[34,65],dental:[40,57],alveolar:[48,46],
    'alveolar-gap':[48,46],postalveolar:[57,43],'postalveolar-stop':[57,43],velar:[90,48],palatal:[73,40],glottal:[103,92]};
  const glides={'glide-front-up':[49,39],'glide-open-front':[49,39],'glide-round-front':[49,39],
    'glide-mid-back':[89,44],'glide-open-back':[89,44],'glide-center':[67,59]};
  const tongue=tonguePositions[kind] || [67,65];
  const lipRound=kind.includes('round')||kind.includes('back-high')||kind==='glide-mid-back'||kind==='glide-open-back';
  const point=contact[kind] || tongue;
  const tonguePath=`M36 72 Q${tongue[0]-12} ${tongue[1]+4} ${tongue[0]} ${tongue[1]} Q${tongue[0]+15} ${tongue[1]-4} 94 76 L101 107 Q79 100 60 90 Q48 85 37 83Z`;
  return `<svg class="diagram" viewBox="0 0 126 132" role="img" aria-label="${e(sound.name)}的发音位置简图">
    <rect x="4" y="10" width="117" height="112" rx="19" fill="#f8e7df"/>
    <path d="M40 8Q30 19 24 30L17 43Q16 48 24 51L27 55Q18 59 23 65L19 70Q15 76 25 79L29 86L42 93Q50 99 52 125" fill="none" stroke="#354345" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M33 54Q47 31 74 33Q106 35 106 64L109 109" stroke="#354345" stroke-width="2.2" fill="#fff9f4" stroke-linecap="round"/>
    <path d="M34 64Q43 56 49 59L46 66L37 68" fill="#fefefe" stroke="#8b8c87" stroke-width="1.2"/>
    <path d="${tonguePath}" fill="#d99a9d" stroke="#795e61" stroke-width="1.4"/>
    <path d="M31 70Q27 72 26 78" fill="none" stroke="#805b5f" stroke-width="1.5"/>
    ${lipRound?'<ellipse cx="19" cy="68" rx="5" ry="9" fill="none" stroke="#087d70" stroke-width="2"/>':''}
    <circle cx="${point[0]}" cy="${point[1]}" r="5" fill="#0a8779" stroke="#fff" stroke-width="1.6"/>
    ${glides[kind]?`<path d="M${point[0]} ${point[1]}Q${(point[0]+glides[kind][0])/2} ${Math.min(point[1],glides[kind][1])-5} ${glides[kind][0]} ${glides[kind][1]}" stroke="#087d70" stroke-width="2" fill="none" stroke-dasharray="3 2"/><circle cx="${glides[kind][0]}" cy="${glides[kind][1]}" r="3.7" fill="#fff" stroke="#087d70" stroke-width="1.8"/>`:''}
  </svg>`;
}
function audioButton(label,actionData,mini=false) {
  const attrs=Object.entries(actionData).map(([key,value])=>`data-${key}="${e(value)}"`).join(' ');
  return `<button class="${mini?'mini-play':'audio-play'}" data-action="play" ${attrs} aria-label="${e(label)}">${icon('play',mini?16:34)}</button>`;
}
function exampleAudioKey(accent,word) { return `${accent}:${word}`; }
function preferredExample(sound,accent=state.accent) {
  return sound.examples.find(x=>recordings[exampleAudioKey(accent,x[0])]) || sound.examples[0];
}
function isolatedRecording(sound,accent=state.accent) {
  const accentKey=`iso:${accent}:${sound.id}`;
  if(recordings[accentKey])return accentKey;
  const commonKey=`ipa:${sound.id}`;
  if(recordings[commonKey]&&(accent==='uk'||sound.uk?.replace('ː','')===sound.us||sound.id==='eh'))return commonKey;
  return null;
}
function dictionaryLink(word,accent,classes,label) {
  return `<a class="${classes}" href="https://dictionary.cambridge.org/dictionary/english/${encodeURIComponent(word)}" target="_blank" rel="noopener" aria-label="在剑桥词典听${accentName(accent)} ${e(word)}">${label}</a>`;
}
function playExample(word,accent) {
  const key=exampleAudioKey(accent,word);
  return recordings[key]?audioButton('播放'+accentName(accent)+word,{key},true):dictionaryLink(word,accent,'mini-play dict-audio',icon('right',16));
}
function renderDetail() {
  const sound=byId[currentId]; if (!sound) return renderChart();
  const accent=state.accent, index=accent==='uk'?1:2, symbol=getSymbol(sound), example=preferredExample(sound);
  const exampleKey=exampleAudioKey(accent,example[0]), isolatedKey=isolatedRecording(sound,accent);
  const mainKey=isolatedKey||(recordings[exampleKey]?exampleKey:null);
  const soundLabel=isolatedKey?(isolatedKey.startsWith('ipa:')?'独立发音 · 通用 IPA':`${accentName()}独立发音`):mainKey?`${accentName()}示范例词 · ${example[0]}`:`${accentName()}示范例词 · 词典播放`;
  const path=available(accent), position=path.findIndex(item=>item.id===sound.id);
  const next=position>=0?path[position+1]:null;
  return `${subHeader('音标学习')}<div class="detail-symbol ipa">${slash(symbol)}</div>
  ${!sound[accent]?`<p class="section-caption" style="text-align:center">${accentName()}中通常通过对应的音或卷舌组合表达，听下方例词对照。</p>`:''}
  <div class="sound-area">${mainKey?audioButton('播放'+soundLabel,{key:mainKey}):dictionaryLink(example[0],accent,'audio-play',icon('right',29))}
    <span class="sound-caption">${e(soundLabel)}</span><div class="detail-switch">${accentSwitch()}</div></div>
  <section class="panel tip-panel"><div>${mouthDiagram(sound)}<p class="diagram-caption">发音位置示意</p></div><div><h2>发音技巧</h2><p>${e(sound.tip)}</p></div></section>
  <section class="panel example-panel"><h2 class="marker-title">例词</h2>${sound.examples.map(x=>`<div class="example-row"><div class="example-word">${e(x[0])}<span class="example-translation">${e(x[3])}${recordings[exampleAudioKey(accent,x[0])]?'':' · 词典播放'}</span></div><span class="example-ipa ipa">${slash(x[index])}</span>${playExample(x[0],accent)}</div>`).join('')}</section>
  <section class="panel compare-panel"><h2 class="marker-title">英美发音对照</h2>${sound.examples.map(x=>`<div class="example-translation" style="margin:7px 0 2px">${e(x[0])}</div><div class="compare-row">${['uk','us'].map(a=>{
    const key=exampleAudioKey(a,x[0]), label=`<span>${accentName(a)}${recordings[key]?'':' · 词典'}<span class="ipa">${slash(x[a==='uk'?1:2])}</span></span>`;
    return recordings[key]?`<button class="compare-button" data-action="play" data-key="${key}" aria-label="播放${accentName(a)} ${e(x[0])}">${label}${icon('audio',18)}</button>`:dictionaryLink(x[0],a,'compare-button',label+icon('right',18));
  }).join('')}</div>`).join('')}</section>
  ${sound.confuse.length?`<section class="section"><h2 class="section-title">易混音标</h2><div class="tile-grid">${sound.confuse.filter(id=>byId[id]?.[accent]).map(id=>`<button class="phoneme-tile" data-action="detail" data-id="${id}"><span class="ipa">${slash(byId[id][accent])}</span><span class="tile-state">${e(states[statusOf(id)])}</span></button>`).join('')}</div></section>`:''}
  <div class="quiz-controls"><button class="primary" data-action="practice-start" data-mode="mixed" data-id="${sound.id}">开始练习 ${icon('right',22)}</button>${next?`<button class="secondary" data-action="detail" data-id="${next.id}">下一个音标 <span class="ipa">${slash(next[accent])}</span> ${icon('right',19)}</button>`:''}</div><p class="credit-note"><button class="small-link" data-action="sources">查看音频来源</button></p>`;
}

function renderPractice() {
  const items=[['listen','headphones','听示范音或例词，选择正确音标。'],['read','book','根据单词音标选择正确拼写。'],['contrast','compare','针对相近音标，练习听出细微差异。'],['mixed','clock','自动优先复习易错或到期的音标。']];
  return `<header class="header"><h1>专项练习</h1>${accentSwitch()}</header><section class="section"><p class="section-caption">每轮约 8 题，答错的内容会进入之后的复习。</p><div class="practice-list">${items.map(([mode,glyph,description])=>`<button class="mode-card" data-action="practice-start" data-mode="${mode}"><span class="mode-icon">${icon(glyph,25)}</span><span><h2>${modes[mode]}</h2><p>${description}</p></span>${icon('chevron',19)}</button>`).join('')}</div></section>`;
}
function shuffle(values) {
  const copy=[...values];
  for(let i=copy.length-1;i>0;i--) { const j=Math.floor(Math.random()*(i+1)); [copy[i],copy[j]]=[copy[j],copy[i]]; }
  return copy;
}
function unique(values,key) { const seen=new Set();return values.filter(value=>{const v=key(value);if(seen.has(v))return false;seen.add(v);return true;}); }
function questionFor(sound,mode,accent) {
  const index=accent==='uk'?1:2;
  const all=available(accent), example=preferredExample(sound,accent), symbol=sound[accent];
  if (!symbol || !example) return null;
  const exampleKey=exampleAudioKey(accent,example[0]);
  const exampleClip=!!recordings[exampleKey];
  const audioKey=exampleClip?exampleKey:isolatedRecording(sound,accent);
  if(!audioKey)mode='read';
  if (mode==='read') {
    const correct={value:example[0],text:example[0]};
    const others=unique(shuffle(all.filter(s=>s.id!==sound.id).flatMap(s=>s.examples)).filter(x=>x[index]!==example[index]&&x[0]!==example[0]),x=>x[0]);
    const choices=shuffle([correct,...others.slice(0,3).map(x=>({value:x[0],text:x[0]}))]);
    return {id:sound.id,mode,accent,example,choices,correct:correct.value,prompt:example[index],audioKey};
  }
  const distractable=s=>s?.[accent]&&s.id!==sound.id&&(!exampleClip||!example[index].includes(s[accent]));
  const similar=sound.confuse.map(id=>byId[id]).filter(distractable);
  const pool=unique([...shuffle(similar),...shuffle(all.filter(s=>s.group===sound.group&&distractable(s))),...shuffle(all.filter(distractable))],s=>s[accent]);
  const distractors=pool.slice(0,mode==='contrast'?1:3);
  if(!distractors.length)return questionFor(sound,'read',accent);
  const choices=shuffle([{value:sound.id,text:symbol},...distractors.map(s=>({value:s.id,text:s[accent]}))]);
  return {id:sound.id,mode,accent,example,choices,correct:sound.id,prompt:symbol,audioKey,exampleClip};
}
function buildSession(mode,focusId) {
  const accent=state.accent, ranked=rankedSounds(accent);
  const focus=focusId&&byId[focusId]?.[accent]?byId[focusId]:null;
  const focused=focus?[focus,...focus.confuse.map(id=>byId[id]).filter(s=>s?.[accent])]:[];
  const candidates=unique([...focused,...ranked],s=>s.id);
  const targets=(mode==='listen'||mode==='contrast'?candidates.filter(s=>isolatedRecording(s,accent)||s.examples.some(x=>recordings[exampleAudioKey(accent,x[0])])):candidates).slice(0,8);
  const questions=targets.map((sound,i)=>questionFor(sound,mode==='mixed'?['listen','read','contrast'][i%3]:mode,accent)).filter(Boolean);
  return {mode,accent,questions,index:0,answers:[],focusId};
}
function startPractice(mode,focusId) {
  if(!modes[mode])mode='mixed';
  session=buildSession(mode,focusId);
  if(!session.questions.length){notify('暂时没有可练习的题目。');return;}
  go('quiz');
}
function renderQuiz() {
  const q=session?.questions[session.index]; if(!q)return renderPractice();
  const answer=session.answers[session.index], answered=!!answer;
  const sound=byId[q.id], correctChoice=q.choices.find(x=>x.value===q.correct);
  const prompt=q.mode==='read'?`<div class="quiz-ipa ipa">${slash(q.prompt)}</div><h2>选择对应的英文单词</h2>`:`${audioButton('播放发音',{key:q.audioKey})}<h2>播放发音</h2><p>${q.exampleClip?(q.mode==='contrast'?'听例词，区分这两个音标':'听例词，选择其中的目标音标'):'听独立发音，选择对应的音标'}</p>`;
  const replay=q.audioKey?`<button class="secondary" data-action="play" data-key="${q.audioKey}">${icon('audio',19)} 再听一遍</button>`:dictionaryLink(q.example[0],q.accent,'secondary','在词典中听例词 '+icon('right',19));
  return `${subHeader(modes[q.mode])}<div class="quiz-meter">${progressBar(Math.round((session.index+(answered?1:0))/session.questions.length*100))}<span>${session.index+1} / ${session.questions.length}</span></div>
    <div class="quiz-prompt">${prompt}</div><div class="choice-grid">${q.choices.map(choice=>{let cls='';if(answered&&choice.value===q.correct)cls='right';else if(answered&&choice.value===answer.value)cls='wrong';return `<button class="choice ${q.mode==='read'?'word-choice':'ipa'} ${cls}" data-action="answer" data-value="${e(choice.value)}" ${answered?'disabled':''}>${q.mode==='read'?e(choice.text):slash(choice.text)}${cls?`<span class="choice-mark">${icon(cls==='right'?'check':'close',16)}</span>`:''}</button>`;}).join('')}</div>
    ${answered?`<div class="feedback ${answer.correct?'':'incorrect'}"><h3>${icon(answer.correct?'check':'close',19)} ${answer.correct?'回答正确！':'再巩固一下'}</h3><p>正确答案：<b>${q.mode==='read'?e(correctChoice.text):slash(correctChoice.text)}</b> · ${e(q.example[0])} ${slash(q.example[q.accent==='uk'?1:2])}。${e(sound.name)}。</p></div><div class="quiz-controls"><button class="primary" data-action="quiz-next">${session.index===session.questions.length-1?'查看本轮结果':'下一题'} ${icon('right',22)}</button>${replay}</div>`:`<p class="section-caption" style="text-align:center">选择一个答案后查看解析</p>`}`;
}
function renderResult() {
  if(!session)return renderPractice();
  const completed=session.answers.length, correct=session.answers.filter(x=>x.correct).length;
  const errors=session.answers.map((a,i)=>a.correct?null:session.questions[i]).filter(Boolean);
  return `${subHeader('练习完成')}<div class="quiz-result"><div class="result-icon">${icon('check',46)}</div><h2>完成本轮练习</h2><div class="result-number">${completed?Math.round(correct/completed*100):0}%</div><p class="muted">本轮正确率 · 学习记录已保存</p><div class="result-metrics"><div class="metric"><span>回答正确</span><b>${correct}</b><span>题</span></div><div class="metric"><span>需要巩固</span><b>${errors.length}</b><span>题</span></div></div></div>
    ${errors.length?`<section class="panel"><h2 class="marker-title">本轮错题</h2>${errors.map(q=>`<button class="wrong-row" data-action="detail" data-id="${q.id}"><span class="ipa">${slash(byId[q.id][q.accent])}</span><span><b>${e(q.example[0])}</b><small style="display:block">${e(byId[q.id].name)} · 已安排复习</small></span>${icon('chevron',18)}</button>`).join('')}</section>`:''}
    <div class="quiz-controls section"><button class="primary" data-action="nav" data-page="home">返回首页 ${icon('right',20)}</button><button class="secondary" data-action="practice-start" data-mode="${session.mode}">再练一轮</button></div>`;
}
function renderProgress() {
  const info=stats(), due=dueSounds();
  const weak=available().filter(sound=>record(sound.id).wrong>0).sort((a,b)=>record(b.id).wrong-record(a.id).wrong);
  const accuracy=info.attempts?Math.round(info.correct/info.attempts*100):0;
  return `<header class="header"><h1>学习进度</h1>${accentSwitch()}</header><section class="panel"><div class="panel-head"><h2>${icon('bars',24)} 音标掌握情况</h2><b style="font-size:23px;color:var(--teal-dark)">${info.percent}%</b></div><div class="progress-strip">${['mastered','learning','weak','new'].map(key=>`<span class="${key}" style="width:${info.counts[key]/info.total*100}%"></span>`).join('')}</div><div class="status-list">${Object.entries(states).map(([key,label])=>`<div class="status-row"><span><i class="dot ${key}"></i>${label}</span><b>${info.counts[key]} 个</b></div>`).join('')}</div></section>
  <div class="result-metrics"><div class="metric"><span>累计答题</span><b>${info.attempts}</b><span>题 · 今日 ${todayCount()}</span></div><div class="metric"><span>累计正确率</span><b>${info.attempts?accuracy+'%':'—'}</b><span>正确 ${info.correct} 题</span></div></div>
  <section class="panel"><div class="panel-head"><h2>待复习</h2><small>${due.length} 个音标</small></div>${due.length?due.slice(0,8).map(s=>`<button class="wrong-row" data-action="detail" data-id="${s.id}"><span class="ipa">${slash(s[state.accent])}</span><span>${e(s.name)}<small style="display:block">${states[statusOf(s.id)]}</small></span>${icon('chevron',17)}</button>`).join(''):'<p class="empty">当前没有到期音标。你可以随时自由练习。</p>'}</section>
  <section class="panel section"><div class="panel-head"><h2>错题记录</h2><small>${weak.length} 个音标</small></div>${weak.length?weak.map(s=>`<button class="wrong-row" data-action="detail" data-id="${s.id}"><span class="ipa">${slash(s[state.accent])}</span><span>${e(s.name)}<small style="display:block">累计错 ${record(s.id).wrong} 次 · ${states[statusOf(s.id)]}</small></span>${icon('chevron',17)}</button>`).join(''):'<p class="empty">完成练习后，错题会显示在这里。</p>'}</section>
  <button class="primary" data-action="practice-start" data-mode="mixed">开始复习 ${icon('right',20)}</button><p class="storage-note">进度存储在本手机浏览器中；清理网站数据或更换浏览器可能会丢失记录。</p><p class="credit-note"><button class="small-link" data-action="sources">内容与音频来源</button></p>`;
}
function renderSources() {
  let items=Object.entries(recordings);
  if(sourceBack==='detail'&&byId[currentId]){
    const words=new Set(byId[currentId].examples.map(x=>x[0]));
    items=items.filter(([key])=>key===`ipa:${currentId}`||key===`iso:uk:${currentId}`||key===`iso:us:${currentId}`||words.has(key.split(':')[1]));
  }
  return `${subHeader('内容与音频来源','close-sources')}<section class="panel sources-list"><p>音标与例词以常见英式、通用美式词典记音为参考，统一了部分美音记号。部分地区或词汇有发音变体。可参考 <a href="https://dictionary.cambridge.org/help/phonetics.html" target="_blank" rel="noopener">剑桥词典发音说明</a>。</p><p style="margin-top:10px">开放许可的真人录音来自 Wikimedia Commons。通用 IPA 录音用于独立发音参考，英美例词用于对照。标有「词典」的例词可在剑桥词典中选择口音试听。</p></section>
  <section class="section sources-list"><h2 class="section-title">音频署名</h2>${items.length?items.map(([key,item])=>`<div class="source-item"><b>${e(sourceLabel(key))}</b><br>${e(item.author)} · ${item.licenseUrl?`<a href="${e(item.licenseUrl)}" target="_blank" rel="noopener">${e(item.license)}</a>`:e(item.license)} · <a href="${e(item.source)}" target="_blank" rel="noopener">来源说明</a><br><span class="muted">${e(item.changes)}</span></div>`).join(''):'<p class="empty">可使用学习卡片的词典链接试听例词。</p>'}</section>`;
}
function sourceLabel(key) {
  const parts=key.split(':');
  if(parts[0]==='ipa')return '通用 IPA '+getSymbol(byId[parts[1]]||{uk:parts[1]},'uk');
  if(parts[0]==='iso')return `${accentName(parts[1])}独立元音 ${getSymbol(byId[parts[2]],parts[1])}`;
  return `${accentName(parts[0])} ${parts[1]}`;
}

function render() {
  const pages={home:renderHome,map:renderChart,detail:renderDetail,practice:renderPractice,quiz:renderQuiz,result:renderResult,progress:renderProgress,sources:renderSources};
  main.innerHTML=(pages[screen]||renderHome)();
  renderNavigation();
}
function go(page) {
  stopAudio();screen=page;render();window.scrollTo({top:0,behavior:'instant'});
}
function stopAudio() {
  audioToken++;
  player.pause();
  player.removeAttribute('src');
  if(speakingButton)speakingButton.classList.remove('is-playing');
  speakingButton=null;
}
function finishAudio(token) {
  if(token!==audioToken)return;
  if(speakingButton)speakingButton.classList.remove('is-playing');
  speakingButton=null;
}
function play(button) {
  const item=recordings[button.dataset.key];
  if(!item)return;
  stopAudio();const token=audioToken;
  speakingButton=button;button.classList.add('is-playing');
  player.src=item.file;
  player.onended=()=>finishAudio(token);
  let failed=false;
  const fallback=()=>{if(token!==audioToken||failed)return;failed=true;notify('音频播放失败，请检查媒体音量或试试另一个例词。');finishAudio(token);};
  player.onerror=fallback;
  player.play().catch(fallback);
}

document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-action]');
  if(!button||button.disabled)return;
  const {action,page,id,accent,mode,value}=button.dataset;
  if(action==='nav') { if(['home','map','practice','progress'].includes(page))go(page); }
  else if(action==='accent'&&['uk','us'].includes(accent)) { stopAudio();state.accent=accent;persist();if(screen==='detail')markSeen(currentId);render(); }
  else if(action==='detail'&&byId[id]) { currentId=id;markSeen(id);go('detail'); }
  else if(action==='back') { go(screen==='detail'?'map':screen==='quiz'||screen==='result'?'practice':'home'); }
  else if(action==='practice-start') { startPractice(mode,id); }
  else if(action==='answer'&&screen==='quiz'&&session) {
    const q=session.questions[session.index];
    if(!q||session.answers[session.index]||!q.choices.some(x=>x.value===value))return;
    stopAudio();const correct=value===q.correct;session.answers[session.index]={value,correct};updateAnswer(q,correct);render();
  }
  else if(action==='quiz-next'&&session&&session.answers[session.index]) {
    if(session.index+1>=session.questions.length)go('result');else{session.index++;go('quiz');}
  }
  else if(action==='play')play(button);
  else if(action==='sources'){sourceBack=screen;go('sources');}
  else if(action==='close-sources')go(sourceBack);
});
render();
