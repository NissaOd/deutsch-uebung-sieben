(()=>{"use strict";
const $=id=>document.getElementById(id), key="deutsch-uebung-sieben-v1", defaults=window.LESSON_WORDS||[];
const clean=x=>String(x??"").trim(), valid=r=>r&&typeof r==="object"&&clean(r.de)&&clean(r.ru);
const normalize=(r,i)=>({id:clean(r.id)||"extra-"+Date.now()+"-"+i,de:clean(r.de).slice(0,250),ru:clean(r.ru).slice(0,350),say:clean(r.say||r.de).slice(0,500),example:clean(r.example).slice(0,400),topic:clean(r.topic)||"Дополнительные слова"});
let saved={};try{saved=JSON.parse(localStorage.getItem(key)||"{}")||{}}catch{}
// Праздничная запись имеет отдельный плеер; настройку звука сохраняем вместе с прежним прогрессом.
let celebrateMuted=!!saved.celebrateMuted, victoryAudio=null;
let custom=Array.isArray(saved.custom)?saved.custom.filter(valid).map(normalize):[], stats=saved.stats&&typeof saved.stats==="object"?saved.stats:{}, xp=Math.max(0,Number(saved.xp)||0);
let learned=new Set(Array.isArray(saved.learned)?saved.learned:[]);for(const [id,s] of Object.entries(stats))if(s?.de>0&&s?.ru>0)learned.add(id);
const unique=a=>[...new Map(a.map(r=>[r.id,r])).values()], shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
let lastTest=["de","ru","mix","hear","errors"].includes(saved.lastTest)?saved.lastTest:"de", suspended=saved.suspended&&typeof saved.suspended==="object"?saved.suspended:{}, all=[], round=null, view="training", finished=false, mode="learn", group="0", answerShown=false, judged=false, lastTranscript="", feedback="", busy=false;
let voiceOn=false, autoOn=false, engine=null, epoch=0, player=null, resolveClip=null, failCount=0, timer=null;
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
const byId=id=>all.find(r=>r.id===id), row=()=>byId(round?.queue?.[0]), selected=()=>all.slice(Number(group)*6,Number(group)*6+6);
const mastery=id=>stats[id]?.de>0&&stats[id]?.ru>0&&!stats[id]?.errors;
function persist(){try{localStorage.setItem(key,JSON.stringify({custom,stats,xp,celebrateMuted,learned:[...learned],speed:$("speed").value,pause:$("pause").value,group,mode,round,finished,suspended,lastTest,voiceDe:$("voiceDe").value,voiceRu:$("voiceRu").value}))}catch{$("micStatus").textContent="Браузер не сохраняет прогресс. Экспортируй JSON."}}
function rebuild(){all=unique(defaults.filter(valid).map(normalize).concat(custom));let n=Math.ceil(all.length/6);if(Number(group)>=n)group="0";$("group").replaceChildren();for(let i=0;i<n;i++){let o=document.createElement("option");o.value=String(i);o.textContent=(i<7?"Основные":"Дополн.")+" · "+(i+1)+" · "+(i*6+1)+"–"+Math.min(i*6+6,all.length);$("group").appendChild(o)}$("group").value=group;$("total").textContent=all.length+" слов";showStats();renderList();sync();}
function isActive(){return !!round&&round.queue.length>0}
function isReady(){return selected().length>0&&selected().every(r=>learned.has(r.id))}
function showStats(){$("learnedCount").textContent="📚 "+all.filter(r=>learned.has(r.id)).length+" изучено";$("mastered").textContent="✓ "+all.filter(r=>mastery(r.id)).length+" освоено";$("xp").textContent="★ "+xp+" очков"}
function setView(v){view=v;$("training").hidden=v==="dictionary";$("dictionary").hidden=v!=="dictionary";$("dictNav").classList.toggle("selected",v==="dictionary");$("learnNav").classList.toggle("selected",v!=="dictionary"&&mode==="learn");$("testNav").classList.toggle("selected",v!=="dictionary"&&mode!=="learn");if(v==="dictionary"){pauseAll("Раунд сохранён. Вернись к изучению, когда захочешь.");renderList()}}
function sync(){let active=isActive();$("group").disabled=false;$("mode").disabled=false;$("mode").value=mode;$("group").value=group;$("testNav").disabled=false;$("learnNav").disabled=false;for(const o of $("mode").options)o.disabled=false;$("roundLock").textContent=active?"✓ Прогресс сохранён. Можно менять режим и возвращаться.":isReady()?"✓ Блок изучен. Можно проверить снова.":"Можно сразу начать тест или изучать слова.";$("roundLock").className=active?"muted locked":"muted";$("handsfree").textContent=voiceOn?"⏸ Голос: пауза":"🎙 Включить голос";$("auto").textContent=autoOn?"⏸ Остановить":"▶ Автопрослушивание";$("auto").disabled=mode!=="learn";showStats();renderBlock()}
function renderBlock(){let box=$("blockWords");box.replaceChildren();let visible=mode==="learn";$("blockList").hidden=!visible;if(!visible)return;for(const r of selected()){let line=document.createElement("div");line.className="block-row"+(row()?.id===r.id?" current":"")+(learned.has(r.id)?" finished":"");let div=document.createElement("div"),de=document.createElement("div"),ru=document.createElement("div");de.className="de";de.textContent=(learned.has(r.id)?"✓ ":"")+r.de;ru.className="ru";ru.textContent=r.ru;div.append(de,ru);let b=document.createElement("button");b.textContent="🔊";b.setAttribute("aria-label","Прослушать "+r.de);b.onclick=()=>{pauseAll("");playSequence([[r,"de"],[r,"ru"]],false)};line.append(div,b);box.append(line)}}
function stopMedia(){epoch++;clearTimeout(timer);timer=null;if(engine){let e=engine;engine=null;try{e.abort()}catch{}}if(player){player.pause();player=null}if(resolveClip){let f=resolveClip;resolveClip=null;f(false)}if(window.speechSynthesis)window.speechSynthesis.cancel();busy=false}
function pauseAll(msg="Пауза. Раунд сохранён."){voiceOn=false;autoOn=false;stopMedia();if(msg)$("micStatus").textContent=msg;sync();persist()}
function clip(r,lang,token){return new Promise(resolve=>{if(token!==epoch)return resolve(false);const text=lang==="ru"?r.ru:lang==="example"?r.example:r.say||r.de;if(!text)return resolve(true);let settled=false;function done(ok=true){if(settled)return;settled=true;resolveClip=null;resolve(ok&&token===epoch)}resolveClip=done;
const useBrowser=()=>{if(token!==epoch)return done(false);if(!window.speechSynthesis||typeof SpeechSynthesisUtterance!=="function")return done(false);const u=new SpeechSynthesisUtterance(text);u.lang=lang==="ru"?"ru-RU":"de-DE";u.rate=Number($("speed").value)||.8;const voices=speechSynthesis.getVoices();const pref=$(lang==="ru"?"voiceRu":"voiceDe").value;const v=voices.find(x=>x.voiceURI===pref&&x.lang.toLowerCase().startsWith(u.lang.slice(0,2)))||(pref==="male"?voices.find(x=>x.lang.toLowerCase().startsWith(u.lang.slice(0,2))&&/stefan|pavel/i.test(x.name)):null)||voices.find(x=>x.lang.toLowerCase().startsWith(u.lang.slice(0,2)));if(v)u.voice=v;u.onend=()=>done(true);u.onerror=()=>done(false);speechSynthesis.speak(u)};
const pref=$(lang==="ru"?"voiceRu":"voiceDe").value; if((pref==="recorded"||pref==="male")&&defaults.some(x=>x.id===r.id)&&/^l7-\d+$/.test(r.id)&&Number(r.id.slice(3))<=95){const suffix=lang==="ru"?"_ru":lang==="example"?"_example":"";const bank=pref==="male"?window.AUDIO_MALE:window.AUDIO_BANK;let a=new Audio(bank?.[r.id+suffix]||window.AUDIO_BANK?.[r.id+suffix]||"audio/"+r.id+suffix+".mp3");player=a;a.playbackRate=Number($("speed").value)||.8;a.onended=()=>done(true);a.onerror=useBrowser;a.play().catch(useBrowser)}else useBrowser()})}
const gap=(ms,token)=>new Promise(resolve=>setTimeout(()=>resolve(token===epoch),ms));
async function playSequence(seq,after=true){stopMedia();let token=epoch;busy=true;$("micStatus").textContent="🔊 Сейчас звучит запись…";for(const [r,lang] of seq){if(!await clip(r,lang,token))break;if(!await gap(300,token))return false}if(token!==epoch)return false;busy=false;$("micStatus").textContent=voiceOn?"🎙 Готов к твоему голосу.":autoOn?"▶ Автопрослушивание включено.":"🔊 Произношение готово.";if(after)afterAudio(token);return true}
function canonical(m){return m==="oral-de"?"ru":m==="oral-ru"?"de":["learn","de","ru","mix","hear","errors"].includes(m)?m:"learn"}
function testDirection(){return round?.dir||(mode==="ru"?"ru":"de")}
function chooseDir(){return mode==="mix"||mode==="errors"?(Math.random()<.5?"de":"ru"):mode==="ru"?"ru":"de"}
function roundKey(g,m){return g+":"+m}
function choicesFor(){const r=row();if(!r)return [];const answer=testDirection()==="ru"?"de":"ru";if(Array.isArray(round.choices)&&round.choices.includes(r.id)&&round.choices.every(byId))return round.choices.map(byId);
const choices=[r], pool=shuffle(selected().filter(x=>x.id!==r.id)).concat(shuffle(all.filter(x=>x.topic===r.topic&&x.id!==r.id)),shuffle(all.filter(x=>x.id!==r.id)));
for(const x of pool){if(choices.length>=6)break;if(!choices.some(z=>simplify(z[answer])===simplify(x[answer])||simplify(z.de)===simplify(x.de)||simplify(z.ru)===simplify(x.ru)))choices.push(x)}
round.choices=shuffle(choices).map(x=>x.id);return round.choices.map(byId)}
function stash(){suspended[roundKey(group,mode)]={round,finished};}
function validRound(r){return r&&Array.isArray(r.queue)&&r.queue.length&&r.queue.every(byId)}
function switchRound(g,m,start=false){m=canonical(m);if(m!=="learn")lastTest=m;g=String(g);if(g===group&&m===mode){view="training";if(start&&!isActive())begin();else render();return}
pauseAll("Прогресс сохранён. Продолжай с нужного места.");stash();group=g;mode=m;view="training";
const old=suspended[roundKey(group,mode)];round=validRound(old?.round)?old.round:null;finished=!round&&!!old?.finished;
answerShown=!!round?.revealed||typeof round?.pending==="boolean";judged=typeof round?.pending==="boolean";lastTranscript="";feedback=judged?(round.pending?"✓ Верно!":"Запомним правильный ответ и повторим."):"";
persist();render();if(start&&!isActive())begin();}
function playCurrent(){let r=row()||selected()[0];if(!r)return;if(mode==="learn")playSequence([[r,"de"],[r,"ru"],[r,"de"]]);else if(answerShown||judged)playSequence([[r,"de"],[r,"ru"]]);else playSequence([[r,testDirection()==="ru"?"ru":"de"]])}
function afterAudio(token){if(token!==epoch||!isActive())return;if(autoOn&&mode==="learn"){timer=setTimeout(()=>{if(token===epoch&&autoOn)advance(true)},Number($("pause").value)*1000);return}if(voiceOn){timer=setTimeout(()=>{if(token===epoch&&voiceOn)listenSpeech()},250)}}
function listenSpeech(){if(!voiceOn||busy||engine||view!=="training")return;if(!Recognition){pauseAll("Распознавание голоса здесь недоступно. Используй автопрослушивание или Chrome/Edge.");return}let r;
try{r=new Recognition()}catch{pauseAll("Микрофон недоступен. Используй автопрослушивание.");return}
engine=r;let heard=false;const german=false;r.lang="ru-RU";r.continuous=false;r.interimResults=false;r.maxAlternatives=3;
$("micStatus").textContent=mode==="learn"?"🎙 Скажи «дальше», «повтори», «тест» или «пауза».":judged?"🎙 Скажи «дальше» или «повтори».":"🎙 Скажи номер 1–6, «варианты» или «не знаю».";
r.onresult=e=>{if(engine!==r||!voiceOn)return;heard=true;failCount=0;let results=[...Array.from(e.results[e.resultIndex]||[])].map(x=>x.transcript);engine=null;handleVoice(results,german)};
r.onerror=e=>{if(engine!==r)return;engine=null;const code=e.error;if(code==="aborted")return;if(code==="not-allowed"||code==="service-not-allowed"||code==="audio-capture"||code==="network"){pauseAll("Голос недоступен ("+code+"). Проверь разрешение микрофона; автопрослушивание работает без него.");return}if(++failCount>=3)pauseAll("Не услышал. Нажми «Включить голос», чтобы продолжить.");else timer=setTimeout(()=>listenSpeech(),550)};
r.onend=()=>{if(engine!==r)return;engine=null;if(!heard&&voiceOn){if(++failCount>=3)pauseAll("Не услышал. Раунд сохранён.");else timer=setTimeout(()=>listenSpeech(),500)}};
try{r.start()}catch{engine=null;pauseAll("Не удалось запустить микрофон. Автопрослушивание доступно.")}}
function simplify(s){return clean(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ß/g,"ss").replace(/ё/g,"е").replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim()}
function matches(spoken,expected){const a=simplify(spoken);if(!a)return false;const variants=String(expected).replace(/\([^)]*\)/g,"").split(/\s*\/\s*|;|,/).map(x=>simplify(x));return a===simplify(expected)||variants.some(v=>a===v)}
function handleVoice(results){let q=simplify(results[0]||"");lastTranscript=results[0]||"";$("transcript").textContent="Услышал: "+lastTranscript;
if(/^(пауза|стоп|stop|pause)$/.test(q)){pauseAll();return}
if(/^(тест|проверка|проверить|test)$/.test(q)){switchRound(group,"de",true);return}
if(/^(учить|учим|обучение)$/.test(q)){switchRound(group,"learn",true);return}
if(!isActive()){if(/следующ|дальше|weiter/.test(q)){nextBlock();return}if(/повтори|повтор/.test(q)){begin();return}timer=setTimeout(listenSpeech,350);return}
if(mode==="learn"){if(/дальше|следующ|знаю|weiter/.test(q)){advance(true);return}if(/повтори|повтор|еще раз|wieder/.test(q)){playCurrent();return}}
else if(judged){if(/дальше|следующ|weiter/.test(q)){advance(round.pending===true);return}if(/повтори|повтор|еще раз/.test(q)){playCurrent();return}}
else{if(/вариант(ы)?$/.test(q)||q==="прочитай варианты"){readChoices();return}if(/повтори|повтор|еще раз/.test(q)){playCurrent();return}if(/не знаю|не помню/.test(q)){judgeChoice(null);return}
const numbers=[["1","один","первый","первая"],["2","два","второй","вторая"],["3","три","третий","третья"],["4","четыре","четвертый","четвертая"],["5","пять","пятый","пятая"],["6","шесть","шестой","шестая"]];
let n=numbers.findIndex(v=>v.includes(q.replace(/^(номер|вариант) /,"")));const options=choicesFor();if(n>=0&&options[n]){judgeChoice(options[n].id);return}
const answer=testDirection()==="ru"?"de":"ru";let hits=options.filter(x=>results.some(v=>matches(v,x[answer])));if(hits.length===1){judgeChoice(hits[0].id);return}}
timer=setTimeout(listenSpeech,350)}
async function readChoices(){let list=choicesFor(),lang=testDirection()==="ru"?"de":"ru";if(!list.length)return;await playSequence(list.map(r=>[r,lang]));}

// Завершаем раунд и показываем награду только после правильной проверки всего блока.
function showComplete(){
 const points=round?.total*10||0, won=mode!=="learn"&&points>0&&round.done.length===round.total;
 finished=true;round=null;
 // До праздника отключаем прочие источники речи и автопрослушивание.
 if(won){voiceOn=false;autoOn=false;stopMedia()}
 persist();render();
 if(won){showVictory(points);return}
 // Изучение слов остаётся без награды, голосовые команды работают как прежде.
 if(voiceOn){$("micStatus").textContent="Готово! Скажи «проверка», «следующий блок» или «повтори».";timer=setTimeout(listenSpeech,250)}
}
// Останавливаем отдельную запись победы при закрытии окна или выключении звука.
function stopVictorySound(){if(victoryAudio){victoryAudio.pause();victoryAudio=null}}
// Воспроизводим оригинальную запись из урока 8 без перекодирования.
function playVictory(){
 stopVictorySound();if(celebrateMuted)return;
 victoryAudio=new Audio("victory.mp3");victoryAudio.volume=.65;
 // Блокировка автоматического запуска аудио не мешает результату теста.
 victoryAudio.play().catch(()=>{});
}
// Обновляем кнопку и доступное состояние звука.
function rewardSoundState(){
 $("rewardMute").textContent=celebrateMuted?"🔇 Звук выключен":"🔊 Звук включён";
 $("rewardMute").setAttribute("aria-pressed",String(celebrateMuted));
}
// Открываем модальное окно поверх того же учебного блока, не меняя его размеров.
function showVictory(points){
 $("rewardPoints").textContent="+"+points+" очков · блок пройден";
 rewardSoundState();
 if(!$("victory").open)$("victory").showModal();
 playVictory();
}
// Закрываем награду и немедленно прекращаем её звук.
function closeVictory(){stopVictorySound();if($("victory").open)$("victory").close()}
function begin(){if(isActive())return;
let set=mode==="errors"?selected().filter(r=>stats[r.id]?.errors>0):selected();if(set.length===0){feedback="В этом блоке пока нет ошибок.";render();return}
round={version:3,group,mode,queue:(mode==="learn"?set:shuffle(set)).map(r=>r.id),done:[],total:set.length,dir:chooseDir()};finished=false;answerShown=false;judged=false;lastTranscript="";feedback="";persist();render();playCurrent()}
function chooseMode(m){switchRound(group,m,m!=="learn")}
function statFor(id){if(!stats[id]||typeof stats[id]!=="object")stats[id]={de:0,ru:0,errors:0};return stats[id]}
function advance(ok=true){if(!isActive())return;stopMedia();const id=round.queue.shift();if(ok){if(!round.done.includes(id))round.done.push(id);if(mode==="learn")learned.add(id);else if(!judged){let ss=statFor(id);ss[round.dir==="ru"?"ru":"de"]=(Number(ss[round.dir==="ru"?"ru":"de"])||0)+1;ss.errors=Math.max(0,(Number(ss.errors)||0)-1);xp+=10}}else{round.queue.push(id);if(mode!=="learn"&&!judged){let ss=statFor(id);ss.errors=(Number(ss.errors)||0)+1}}
answerShown=false;judged=false;lastTranscript="";feedback="";
if(!round.queue.length){showComplete();return}
delete round.pending;delete round.revealed;delete round.choices;delete round.picked;round.dir=chooseDir();persist();render();if(voiceOn||autoOn)playCurrent()}
function nextBlock(){switchRound(String(Math.min(Number(group)+1,Math.ceil(all.length/6)-1)),"learn",false)}
function reveal(){if(!isActive()||mode==="learn")return;answerShown=true;round.revealed=true;persist();render();if(voiceOn)playCurrent()}
function judgeChoice(id){if(!isActive()||judged)return;let r=row(),ss=statFor(r.id),ok=id===r.id;judged=true;answerShown=true;if(ok){ss[round.dir==="ru"?"ru":"de"]=(Number(ss[round.dir==="ru"?"ru":"de"])||0)+1;ss.errors=Math.max(0,(Number(ss.errors)||0)-1);xp+=10;feedback="✓ Верно! +10 очков"}else{ss.errors=(Number(ss.errors)||0)+1;feedback="Запомним правильный ответ и повторим."}round.pending=ok;round.picked=id;persist();render();if(voiceOn)playCurrent()}
function render(){sync();setView(view);if(view==="dictionary")return;const active=isActive(), r=row()||selected()[0], ready=isReady();$("options").replaceChildren();$("readChoices").hidden=true;$("translation").classList.remove("test-prompt");$("card").classList.toggle("testing",mode!=="learn");$("again").onclick=()=>advance(false);$("feedback").textContent=feedback;$("transcript").textContent=lastTranscript?"Услышал: "+lastTranscript:"";$("feedback").className=feedback.startsWith("✓")?"":feedback?"bad":"";
$("start").hidden=active||finished;$("show").hidden=true;$("again").hidden=true;$("next").hidden=true;$("check").hidden=true;$("advanceGroup").hidden=true;$("speakButtons").hidden=!r||finished;$("exampleBox").hidden=true;$("stageBadge").textContent=mode==="learn"?"1 · Изучение":"2 · Проверка";
$("roundStatus").textContent=active?round.done.length+" / "+round.total+" завершено":finished?"Блок завершён":selected().length+" слов в блоке";$("bar").style.width=(active?100*round.done.length/round.total:finished?100:0)+"%";$("streak").textContent=ready?"Блок изучен":"";
if(finished){$("topic").textContent="Раунд завершён";$("instruction").textContent=mode==="learn"?"Все слова этого блока изучены.":"Проверка пройдена. Трудные слова повторены.";$("question").textContent=mode==="learn"?"Молодец! Теперь проверка.":"Готово!";$("translation").textContent="Можно повторить или перейти дальше.";$("check").hidden=mode!=="learn";$("advanceGroup").hidden=false;$("start").hidden=false;$("start").textContent="Повторить блок";return}
if(!r)return;$("topic").textContent=r.topic;
if(mode==="learn"){$("instruction").textContent=active?"Слушай: немецкий → русский → немецкий. Повтори вслух.":"Сначала изучи слова и их произношение.";$("question").lang="de";$("question").textContent=r.de;$("translation").textContent=r.ru;$("speak").textContent="🔊 Прослушать слово и перевод";$("again").hidden=!active;$("again").textContent="Ещё учу";$("next").hidden=!active;$("next").textContent="Запомнила → дальше";$("start").textContent="Начать изучение";$("check").hidden=false;if(r.example){$("example").textContent=r.example;$("exampleBox").hidden=false}return}
$("start").textContent="Начать проверку";$("speak").textContent="🔊 Прослушать задание";const dir=active?testDirection():mode==="ru"?"ru":"de";$("instruction").textContent=dir==="ru"?"Как это по-немецки?":"Как переводится?";
$("question").lang=dir==="ru"?"ru":"de";$("question").textContent=mode==="hear"&&!answerShown?"На слух":dir==="ru"?r.ru:r.de;
$("translation").textContent=answerShown||judged?r.de+" · "+r.ru:"Выбери один вариант";$("translation").classList.toggle("test-prompt",!judged);
if(!active)return;
const answer=dir==="ru"?"de":"ru";const choices=choicesFor();
for(const [i,x] of choices.entries()){const wrap=document.createElement("div");wrap.className="choice-row";const b=document.createElement("button");b.className="choice";b.textContent=(i+1)+". "+x[answer];b.lang=answer==="de"?"de":"ru";b.disabled=judged;b.onclick=()=>judgeChoice(x.id);
if(judged&&x.id===r.id)b.classList.add("correct");if(judged&&round.picked===x.id&&x.id!==r.id)b.classList.add("wrong");
const sound=document.createElement("button");sound.className="choice-sound";sound.textContent="🔊";sound.setAttribute("aria-label","Прослушать вариант "+(i+1));sound.onclick=()=>playSequence([[x,answer]],voiceOn);wrap.append(b,sound);$("options").append(wrap)}
if(!judged){$("again").hidden=false;$("again").textContent="Не знаю · повторить";$("again").onclick=()=>judgeChoice(null);$("readChoices").hidden=false}else{$("next").hidden=false;$("next").textContent="Дальше →";$("readChoices").hidden=true}
persist();}

// Крестик, кнопка «Продолжить», Escape и щелчок по фону закрывают награду.
$("rewardClose").onclick=closeVictory;
$("rewardContinue").onclick=closeVictory;
$("victory").addEventListener("close",stopVictorySound);
$("victory").addEventListener("cancel",e=>{e.preventDefault();closeVictory()});
$("victory").addEventListener("click",e=>{if(e.target===$("victory"))closeVictory()});
// Переключатель сохраняется при перезагрузке; включение повторяет короткую реплику.
$("rewardMute").onclick=()=>{celebrateMuted=!celebrateMuted;persist();rewardSoundState();if(celebrateMuted)stopVictorySound();else playVictory()};
$("learnNav").onclick=()=>switchRound(group,"learn",false);$("testNav").onclick=()=>switchRound(group,lastTest,true);$("dictNav").onclick=()=>setView("dictionary");
$("group").onchange=()=>switchRound($("group").value,mode,mode!=="learn");$("mode").onchange=()=>chooseMode($("mode").value);
$("readChoices").onclick=readChoices;
$("start").onclick=()=>{if(finished){finished=false;mode=mode==="learn"?"learn":mode}begin()};$("speak").onclick=()=>{if(!isActive()&&!finished)begin();else playCurrent()};$("repeat").onclick=()=>playCurrent();$("speakExample").onclick=()=>{let r=row()||selected()[0];if(r)playSequence([[r,"example"]],voiceOn)};
$("next").onclick=()=>advance(judged?round?.pending!==false:true);$("again").onclick=()=>advance(false);$("show").onclick=reveal;$("check").onclick=()=>switchRound(group,lastTest,true);$("advanceGroup").onclick=nextBlock;
$("speed").value=[".65",".8","1"].includes(saved.speed)?saved.speed:".8";$("pause").value=["2","4","6"].includes(saved.pause)?saved.pause:"4";$("speed").onchange=persist;$("pause").onchange=persist;
$("handsfree").onclick=()=>{if(voiceOn){pauseAll();return}if(!Recognition){pauseAll("Распознавание не поддерживается этим браузером. Автопрослушивание работает; попробуй Chrome или Edge.");return}autoOn=false;voiceOn=true;failCount=0;sync();if(finished)listenSpeech();else if(!isActive())begin();else playCurrent()};
$("auto").onclick=()=>{if(autoOn){pauseAll();return}if(mode!=="learn")return;voiceOn=false;autoOn=true;sync();if(finished){pauseAll("Блок закончен. Выбери следующий.");return}if(!isActive())begin();else playCurrent()};
function renderList(){const term=clean($("filter").value).toLowerCase();$("wordList").replaceChildren();for(const r of all.filter(r=>!term||(r.de+" "+r.ru+" "+r.topic).toLowerCase().includes(term))){const line=document.createElement("div");line.className="word-row";const box=document.createElement("div"),de=document.createElement("div"),ru=document.createElement("div"),topic=document.createElement("div");de.className="de";de.lang="de";de.textContent=r.de;ru.className="ru";ru.textContent=r.ru;topic.className="small";topic.textContent=r.topic+(mastery(r.id)?" · ✓ освоено":learned.has(r.id)?" · изучено":"");box.append(de,ru,topic);const ops=document.createElement("div");ops.className="ops";const b=document.createElement("button");b.textContent="🔊";b.onclick=()=>playSequence([[r,"de"],[r,"ru"]],false);ops.append(b);if(custom.some(x=>x.id===r.id)){const edit=document.createElement("button");edit.textContent="✎";edit.onclick=()=>{const de=prompt("Немецкое слово:",r.de),ru=de?prompt("Перевод:",r.ru):null;if(de&&ru){custom=custom.map(x=>x.id===r.id?normalize({...x,de,ru,say:de},0):x);rebuild();persist()}};ops.append(edit)}line.append(box,ops);$("wordList").append(line)}}
$("filter").oninput=renderList;
$("addForm").onsubmit=e=>{e.preventDefault();let de=clean($("newDe").value),ru=clean($("newRu").value);if(!de||!ru)return;if(all.some(r=>r.de.toLowerCase()===de.toLowerCase()&&r.ru.toLowerCase()===ru.toLowerCase())){$("dictStatus").textContent="Уже есть.";return}custom.push(normalize({id:"extra-"+Date.now(),de,ru,example:$("newExample").value,topic:$("newTopic").value},0));$("addForm").reset();rebuild();persist();$("dictStatus").textContent="Добавлено: "+de};
function download(name,data,type){let url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1200)}
$("exportWords").onclick=()=>download("words.js","window.LESSON_WORDS = "+JSON.stringify(all,null,2)+";\n","text/javascript;charset=utf-8");$("exportJSON").onclick=()=>download("Uebung_sieben_backup.json",JSON.stringify({version:4,words:all,stats,xp,learned:[...learned],round,suspended,lastTest,group,mode},null,2),"application/json;charset=utf-8");
$("importJSON").onchange=async e=>{try{if(isActive())throw Error("Сначала закончи текущий раунд");const f=e.target.files[0];if(!f)return;const d=JSON.parse(await f.text());if(!Array.isArray(d.words)||!d.words.every(valid))throw Error("Неверный файл");const base=new Map(defaults.map(x=>[x.id,x]));custom=unique(custom.concat(d.words.map(normalize).filter(x=>!base.has(x.id)||JSON.stringify(x)!==JSON.stringify(base.get(x.id)))));if(d.stats&&typeof d.stats==="object")for(const [id,v] of Object.entries(d.stats)){if(["__proto__","constructor","prototype"].includes(id)||!v)continue;let s=statFor(id);for(const k of ["de","ru","errors"])s[k]=Math.max(Number(s[k])||0,Number(v[k])||0)}if(Array.isArray(d.learned))d.learned.forEach(id=>learned.add(id));xp=Math.max(xp,Number(d.xp)||0);rebuild();persist();$("dictStatus").textContent="Словарь и прогресс импортированы."}catch(err){$("dictStatus").textContent=err.message}finally{e.target.value=""}};
function fillVoices(){for(const [id,lang,wanted] of [["voiceDe","de",saved.voiceDe],["voiceRu","ru",saved.voiceRu]]){const el=$(id),prev=el.dataset.initialized?el.value:(wanted||"recorded");el.replaceChildren();let opt=document.createElement("option");opt.value="recorded";opt.textContent=lang==="de"?"Запись · Katja":"Запись · Irina";el.append(opt);opt=document.createElement("option");opt.value="male";opt.textContent=lang==="de"?"Запись · Stefan":"Запись · Pavel";el.append(opt);opt=document.createElement("option");opt.value="browser";opt.textContent="Голос устройства";el.append(opt);
for(const v of (window.speechSynthesis?.getVoices()||[]).filter(v=>v.lang.toLowerCase().startsWith(lang))){let o=document.createElement("option");o.value=v.voiceURI;o.textContent=v.name;el.append(o)}el.value=[...el.options].some(o=>o.value===prev)?prev:"recorded";if(prev==="recorded"||prev==="male"||prev==="browser"||el.value===prev)el.dataset.initialized="1"}}
fillVoices();window.speechSynthesis?.addEventListener("voiceschanged",fillVoices);$("voiceDe").onchange=persist;$("voiceRu").onchange=persist;
group=/^\d+$/.test(saved.group)?saved.group:"0";all=unique(defaults.filter(valid).map(normalize).concat(custom));mode=canonical(saved.mode);if(validRound(saved.round)){round=saved.round;group=String(round.group);mode=canonical(round.mode);if(mode!=="learn")lastTest=mode;round.mode=mode;answerShown=typeof round.pending==="boolean";judged=answerShown;delete round.revealed;feedback=judged?(round.pending?"✓ Верно!":"Запомним правильный ответ и повторим."):""}else{round=null;finished=!!saved.finished}
rebuild();render();window.addEventListener("pagehide",()=>{persist();stopMedia();stopVictorySound()});
})();
