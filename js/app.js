(() => {
  "use strict";

  // Основной словарь загружен из отдельного файла words.js.
  const lesson = window.DOCTOR_LESSON;
  const voiceOptions = window.DOCTOR_VOICES;
  // Краткий способ получить HTML-элемент по id.
  const $ = (id) => document.getElementById(id);
  // Уникальное имя хранилища. Другие уроки не затрагиваются.
  const KEY = "beim-arzt-garden-v1";
  // Число карточек в группе: не больше четырёх.
  const BLOCK_SIZE = 4;
  // Четыре самостоятельных раздела: диапазоны не меняют исходные ID карточек.
  const CHAPTERS = [
    { id:"words1", kind:"words", first:0, end:30, title:"Первые слова у врача", description:"Запись, документы, тело, боль и движение", image:"img/rose-red-still.png" },
    { id:"words2", kind:"words", first:30, end:62, title:"Обследование и лечение", description:"Жалобы, лекарства, анализы и специалисты", image:"img/lotus-still.png" },
    { id:"phrases1", kind:"phrases", first:0, end:20, title:"Как рассказать, что болит", description:"Запись, документы, жалобы и самочувствие", image:"img/lily-still.png" },
    { id:"phrases2", kind:"phrases", first:20, end:40, title:"Как говорить с врачом", description:"Вопросы, обследование, лечение и помощь", image:"img/tulip-still.png" },
  ];
  // По абсолютному номеру темы определяем её большой раздел.
  function chapterFor(k, b) {
    return CHAPTERS.find(c => c.kind === k && b >= c.first && b < c.end) || CHAPTERS[0];
  }
  // Значения для настроек нового профиля.
  const DEFAULT_SETTINGS = {
    voiceDe: "auto",
    voiceRu: "auto",
    speed: ".8",
    direction: "de",
    fontSize: "normal",
    soundPraise: false,
  };
  // Объединяем все карточки только для проверки сохранённых данных.
  const allCards = [...lesson.words, ...lesson.phrases].flatMap((g) => g.cards);
  const knownIds = new Set(allCards.map((c) => c.id));
  const cardById = new Map(allCards.map((c) => [c.id, c]));

  // Браузер может запретить доступ к хранилищу. Игра всё равно откроется.
  let storageOK = true;
  let database = { version: 1, active: null, profiles: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && Array.isArray(saved.profiles)) database = saved;
  } catch {
    storageOK = false;
  }
  // Активный профиль, экран и состояние проигрывателя.
  let profile = null;
  let screen = "welcome";
  let referenceKind = "phrases";
  let audioPlayer = null;
  let settleAudio = null;
  let audioEpoch = 0;
  let autoTimer = null;
  let autoPlay = false;
  const packs = new Map();
  window.DOCTOR_AUDIO = window.DOCTOR_AUDIO || {};

  // Случайный идентификатор профиля не является паролем или онлайн-аккаунтом.
  function makeId() {
    return (
      globalThis.crypto?.randomUUID?.() ||
      "p-" + Date.now() + "-" + Math.random().toString(36).slice(2)
    );
  }

  // Создаём пустой профиль: имя по желанию, никаких персональных документов.
  function newProfile(name) {
    return {
      id: makeId(),
      name:
        String(name || "")
          .trim()
          .slice(0, 40) || "Игрок",
      cursor: {
        kind: "words",
        phase: "learn",
        blocks: { words: 0, phrases: 0 },
      },
      chapterProgress: {},
      rounds: {},
      seen: {},
      solved: {},
      flowers: 0,
      settings: { ...DEFAULT_SETTINGS },
    };
  }

  // Отбрасываем повреждённые или неизвестные данные при импорте.
  function validProfile(raw) {
    if (!raw || typeof raw !== "object") return null;
    const clean = newProfile(typeof raw.name === "string" ? raw.name : "Игрок");
    if (typeof raw.id === "string" && raw.id.length <= 100) clean.id = raw.id;
    clean.flowers = Math.max(
      0,
      Math.min(1_000_000, Math.floor(Number(raw.flowers) || 0)),
    );
    for (const id of knownIds) {
      if (raw.seen?.[id]) clean.seen[id] = true;
      if (raw.solved?.[id]) clean.solved[id] = true;
    }
    const settings = raw.settings || {};
    for (const field of ["voiceDe", "voiceRu"]) {
      if (voiceOptions.valid(settings[field]))
        clean.settings[field] = settings[field];
    }
    if ([".65", ".8", "1"].includes(settings.speed))
      clean.settings.speed = settings.speed;
    if (["de", "ru"].includes(settings.direction))
      clean.settings.direction = settings.direction;
    if (["normal", "large"].includes(settings.fontSize))
      clean.settings.fontSize = settings.fontSize;
    clean.settings.soundPraise = !!settings.soundPraise;
    if (["words", "phrases"].includes(raw.cursor?.kind))
      clean.cursor.kind = raw.cursor.kind;
    if (["learn", "quiz"].includes(raw.cursor?.phase))
      clean.cursor.phase = raw.cursor.phase;
    for (const kind of ["words", "phrases"]) {
      const i = Number(raw.cursor?.blocks?.[kind]);
      if (Number.isInteger(i) && i >= 0 && i < lesson[kind].length)
        clean.cursor.blocks[kind] = i;
      for (let b = 0; b < lesson[kind].length; b++) {
        const ids = lesson[kind][b].cards.map((c) => c.id);
        const keyLearn = kind + ":" + b + ":learn";
        const keyQuiz = kind + ":" + b + ":quiz";
        const L = raw.rounds?.[keyLearn];
        if (L && Number.isInteger(L.pos))
          clean.rounds[keyLearn] = { pos: Math.min(4, Math.max(0, L.pos)) };
        const Q = raw.rounds?.[keyQuiz];
        if (Q && Array.isArray(Q.queue) && Array.isArray(Q.done)) {
          const done = [...new Set(Q.done.filter((id) => ids.includes(id)))];
          const queue = [
            ...new Set(
              Q.queue.filter((id) => ids.includes(id) && !done.includes(id)),
            ),
          ];
          // Если импорт пропустил карточку, возвращаем её в очередь.
          for (const id of ids)
            if (!done.includes(id) && !queue.includes(id)) queue.push(id);
          const choices =
            Array.isArray(Q.choices) &&
            Q.choices.length === 4 &&
            new Set(Q.choices).size === 4 &&
            Q.choices.every((id) => ids.includes(id))
              ? Q.choices
              : null;
          clean.rounds[keyQuiz] = {
            queue,
            done,
            choices,
            wrong:
              ids.includes(Q.wrong) && Q.wrong !== queue[0] ? Q.wrong : null,
          };
          if (Q.wrong === "unknown" && queue.length)
            clean.rounds[keyQuiz].wrong = "unknown";
        }
      }
    }
    // Восстанавливаем независимый указатель каждого раздела из новой копии.
    for (const c of CHAPTERS) {
      const state = raw.chapterProgress?.[c.id];
      if (state && Number.isInteger(state.block) && state.block >= c.first && state.block < c.end && ["learn","quiz"].includes(state.phase)) {
        clean.chapterProgress[c.id] = { block:state.block, phase:state.phase };
      }
    }
    // Старые резервные копии: продолжаем с прежнего абсолютного номера темы и режима.
    for (const k of ["words","phrases"]) {
      const b = clean.cursor.blocks[k];
      const c = chapterFor(k,b);
      if (!clean.chapterProgress[c.id] && (raw.cursor?.blocks?.[k] !== undefined || k === clean.cursor.kind)) {
        clean.chapterProgress[c.id] = { block:b, phase:k === clean.cursor.kind ? clean.cursor.phase : "learn" };
      }
    }
    return clean;
  }

  // Восстанавливаем только проверенные профили.
  database.profiles = database.profiles.map(validProfile).filter(Boolean);
  if (!database.profiles.some((p) => p.id === database.active))
    database.active = database.profiles[0]?.id || null;

  // Записываем всё после каждого действия, а не только при закрытии окна.
  function save() {
    // Курсор запоминается отдельно для каждой из четырёх частей.
    if (profile) rememberChapter();
    try {
      localStorage.setItem(KEY, JSON.stringify(database));
      storageOK = true;
    } catch {
      storageOK = false;
      if (screen === "game")
        $("audioStatus").textContent =
          "Не удалось сохранить прогресс. Сохрани резервную копию в настройках.";
    }
  }

  // Перемешивание Фишера—Йетса. Исходный массив не меняется.
  function shuffle(array) {
    const result = [...array];
    for (let n = result.length - 1; n > 0; n--) {
      const i = Math.floor(Math.random() * (n + 1));
      [result[n], result[i]] = [result[i], result[n]];
    }
    return result;
  }

  // Определяем текущий раздел, тему и режим.
  const kind = () => profile.cursor.kind;
  const phase = () => profile.cursor.phase;
  const block = () => profile.cursor.blocks[kind()];
  const group = () => lesson[kind()][block()];
  const roundKey = () => kind() + ":" + block() + ":" + phase();

  // Для каждой темы отдельно сохраняется изучение и проверка.
  function round() {
    const key = roundKey();
    if (!profile.rounds[key]) {
      profile.rounds[key] =
        phase() === "learn"
          ? { pos: 0 }
          : {
              queue: shuffle(group().cards.map((c) => c.id)),
              done: [],
              choices: null,
              wrong: null,
            };
    }
    return profile.rounds[key];
  }

  // Карточка определяется позицией обучения или первой записью очереди теста.
  function currentCard() {
    const r = round();
    return phase() === "learn"
      ? group().cards[r.pos]
      : cardById.get(r.queue[0]);
  }

  // Выбор существующего профиля: открыть и продолжить ровно с сохранённого места.
  function activate(id) {
    profile = database.profiles.find((p) => p.id === id);
    if (!profile) return;
    database.active = id;
    screen = "game";
    referenceKind = "phrases";
    applySettings();
    $("welcome").hidden = true;
    $("game").hidden = false;
    $("profileButton").hidden = false;
    $("profileName").textContent = profile.name;
    showChapters();
    save();
  }

  // Начальный экран: последний профиль сверху, прочие доступны без пароля.
  function showWelcome() {
    stopAll();
    screen = "welcome";
    $("welcome").hidden = false;
    $("game").hidden = true;
    $("profileButton").hidden = true;
    $("profiles").replaceChildren();
    const sorted = [...database.profiles].sort(
      (a, b) =>
        Number(b.id === database.active) - Number(a.id === database.active),
    );
    for (const p of sorted) {
      const b = document.createElement("button");
      b.className = "profile-choice";
      b.textContent =
        (p.id === database.active ? "Продолжить · " : "Играть · ") +
        p.name +
        "  🌸 " +
        p.flowers;
      b.onclick = () => activate(p.id);
      $("profiles").append(b);
    }
    $("newProfileForm").querySelector("button").textContent = sorted.length
      ? "Создать новый профиль"
      : "Начать игру";
  }

  // Один ввод имени. Если поле пустое, создаём гостевой профиль.
  $("newProfileForm").onsubmit = (e) => {
    e.preventDefault();
    const p = newProfile($("newName").value);
    database.profiles.push(p);
    $("newName").value = "";
    activate(p.id);
  };

  // В шапке показываем количество освоенных слов, фраз и наград.
  // Количество правильно пройденных карточек внутри одной большой части.
  function chapterCount(c) {
    return lesson[c.kind].slice(c.first,c.end).flatMap(g=>g.cards).filter(card=>profile.solved[card.id]).length;
  }
  function chapterSize(c) { return (c.end-c.first)*BLOCK_SIZE; }
  function currentChapter() { return chapterFor(kind(),block()); }
  function rememberChapter() {
    const c=currentChapter();
    profile.chapterProgress[c.id]={block:block(),phase:phase()};
  }
  function renderStats() {
    const c=currentChapter();
    $("wordsStat").textContent="Освоено "+chapterCount(c)+"/"+chapterSize(c);
    $("phrasesStat").textContent="Часть "+(CHAPTERS.indexOf(c)+1)+" из 4";
    $("flowersStat").textContent="🌸 "+profile.flowers;
    $("profileName").textContent=profile.name;
  }

  // Первый экран после имени: четыре крупные карточки с понятными названиями.
  function showChapters() {
    stopAll();
    rememberChapter();
    $("chapterMenu").hidden=false;
    $("studyNav").hidden=true;
    $("studySummary").hidden=true;
    $("training").hidden=true;
    $("reference").hidden=true;
    $("chapterList").replaceChildren();
    $("chapterGreeting").textContent=profile.name+", выбери раздел";
    const current=currentChapter();
    for (const [i,c] of CHAPTERS.entries()) {
      const button=document.createElement("button");
      button.className="chapter-card";
      button.dataset.chapter=c.id;
      const image=document.createElement("img");
      image.src=c.image; image.alt=""; image.className="chapter-flower";
      const text=document.createElement("span");text.className="chapter-copy";
      const badge=document.createElement("span");badge.className="chapter-tag";
      badge.textContent="Часть "+(i+1)+" · "+chapterSize(c)+(c.kind==="words"?" слов":" фраз");
      const title=document.createElement("strong");title.textContent=c.title;
      const description=document.createElement("span");description.className="chapter-desc";description.textContent=c.description;
      const count=chapterCount(c), size=chapterSize(c);
      const progress=document.createElement("span");progress.className="chapter-progress";
      progress.textContent=count===size?"✓ Часть пройдена":count+" из "+size+" освоено";
      const bar=document.createElement("span");bar.className="chapter-track";
      const fill=document.createElement("span");fill.style.width=(100*count/size)+"%";bar.append(fill);
      const action=document.createElement("span");action.className="chapter-action";
      action.textContent=count===size?"Повторить →":(profile.chapterProgress[c.id] && (count>0 || profile.rounds[c.kind+":"+profile.chapterProgress[c.id].block+":"+profile.chapterProgress[c.id].phase]))?"Продолжить →":"Начать →";
      if(c.id===current.id && count>0)button.classList.add("current-chapter");
      text.append(badge,title,description,progress,bar,action);button.append(image,text);
      button.onclick=()=>enterChapter(c.id);
      $("chapterList").append(button);
    }
    save();
    window.scrollTo(0,0);
  }
  // Выбор раздела полностью изолирует очередь и текущую позицию других частей.
  function enterChapter(id) {
    const c=CHAPTERS.find(x=>x.id===id);
    if(!c)return;
    rememberChapter();
    const saved=profile.chapterProgress[id] || {block:c.first,phase:"learn"};
    profile.cursor.kind=c.kind;
    profile.cursor.blocks[c.kind]=Math.max(c.first,Math.min(saved.block,c.end-1));
    profile.cursor.phase=saved.phase==="quiz"?"quiz":"learn";
    switchReference(false);
    save();render();window.scrollTo(0,0);
  }
  // Переход внутри выбранной части. Не позволяем незаметно выйти за её пределы.
  function navigate(nextKind,nextPhase,nextBlock) {
    stopAll();
    const c=currentChapter();
    profile.cursor.kind=c.kind;
    if(["learn","quiz"].includes(nextPhase))profile.cursor.phase=nextPhase;
    if(Number.isInteger(nextBlock))profile.cursor.blocks[c.kind]=Math.max(c.first,Math.min(nextBlock,c.end-1));
    switchReference(false);save();render();
  }
  // Справочник доступен одним нажатием из меню и из тренировки.
  function switchReference(show) {
    $("chapterMenu").hidden=true;
    $("studyNav").hidden=false;
    $("studySummary").hidden=show;
    $("training").hidden=show;
    $("reference").hidden=!show;
    $("referenceTab").classList.toggle("selected",show);
    if(show){stopAll();renderReferenceGroups();renderReference();}
  }
  $("menuTab").onclick=showChapters;
  $("menuReference").onclick=()=>switchReference(true);
  $("menuSettings").onclick=()=>$("settingsButton").click();
  $("referenceTab").onclick=()=>switchReference(true);
  $("learnTab").onclick=()=>navigate(kind(),"learn");
  $("quizTab").onclick=()=>navigate(kind(),"quiz");
  $("profileButton").onclick=showWelcome;

  // Отмена проигрывания: увеличиваем номер сеанса, чтобы старый звук не запустился позднее.
  function stopAudio() {
    audioEpoch++;
    if (audioPlayer) {
      audioPlayer.pause();
      audioPlayer = null;
    }
    if (settleAudio) {
      const done = settleAudio;
      settleAudio = null;
      done(false);
    }
    window.speechSynthesis?.cancel();
  }

  // Остановить автоматический переход можно в любой момент.
  function stopAll() {
    autoPlay = false;
    clearTimeout(autoTimer);
    autoTimer = null;
    stopAudio();
    $("autoLearn").textContent = "▶ Автопрослушивание";
  }

  // Озвучка загружается небольшими тематическими пакетами, а не все 20 МБ сразу.
  function loadPack(number) {
    if (packs.has(number)) return packs.get(number);
    const promise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "audio/audio-" + String(number).padStart(2, "0") + ".js";
      script.onload = () => resolve(true);
      script.onerror = () => {
        packs.delete(number);
        script.remove();
        resolve(false);
      };
      document.head.append(script);
    });
    packs.set(number, promise);
    return promise;
  }

  // Резервный голос браузера нужен, если аудиопакет недоступен.
  function browserSpeak(text, lang, rate, token, selected = "auto") {
    return new Promise((resolve) => {
      if (token !== audioEpoch || !window.speechSynthesis)
        return resolve(false);
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        settleAudio = null;
        resolve(ok && token === audioEpoch);
      };
      settleAudio = finish;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang === "de" ? "de-DE" : "ru-RU";
      utterance.rate = rate;
      const voice = voiceOptions.choose(lang, selected);
      // Если выбранный конкретный голос недоступен, не подменяем его.
      if (selected.startsWith("voice:") && !voice) return finish(false);
      if (voice) utterance.voice = voice;
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      try { speechSynthesis.speak(utterance); } catch { finish(false); }
    });
  }

  // Воспроизводим слово или фразу выбранным женским/мужским голосом.
  async function clip(card, lang, token) {
    const selected = lang === "de" ? profile.settings.voiceDe : profile.settings.voiceRu;
    const rate = lang === "de" ? Number(profile.settings.speed) : 0.9;
    // Голоса браузера звучат напрямую, локальные записи остаются доступными без сети.
    if (selected.startsWith("voice:")) return browserSpeak(card[lang], lang, rate, token, selected);
    if (selected === "auto" && voiceOptions.choose(lang, selected)) {
      if (await browserSpeak(card[lang], lang, rate, token, selected)) return true;
      if (token !== audioEpoch) return false;
    }
    const gender = selected === "M" ? "M" : "F";
    await loadPack(card.pack);
    if (token !== audioEpoch) return false;
    const source = window.DOCTOR_AUDIO?.[card.id + "_" + lang + gender];
    if (!source) return browserSpeak(card[lang], lang, rate, token);
    return new Promise((resolve) => {
      const player = new Audio(source);
      audioPlayer = player;
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        settleAudio = null;
        resolve(ok && token === audioEpoch);
      };
      settleAudio = finish;
      player.playbackRate = rate;
      player.onended = () => finish(true);
      player.onerror = () => finish(false);
      player.play().catch(() => finish(false));
    });
  }

  // Последовательно воспроизводим звуки; между ними короткая пауза.
  async function playSequence(items) {
    stopAudio();
    const token = audioEpoch;
    $("audioStatus").textContent = "🔊 Слушаем…";
    let success = true;
    for (const [card, lang] of items) {
      if (!(await clip(card, lang, token))) {
        success = false;
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
      if (token !== audioEpoch) return false;
    }
    if (token !== audioEpoch) return false;
    $("audioStatus").textContent = success
      ? ""
      : "Звук недоступен. Нажми «Прослушать» ещё раз.";
    return success;
  }

  // Сохраняем увиденную карточку и переходим к следующей.
  function advanceLearn() {
    const c = currentCard();
    if (!c || phase() !== "learn") return;
    stopAudio();
    clearTimeout(autoTimer);
    profile.seen[c.id] = true;
    round().pos = Math.min(BLOCK_SIZE, round().pos + 1);
    save();
    render();
    if (autoPlay && currentCard()) autoStep();
    else if (!currentCard()) stopAll();
  }

  // Автоматическое прослушивание: слово, перевод, слово. Не требует микрофона.
  async function autoStep() {
    const c = currentCard();
    if (!autoPlay || !c || phase() !== "learn") return;
    const ok = await playSequence([
      [c, "de"],
      [c, "ru"],
      [c, "de"],
    ]);
    if (autoPlay && ok) autoTimer = setTimeout(advanceLearn, 3000);
    else if (autoPlay) stopAll();
  }
  $("autoLearn").onclick = () => {
    if (autoPlay) {
      stopAll();
      return;
    }
    autoPlay = true;
    $("autoLearn").textContent = "⏸ Остановить";
    autoStep();
  };

  // Кнопки обучения.
  $("listenGerman").onclick = () => {
    stopAll();
    const c = currentCard();
    if (c) playSequence([[c, "de"]]);
  };
  $("listenRussian").onclick = () => {
    stopAll();
    const c = currentCard();
    if (c) playSequence([[c, "ru"]]);
  };
  $("listenBoth").onclick = () => {
    stopAll();
    const c = currentCard();
    if (c)
      playSequence([
        [c, "de"],
        [c, "ru"],
        [c, "de"],
      ]);
  };
  $("repeatLearn").onclick = $("listenBoth").onclick;
  $("nextLearn").onclick = () => {
    stopAll();
    advanceLearn();
  };
  $("learnToQuiz").onclick = () => navigate(kind(), "quiz");

  // Порядок четырёх вариантов сохраняется до ответа, перезагрузка не меняет вопрос.
  function choiceIds() {
    const r = round();
    if (!r.choices) r.choices = shuffle(group().cards.map((c) => c.id));
    return r.choices;
  }

  // Неправильный ответ не отнимает очков. Слово вернётся в конец блока.
  function wrongAnswer(id) {
    const r = round();
    if (!r.queue.length || r.wrong) return;
    r.wrong = id || "unknown";
    save();
    render();
  }

  // Кнопка после ошибки: переносим слово в конец, чтобы встретить его снова.
  function afterWrong() {
    const r = round();
    if (!r.wrong) return;
    stopAudio();
    r.queue.push(r.queue.shift());
    r.wrong = null;
    r.choices = null;
    save();
    render();
  }

  // Только правильный ответ начисляет цветок. Результат сразу сохраняется.
  function chooseAnswer(id) {
    const r = round();
    if (!r.queue.length || r.wrong) return;
    const correct = r.queue[0];
    if (id !== correct) {
      wrongAnswer(id);
      return;
    }
    stopAll();
    const c = cardById.get(correct);
    r.queue.shift();
    r.done.push(correct);
    r.choices = null;
    profile.solved[correct] = true;
    profile.flowers++;
    const completed = r.done.length === BLOCK_SIZE;
    save();
    render();
    // Последняя карточка блока получает особую награду с розой.
    showReward(c, completed);
  }

  // Красивое спокойное поощрение после каждого правильного задания.
  function showReward(card, completed) {
    const messages = [
      "Умничка!",
      "Отлично получилось!",
      "Ты справишься!",
      "У тебя получилось!",
    ];
    const message = completed
      ? "Как здорово! Весь блок пройден!"
      : messages[(profile.flowers - 1) % messages.length];
    $("praiseTitle").textContent = message;
    $("rewardAnswer").textContent = card.de + " — " + card.ru;
    // Чередуем разные виды цветов, чтобы награды не надоедали.
    const flowers = ["rose-red", "lotus", "lily", "aster", "tulip", "rose"];
    const flowerNames = {
      "rose-red": "Тёмно-красная роза",
      rose: "Розовая роза",
      lotus: "Лотос",
      lily: "Лилия",
      aster: "Астра",
      tulip: "Тюльпан",
    };
    const type = completed
      ? "mek"
      : flowers[(profile.flowers - 1) % flowers.length];
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const image = $("rewardImage");
    image.alt = completed
      ? "Мек дарит большой букет цветов"
      : flowerNames[type] + " раскрывается";
    image.onerror = () => {
      image.onerror = null;
      image.src = "img/" + type + "-still.png";
    };
    image.removeAttribute("src");
    if (!$("rewardDialog").open) $("rewardDialog").showModal();
    // Устанавливаем src после открытия, чтобы цветок начал распускаться заново.
    requestAnimationFrame(() => {
      image.src = "img/" + type + (reduced ? "-still.png" : ".webp");
    });
    if (
      profile.settings.soundPraise &&
      window.speechSynthesis &&
      typeof SpeechSynthesisUtterance === "function"
    ) {
      const u = new SpeechSynthesisUtterance(message);
      u.lang = "ru-RU";
      const praiseVoice = voiceOptions.choose("ru", profile.settings.voiceRu);
      if (praiseVoice) u.voice = praiseVoice;
      u.rate = 0.9;
      window.speechSynthesis?.speak(u);
    }
  }
  function closeReward() {
    stopAudio();
    if ($("rewardDialog").open) $("rewardDialog").close();
    $("rewardImage").removeAttribute("src");
  }
  $("rewardNext").onclick = closeReward;
  $("rewardClose").onclick = closeReward;
  $("rewardDialog").addEventListener("close", () => {
    stopAudio();
    $("rewardImage").removeAttribute("src");
  });
  $("unknown").onclick = () => wrongAnswer(null);
  $("nextQuiz").onclick = afterWrong;
  $("quizSpeak").onclick = () => {
    const c = currentCard();
    if (c) playSequence([[c, profile.settings.direction]]);
  };

  // Кнопка каждого варианта имеет также независимую кнопку его озвучки.
  function renderChoices() {
    const r = round();
    const c = currentCard();
    const questionLang = profile.settings.direction;
    const answerLang = questionLang === "de" ? "ru" : "de";
    $("quizInstruction").textContent =
      questionLang === "de" ? "Как переводится?" : "Как по-немецки?";
    $("quizQuestion").textContent = c[questionLang];
    $("quizQuestion").lang = questionLang;
    $("quizPron").textContent = questionLang === "de" ? "[" + c.pron + "]" : "";
    $("choices").replaceChildren();
    for (const [i, id] of choiceIds().entries()) {
      const item = cardById.get(id);
      const wrap = document.createElement("div");
      wrap.className = "choice-row";
      const choice = document.createElement("button");
      choice.className = "choice";
      choice.lang = answerLang;
      const label = document.createElement("span");
      label.textContent = i + 1 + ". " + item[answerLang];
      choice.append(label);
      // В немецких вариантах всегда показываем русское приближённое чтение.
      if (answerLang === "de") {
        const reading = document.createElement("span");
        reading.className = "reading";
        reading.lang = "ru";
        reading.textContent = "[" + item.pron + "]";
        choice.append(reading);
      }
      if (r.wrong) {
        choice.disabled = true;
        if (id === c.id) choice.classList.add("correct");
        if (id === r.wrong) choice.classList.add("wrong");
      }
      choice.onclick = () => chooseAnswer(id);
      const speaker = document.createElement("button");
      speaker.className = "choice-sound secondary";
      speaker.type = "button";
      speaker.textContent = "🔊";
      speaker.setAttribute("aria-label", "Прослушать вариант " + (i + 1));
      speaker.onclick = () => playSequence([[item, answerLang]]);
      wrap.append(choice, speaker);
      $("choices").append(wrap);
    }
    $("feedback").hidden = !r.wrong;
    if (r.wrong)
      $("feedback").textContent =
        "Ничего страшного! Правильный ответ: " +
        c[answerLang] +
        ". Повторим ещё раз.";
    $("nextQuiz").hidden = !r.wrong;
    $("unknown").hidden = !!r.wrong;
    save();
  }

  // Показываем результат всего блока и предлагаем следующий шаг.
  function renderFinish() {
    $("learnCard").hidden = true;
    $("quizCard").hidden = true;
    $("finishCard").hidden = false;
    if (phase() === "learn") {
      $("finishTitle").textContent = "Четыре карточки изучены!";
      $("finishText").textContent =
        "Теперь можно проверить, что запомнилось. Без спешки.";
      $("finishPrimary").textContent =
        "Проверить эти " + (kind() === "words" ? "слова" : "фразы") + " →";
      $("finishPrimary").onclick = () => navigate(kind(), "quiz");
    } else {
      $("finishTitle").textContent = "Блок пройден!";
      $("finishText").textContent =
        "Все четыре ответа правильные. Продолжай, когда удобно.";
      const c=currentChapter();
      if(chapterCount(c)===chapterSize(c)){
        $("finishTitle").textContent="Вся часть пройдена!";
        $("finishText").textContent="У тебя получилось! Отдохни или выбери следующую часть.";
        $("finishPrimary").textContent="Все разделы →";
        $("finishPrimary").onclick=showChapters;
      } else if(block()+1<c.end) {
        $("finishPrimary").textContent="Следующие четыре →";
        $("finishPrimary").onclick=()=>navigate(kind(),"learn",block()+1);
      } else {
        $("finishPrimary").textContent="Темы этой части";
        $("finishPrimary").onclick=()=>$("chooseBlock").click();
      }
    }
    $("finishSecondary").onclick = () => {
      delete profile.rounds[roundKey()];
      save();
      render();
    };
  }

  // Основная отрисовка: ни одного скрытого поля для ввода ответов.
  function render() {
    renderStats();
    if (!$("reference").hidden || !$("chapterMenu").hidden) return;
    const r = round();
    const c = currentCard();
    $("referenceTab").classList.remove("selected");
    $("learnTab").classList.toggle("selected", phase() === "learn");
    $("quizTab").classList.toggle("selected", phase() === "quiz");
    $("blockTitle").textContent = group().title;
    const cpart=currentChapter();
    $("blockNumber").textContent="Тема "+(block()-cpart.first+1)+" из "+(cpart.end-cpart.first);
    const done = phase() === "learn" ? r.pos : r.done.length;
    $("stepText").textContent = c
      ? phase() === "learn"
        ? "Карточка " + (done + 1) + " из 4"
        : "Правильно: " + done + " из 4"
      : "4 из 4";
    $("progressFill").style.width = (done / BLOCK_SIZE) * 100 + "%";
    $("progressBar").setAttribute("aria-valuenow", done);
    $("autoLearn").textContent = autoPlay
      ? "⏸ Остановить"
      : "▶ Автопрослушивание";
    if (!c) {
      renderFinish();
      return;
    }
    $("finishCard").hidden = true;
    $("learnCard").hidden = phase() !== "learn";
    $("quizCard").hidden = phase() !== "quiz";
    if (phase() === "learn") {
      $("learnGerman").textContent = c.de;
      $("learnPron").textContent = "[" + c.pron + "]";
      $("learnRussian").textContent = c.ru;
    } else renderChoices();
    // Предварительно загружаем записи только для текущей порции карточек.
    loadPack(c.pack).catch(() => {});
    save();
  }

  // Список тем выводится по запросу; не загромождаем основной экран.
  $("chooseBlock").onclick = () => {
    stopAll();
    const list = $("blockList");
    list.replaceChildren();
    const c=currentChapter();
    for (let i=c.first;i<c.end;i++) {
      const g=lesson[kind()][i];
      const b = document.createElement("button");
      const completed = g.cards.every((c) => profile.solved[c.id]);
      b.textContent = (completed ? "✓ " : "") + (i-c.first+1) + ". " + g.title;
      if (i === block()) b.classList.add("current");
      if (completed) b.classList.add("done");
      b.onclick = () => {
        $("blocksDialog").close();
        navigate(kind(), "learn", i);
      };
      list.append(b);
    }
    $("blocksDialog").showModal();
    list.querySelector(".current")?.scrollIntoView({ block: "nearest" });
  };
  $("closeBlocks").onclick = () => $("blocksDialog").close();

  // Справочник: поиск по обоим языкам и произношению.
  function renderReferenceGroups() {
    $("referenceWords").classList.toggle("selected", referenceKind === "words");
    $("referencePhrases").classList.toggle(
      "selected",
      referenceKind === "phrases",
    );
    $("referenceGroup").replaceChildren();
    for (const [i, g] of lesson[referenceKind].entries()) {
      const option = document.createElement("option");
      option.value = i;
      option.textContent = i + 1 + ". " + g.title;
      $("referenceGroup").append(option);
    }
  }
  function renderReference() {
    const text = $("search").value.trim().toLowerCase();
    const groups = lesson[referenceKind];
    const cards = text
      ? groups
          .flatMap((g) => g.cards)
          .filter((c) =>
            (c.de + " " + c.ru + " " + c.pron).toLowerCase().includes(text),
          )
      : groups[Number($("referenceGroup").value) || 0].cards;
    const list = $("referenceList");
    list.replaceChildren();
    if (!cards.length) {
      const msg = document.createElement("p");
      msg.textContent = "Не найдено. Попробуй другое слово.";
      list.append(msg);
    }
    for (const c of cards) {
      const line = document.createElement("div");
      line.className = "ref-item";
      const textBox = document.createElement("div");
      const de = document.createElement("strong");
      de.textContent = c.de;
      de.lang = "de";
      const pron = document.createElement("div");
      pron.className = "pron";
      pron.textContent = "[" + c.pron + "]";
      const ru = document.createElement("div");
      ru.className = "russian";
      ru.textContent = c.ru;
      textBox.append(de, pron, ru);
      const b = document.createElement("button");
      b.className = "secondary";
      b.textContent = "🔊";
      b.setAttribute("aria-label", "Произнести " + c.de);
      b.onclick = () => playSequence([[c, "de"]]);
      line.append(textBox, b);
      list.append(line);
    }
  }
  $("referenceWords").onclick = () => {
    referenceKind = "words";
    renderReferenceGroups();
    renderReference();
  };
  $("referencePhrases").onclick = () => {
    referenceKind = "phrases";
    renderReferenceGroups();
    renderReference();
  };
  $("search").oninput = renderReference;
  $("referenceGroup").onchange = () => {
    $("search").value = "";
    renderReference();
  };

  // Настройки меняют только текущий профиль и автоматически сохраняются.
  function applySettings() {
    voiceOptions.fill($("voiceDe"), "de", profile.settings.voiceDe);
    voiceOptions.fill($("voiceRu"), "ru", profile.settings.voiceRu);
    for (const id of ["speed", "direction", "fontSize"])
      $(id).value = profile.settings[id];
    $("soundPraise").checked = profile.settings.soundPraise;
    document.documentElement.classList.toggle(
      "large",
      profile.settings.fontSize === "large",
    );
  }
  $("settingsButton").onclick = () => {
    stopAll();
    applySettings();
    $("backupStatus").textContent = storageOK
      ? ""
      : "Браузер не позволяет сохранить прогресс. Сделай резервную копию.";
    $("settingsDialog").showModal();
  };
  $("closeSettings").onclick = () => { stopAudio(); $("settingsDialog").close(); };
  // При асинхронном появлении голосов Google обновляем варианты.
  window.speechSynthesis?.addEventListener("voiceschanged", () => {
    if (profile) applySettings();
  });
  // Проба выбранного голоса на короткой карточке, не меняет прогресс.
  async function previewVoice(lang) {
    stopAudio();
    const token = audioEpoch;
    const selected = profile.settings[lang === "de" ? "voiceDe" : "voiceRu"];
    $("voiceNotice").textContent = "🔊 Слушаем…";
    const ok = await clip(allCards[0], lang, token);
    if (token === audioEpoch) $("voiceNotice").textContent = ok ? "Голос готов." : "Голос недоступен. Выбери другой из списка.";
  }
  $("previewDe").onclick = () => previewVoice("de");
  $("previewRu").onclick = () => previewVoice("ru");
  $("settingsDialog").addEventListener("close", stopAudio);
  for (const id of ["voiceDe", "voiceRu", "speed", "direction", "fontSize"]) {
    $(id).onchange = () => {
      stopAudio();
      profile.settings[id] = $(id).value;
      applySettings();
      save();
      render();
    };
  }
  $("soundPraise").onchange = () => {
    profile.settings.soundPraise = $("soundPraise").checked;
    save();
  };
  $("profileSwitch").onclick = () => {
    $("settingsDialog").close();
    showWelcome();
  };

  // Экспорт содержит только прогресс выбранного ученика, не публикуется в GitHub.
  $("exportProgress").onclick = () => {
    const raw = JSON.stringify({ version: 1, profile }, null, 2);
    const url = URL.createObjectURL(
      new Blob([raw], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "beim-arzt-progress.json";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $("backupStatus").textContent =
      "Копия сохранена. Этот файл можно перенести на другое устройство.";
  };

  // Импорт создаёт отдельную копию, не стирая уже существующие достижения.
  $("importProgress").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw Error("Слишком большой файл.");
      const data = JSON.parse(await file.text());
      if (data.version !== 1 || !data.profile)
        throw Error("Это не резервная копия этой игры.");
      const p = validProfile(data.profile);
      if (!p) throw Error("Не удалось прочитать профиль.");
      p.id = makeId();
      if (database.profiles.some((x) => x.name === p.name))
        p.name = (p.name + " (копия)").slice(0, 40);
      database.profiles.push(p);
      $("settingsDialog").close();
      activate(p.id);
    } catch (error) {
      $("backupStatus").textContent =
        "Не удалось восстановить: " + error.message;
    } finally {
      e.target.value = "";
    }
  };

  // Перед уходом со страницы сохраняем состояние и останавливаем запись.
  window.addEventListener("pagehide", () => {
    save();
    stopAll();
  });
  // Сервис-воркер сохраняет оболочку и прослушанные пакеты для дальнейшей офлайн-работы.
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
  showWelcome();
})();
