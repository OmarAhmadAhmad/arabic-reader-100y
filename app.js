const STORAGE_KEY = "arabic_reader_progress_v1";

const state = {
  stories: [],
  currentStory: null,
  fontSizeRem: 1.25,
  progress: loadProgress()
};

function loadProgress() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {
      completed: [],
      roots: []
    };
  } catch {
    return { completed: [], roots: [] };
  }
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
  renderStats();
}

function renderStats() {
  document.getElementById("completedCount").textContent = state.progress.completed.length;
  document.getElementById("rootsCount").textContent = state.progress.roots.length;
}

async function init() {
  renderStats();
  const res = await fetch("stories/story-001.json");
  const story = await res.json();
  state.stories = [story];
  renderLibrary();
  bindEvents();
}

function renderLibrary() {
  const ageFilter = document.getElementById("ageFilter").value;
  const grid = document.getElementById("libraryView");
  grid.innerHTML = "";

  const filtered = state.stories.filter(s =>
    ageFilter === "all" ? true : s.age_group === ageFilter || s.age_group === "7-14"
  );

  filtered.forEach(story => {
    const card = document.createElement("div");
    card.className = "card";
    const statusLabel = story.status === "verified" ? "مُراجع لغوياً" : "قيد المراجعة";
    card.innerHTML = `
      <div>
        <span class="tag">العمر: ${story.age_group}</span>
        <span class="tag">${statusLabel}</span>
        <h3>${story.title}</h3>
        <p class="subtitle">${story.body.slice(0, 110)}...</p>
      </div>
      <button type="button" class="btn btn-primary" data-id="${story.id}">ابدأ القراءة</button>
    `;
    card.querySelector("button").addEventListener("click", () => openStory(story));
    grid.appendChild(card);
  });
}

function openStory(story) {
  state.currentStory = story;
  document.getElementById("libraryView").classList.add("hidden");
  document.getElementById("readerView").classList.remove("hidden");
  document.getElementById("storyTitle").textContent = story.title;
  document.getElementById("storyMeta").textContent =
    `الفئة العمرية: ${story.age_group} • المصادر: ${story.sources.join("، ")}`;

  renderStoryText();
  renderRoots();
  renderQuiz();
}

function getDiacriticsText(story, mode) {
  if (mode === "full" && story.diacritics?.full) return story.diacritics.full;
  if (mode === "light" && story.diacritics?.light) return story.diacritics.light;
  return story.body;
}

function renderStoryText() {
  const story = state.currentStory;
  const mode = document.getElementById("diacriticsMode").value;
  let text = getDiacriticsText(story, mode);

  story.roots.forEach(item => {
    const pattern = new RegExp(`(${item.word})`, "g");
    text = text.replace(
      pattern,
      `<span class="root-word" data-word="${item.word}">$1</span>`
    );
  });

  const bodyEl = document.getElementById("storyBody");
  bodyEl.style.fontSize = `${state.fontSizeRem}rem`;
  bodyEl.innerHTML = text;

  bodyEl.querySelectorAll(".root-word").forEach(el => {
    el.addEventListener("click", () => showRootModal(el.dataset.word));
  });
}

function renderRoots() {
  const list = document.getElementById("rootsList");
  list.innerHTML = "";
  state.currentStory.roots.forEach(item => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-secondary";
    btn.textContent = `${item.word} (${item.root})`;
    btn.addEventListener("click", () => showRootModal(item.word));
    list.appendChild(btn);
  });
}

function showRootModal(word) {
  const item = state.currentStory.roots.find(r => r.word === word);
  if (!item) return;

  if (!state.progress.roots.includes(item.root)) {
    state.progress.roots.push(item.root);
    saveProgress();
  }

  document.getElementById("modalContent").innerHTML = `
    <h3>الكلمة: ${item.word}</h3>
    <p><strong>الجذر:</strong> ${item.root}</p>
    <p><strong>المعنى في السياق:</strong> ${item.meaning}</p>
  `;
  document.getElementById("rootModal").classList.remove("hidden");
}

function renderQuiz() {
  const quizEl = document.getElementById("quizList");
  quizEl.innerHTML = "";
  state.currentStory.questions.forEach((item, idx) => {
    const box = document.createElement("div");
    box.style.marginBottom = "0.85rem";
    box.innerHTML = `
      <p><strong>${idx + 1}. ${item.q}</strong></p>
      <button type="button" class="btn btn-ghost">إظهار الإجابة</button>
      <p class="subtitle hidden" style="margin-top:0.35rem;">${item.a}</p>
    `;
    const btn = box.querySelector("button");
    const ans = box.querySelectorAll("p")[1];
    btn.addEventListener("click", () => ans.classList.toggle("hidden"));
    quizEl.appendChild(box);
  });
}

function bindEvents() {
  document.getElementById("ageFilter").addEventListener("change", renderLibrary);

  document.getElementById("themeToggle").addEventListener("click", () => {
    const isDark = document.body.dataset.theme === "dark";
    document.body.dataset.theme = isDark ? "light" : "dark";
    document.getElementById("themeToggle").textContent = isDark ? "الوضع الليلي" : "الوضع النهاري";
  });

  document.getElementById("backBtn").addEventListener("click", () => {
    window.speechSynthesis?.cancel();
    document.getElementById("readerView").classList.add("hidden");
    document.getElementById("libraryView").classList.remove("hidden");
  });

  document.getElementById("diacriticsMode").addEventListener("change", renderStoryText);

  document.getElementById("fontLarger").addEventListener("click", () => {
    state.fontSizeRem = Math.min(2.0, +(state.fontSizeRem + 0.15).toFixed(2));
    document.getElementById("storyBody").style.fontSize = `${state.fontSizeRem}rem`;
  });

  document.getElementById("fontSmaller").addEventListener("click", () => {
    state.fontSizeRem = Math.max(1.0, +(state.fontSizeRem - 0.15).toFixed(2));
    document.getElementById("storyBody").style.fontSize = `${state.fontSizeRem}rem`;
  });

  document.getElementById("speakBtn").addEventListener("click", () => {
    if (!("speechSynthesis" in window) || !state.currentStory) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(getDiacriticsText(state.currentStory, "full"));
    utterance.lang = "ar-SA";
    window.speechSynthesis.speak(utterance);
  });

  document.getElementById("completeBtn").addEventListener("click", () => {
    const id = state.currentStory.id;
    if (!state.progress.completed.includes(id)) {
      state.progress.completed.push(id);
      saveProgress();
    }
    alert("تم حفظ إنجازك بنجاح!");
  });

  document.getElementById("reportBtn").addEventListener("click", () => {
    alert("يمكنك تسجيل الملاحظة اللغوية في ملف القصة أو عبر GitHub Issues لمراجعتها.");
  });

  document.getElementById("closeModal").addEventListener("click", () => {
    document.getElementById("rootModal").classList.add("hidden");
  });
}

init();
