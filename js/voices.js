// Голоса устройства — отдельный модуль, без платного API.
(() => {
  "use strict";
  // Ключ сохраняет настоящий идентификатор браузерного голоса.
  const key = v => "voice:" + v.voiceURI;
  // Берём только голоса нужного языка и ставим Google первыми.
  const list = lang => (window.speechSynthesis?.getVoices() || [])
    .filter(v => v.lang.toLowerCase().startsWith(lang))
    .sort((a,b) => Number(/google/i.test(b.name)) - Number(/google/i.test(a.name)) || a.name.localeCompare(b.name));
  // Сохранённые старые F/M совместимы с обновлением.
  const valid = value => typeof value === "string" && (["F","M","auto"].includes(value) || (value.startsWith("voice:") && value.length < 500));
  // Автоматический вариант предпочитает Google; явный выбор не подменяем.
  const choose = (lang, value) => {
    const voices = list(lang);
    return value?.startsWith("voice:") ? voices.find(v => key(v) === value) : voices[0];
  };
  // Наполняем список реальными именами, а не только полом диктора.
  function fill(select, lang, value) {
    select.replaceChildren();
    function add(id, label) {
      const o = document.createElement("option");
      o.value = id;
      o.textContent = label;
      select.append(o);
    }
    const names = list(lang);
    add("auto", "Авто · Google, если доступен");
    for (const voice of names) add(key(voice), voice.name);
    add("F", lang === "de" ? "Запись · Katja" : "Запись · Irina");
    add("M", lang === "de" ? "Запись · Stefan" : "Запись · Pavel");
    // На другом устройстве список может отличаться: не стираем выбор.
    if (valid(value) && ![...select.options].some(o => o.value === value))
      add(value, "Недоступен: " + value.slice(6));
    select.value = valid(value) ? value : "auto";
  }
  window.DOCTOR_VOICES = { list, choose, valid, fill };
})();
