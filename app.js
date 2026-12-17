const STORAGE_KEY = "arabic_reader_progress_v1";

const SUPABASE_URL = "https://ltzfdcpepxsdfxpyhmtz.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imx0emZkY3BlcHhzZGZ4cHlobXR6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc0MjM2NDcsImV4cCI6MjExMjk5OTY0N30.ph161u6eh661b31gBZPRw59S0mGSZkHEU4oxjUJV-e4";

const SUPABASE_HEADERS = {
  "Content-Type": "application/json",
  "apikey": SUPABASE_ANON_KEY,
  "Authorization": `Bearer ${SUPABASE_ANON_KEY}`
};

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
  const completedEl = document.getElementById("completedCount");
  const rootsEl = document.getElementById("rootsCount");
  if (completedEl) completedEl.textContent = state.progress.completed.length;
  if (rootsEl) rootsEl.textContent = state.progress.roots.length;
}

function isSupabaseConfigured() {
  return (
    SUPABASE_URL.startsWith("https://") &&
    !SUPABASE_URL.includes("YOUR_PROJECT_REF") &&
    !SUPABASE_ANON_KEY.includes("YOUR_SUPABASE_ANON_KEY")
  );
}

async function sendLinguisticFeedback({ storyId, issueType, note }) {
  if (!isSupabaseConfigured()) {
    return { ok: false, offlineOrUnconfigured: true };
  }

  const response = await fetch(`${SUPABASE_URL}/rest/v1/linguistic_feedback`, {
    method: "POST",
    headers: {
      ...SUPABASE_HEADERS,
      "Prefer": "return=minimal"
    },
    body: JSON.stringify({
      story_id: storyId,
      issue_type: issueType,
      note: note.trim(),
      status: "open"
    })
  });

  return { ok: response.ok, status: response.status };
}

async function syncCompletionToSupabase(storyId) {
  if (!isSupabaseConfigured()) return;

  try {
    await fetch(`${SUPABASE_URL}/rest/v1/rpc/increment_story_completion`, {
      method: "POST",
      headers: SUPABASE_HEADERS,
      body: JSON.stringify({ target_story_id: storyId })
    });
  } catch {
    // يظل التقدم محفوظاً محلياً على جهاز الطالب حتى لو تعذر الاتصال بالشبكة
  }
}

function normalizeStory(raw, indexFallback = {}) {
  const id = raw.id || indexFallback.id || "story-001";
  const title = raw.title || indexFallback.title || "قصة بدون عنوان";
  const ageGroup = raw.age_group || indexFallback.age_group || "7-14";
  const track = raw.track || indexFallback.track || "";
  const status = raw.status || indexFallback.status || "verified";
  const sources = Array.isArray(raw.sources) && raw.sources.length
    ? raw.sources
    : (raw.source ? [raw.source] : ["مكتبة القصص التفاعلية"]);

  const scenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  const body = typeof raw.body === "string" && raw.body.trim()
    ? raw.body
    : scenes.map(sc => sc.text || "").filter(Boolean).join("\n\n");

  const summary = raw.summary || indexFallback.summary || body.slice(0, 110);
  const cover = raw.cover || indexFallback.cover || scenes[0]?.image || "";

  let roots = Array.isArray(raw.roots) ? [...raw.roots] : [];
  if (roots.length === 0) {
    scenes.forEach(sc => {
      if (sc.root) {
        roots.push({
          word: sc.root_word || sc.root,
          root: sc.root,
          meaning: sc.root_meaning || `جذر ورد في مشهد: ${sc.text ? sc.text.slice(0, 60) + "..." : title}`
        });
      }
    });
  }

  let questions = Array.isArray(raw.questions) ? [...raw.questions] : [];
  if (questions.length === 0) {
    scenes.forEach(sc => {
      if (sc.quiz && sc.quiz.question) {
        const correctOpt = Array.isArray(sc.quiz.options)
          ? sc.quiz.options[sc.quiz.answer_index]
          : "";
        questions.push({
          q: sc.quiz.question,
          a: [correctOpt, sc.quiz.explanation].filter(Boolean).join(" — ") || "راجع المشهد للإجابة."
        });
      }
    });
  }

  return {
    ...raw,
    id,
    title,
    age_group: ageGroup,
    track,
    status,
    sources,
    body,
    summary,
    cover,
    scenes,
    roots,
    questions,
    file: raw.file || indexFallback.file || `stories/${id}.json`
  };
}

async function fetchAllStories() {
  let indexData = [];
  try {
    const idxRes = await fetch("stories/stories-index.json");
    if (idxRes.ok) {
      indexData = await idxRes.json();
    }
  } catch {
    indexData = [];
  }

  if (Array.isArray(indexData) && indexData.length > 0) {
    const loaded = await Promise.all(
      indexData.map(async (item) => {
        const filePath = item.file || `stories/${item.id}.json`;
        try {
          const r = await fetch(filePath);
          if (!r.ok) return normalizeStory(item, item);
          const fullJson = await r.json();
          return normalizeStory(fullJson, item);
        } catch {
          return normalizeStory(item, item);
        }
      })
    );
    return loaded;
  }

  // احتياطي في حال عدم وجود stories-index.json: تحميل story-001.json حتى story-100.json
  const ids = Array.from({ length: 100 }, (_, i) => `story-${String(i + 1).padStart(3, "0")}`);
  const results = await Promise.all(
    ids.map(async (id) => {
      try {
        const r = await fetch(`stories/${id}.json`);
        if (!r.ok) return null;
        const j = await r.json();
        return normalizeStory(j, { id });
      } catch {
        return null;
      }
    })
  );
  return results.filter(Boolean);
}

function matchesAgeFilter(story, ageFilter) {
  if (!ageFilter || ageFilter === "all") return true;
  if (story.age_group === ageFilter || story.age_group === "7-14") return true;
  if (ageFilter === "7-10" && story.track === "young") return true;
  if (ageFilter === "11-14" && story.track === "mid") return true;
  if ((ageFilter === "15+" || ageFilter === "senior") && story.track === "senior") return true;
  return false;
}

async function init() {
  renderStats();
  bindEvents();
  const grid = document.getElementById("libraryView");
  if (grid) {
    grid.innerHTML = `<p class="subtitle">جارٍ تحميل القصص...</p>`;
  }
  state.stories = await fetchAllStories();
  renderLibrary();
}

function renderLibrary() {
  const ageFilterEl = document.getElementById("ageFilter");
  const ageFilter = ageFilterEl ? ageFilterEl.value : "all";
  const grid = document.getElementById("libraryView");
  if (!grid) return;
  grid.innerHTML = "";

  const filtered = state.stories.filter(s => matchesAgeFilter(s, ageFilter));

  if (filtered.length === 0) {
    grid.innerHTML = `<p class="subtitle">لا توجد قصص مطابقة للفلتر المحدد حالياً.</p>`;
    return;
  }

  filtered.forEach(story => {
    const card = document.createElement("div");
    card.className = "card";
    const statusLabel = story.status === "verified" ? "مُراجع لغوياً" : "قيد المراجعة";
    const coverHtml = story.cover
      ? `<img src="${story.cover}" alt="${story.title}" loading="lazy" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;margin-bottom:0.5rem;" />`
      : "";

    card.innerHTML = `
      <div>
        ${coverHtml}
        <span class="tag">العمر: ${story.age_group}</span>
        <span class="tag">${statusLabel}</span>
        <h3>${story.title}</h3>
        <p class="subtitle">${(story.summary || "").slice(0, 110)}...</p>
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
  return story.body || "";
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderStoryText() {
  const story = state.currentStory;
  const modeEl = document.getElementById("diacriticsMode");
  const mode = modeEl ? modeEl.value : "none";
  let text = getDiacriticsText(story, mode);

  (story.roots || []).forEach(item => {
    if (!item.word) return;
    const pattern = new RegExp(`(${escapeRegExp(item.word)})`, "g");
    text = text.replace(
      pattern,
      `<span class="root-word" data-word="${item.word}">$1</span>`
    );
  });

  const bodyEl = document.getElementById("storyBody");
  bodyEl.style.fontSize = `${state.fontSizeRem}rem`;
  bodyEl.innerHTML = text.replace(/\n\n/g, "</p><p>").replace(/^/, "<p>").concat("</p>");

  bodyEl.querySelectorAll(".root-word").forEach(el => {
    el.addEventListener("click", () => showRootModal(el.dataset.word));
  });
}

function renderRoots() {
  const list = document.getElementById("rootsList");
  list.innerHTML = "";
  (state.currentStory.roots || []).forEach(item => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-secondary";
    btn.textContent = `${item.word} (${item.root})`;
    btn.addEventListener("click", () => showRootModal(item.word));
    list.appendChild(btn);
  });
}

function showRootModal(word) {
  const item = (state.currentStory.roots || []).find(r => r.word === word);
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
  (state.currentStory.questions || []).forEach((item, idx) => {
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

function openFeedbackModal() {
  document.getElementById("feedbackStatus").textContent = "";
  document.getElementById("feedbackNote").value = "";
  document.getElementById("feedbackModal").classList.remove("hidden");
}

function closeFeedbackModal() {
  document.getElementById("feedbackModal").classList.add("hidden");
}

function bindEvents() {
  document.getElementById("ageFilter")?.addEventListener("change", renderLibrary);

  document.getElementById("themeToggle")?.addEventListener("click", () => {
    const isDark = document.body.dataset.theme === "dark";
    document.body.dataset.theme = isDark ? "light" : "dark";
    document.getElementById("themeToggle").textContent = isDark ? "الوضع الليلي" : "الوضع النهاري";
  });

  document.getElementById("backBtn")?.addEventListener("click", () => {
    window.speechSynthesis?.cancel();
    document.getElementById("readerView").classList.add("hidden");
    document.getElementById("libraryView").classList.remove("hidden");
  });

  document.getElementById("diacriticsMode")?.addEventListener("change", renderStoryText);

  document.getElementById("fontLarger")?.addEventListener("click", () => {
    state.fontSizeRem = Math.min(2.0, +(state.fontSizeRem + 0.15).toFixed(2));
    document.getElementById("storyBody").style.fontSize = `${state.fontSizeRem}rem`;
  });

  document.getElementById("fontSmaller")?.addEventListener("click", () => {
    state.fontSizeRem = Math.max(1.0, +(state.fontSizeRem - 0.15).toFixed(2));
    document.getElementById("storyBody").style.fontSize = `${state.fontSizeRem}rem`;
  });

  document.getElementById("speakBtn")?.addEventListener("click", () => {
    if (!("speechSynthesis" in window) || !state.currentStory) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(getDiacriticsText(state.currentStory, "full"));
    utterance.lang = "ar-SA";
    window.speechSynthesis.speak(utterance);
  });

  document.getElementById("completeBtn")?.addEventListener("click", async () => {
    if (!state.currentStory) return;
    const id = state.currentStory.id;
    if (!state.progress.completed.includes(id)) {
      state.progress.completed.push(id);
      saveProgress();
      await syncCompletionToSupabase(id);
    }
    alert("تم حفظ إنجازك بنجاح!");
  });

  document.getElementById("reportBtn")?.addEventListener("click", () => {
    if (!state.currentStory) return;
    openFeedbackModal();
  });

  document.getElementById("closeFeedbackModal")?.addEventListener("click", closeFeedbackModal);

  document.getElementById("feedbackForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.currentStory) return;

    const issueType = document.getElementById("issueType").value;
    const note = document.getElementById("feedbackNote").value.trim();
    const statusEl = document.getElementById("feedbackStatus");
    const submitBtn = document.getElementById("submitFeedbackBtn");

    if (note.length < 5) {
      statusEl.textContent = "يرجى كتابة ملاحظة أوضح (5 أحرف على الأقل).";
      return;
    }

    submitBtn.disabled = true;
    statusEl.textContent = "جارٍ إرسال التنبيه...";

    try {
      const result = await sendLinguisticFeedback({
        storyId: state.currentStory.id,
        issueType,
        note
      });

      if (result.ok) {
        statusEl.textContent = "تم إرسال التنبيه اللغوي بنجاح، شكراً لمساهمتك في إتقان اللغة!";
        document.getElementById("feedbackForm").reset();
      } else if (result.offlineOrUnconfigured) {
        statusEl.textContent = "أضف رابط ومفتاح Supabase في app.js لتفعيل الإرسال السحابي المباشر.";
      } else {
        statusEl.textContent = "تعذر الإرسال حالياً، حاول مرة أخرى لاحقاً.";
      }
    } catch {
      statusEl.textContent = "لا يوجد اتصال بالإنترنت حالياً؛ يمكنك المحاولة عند عودة الاتصال.";
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById("closeModal")?.addEventListener("click", () => {
    document.getElementById("rootModal").classList.add("hidden");
  });
}

init();
