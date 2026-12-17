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
  currentSceneIdx: 0,
  fontSizeRem: 1.28,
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

function updateStoriesCountLabel(shownCount, totalCount) {
  const labelEl = document.getElementById("storiesCountLabel");
  if (!labelEl) return;
  labelEl.textContent = shownCount === totalCount
    ? `إجمالي القصص المعروضة: ${shownCount}`
    : `المعروض: ${shownCount} من ${totalCount} قصة`;
}

function stripDiacritics(str = "") {
  return String(str).replace(/[\u064B-\u065F\u0670]/g, "");
}

function applyTextMode(str = "", mode = "full") {
  return mode === "plain" ? stripDiacritics(str) : String(str);
}

function buildAssetCandidates(rawPath = "", storyId = "story-001", kind = "cover", sceneNum = 1) {
  const candidates = [];
  const clean = String(rawPath || "").trim().replace(/^\/+/, "");
  if (clean) {
    candidates.push(clean);
    if (clean.startsWith("assets/")) {
      candidates.push(`assets/${clean}`);
    }
  }
  if (kind === "cover") {
    candidates.push(`assets/stories/${storyId}/cover.svg`);
    candidates.push(`assets/stories/${storyId}/cover.png`);
    candidates.push(`assets/stories/${storyId}/scene-1.svg`);
  } else {
    candidates.push(`assets/stories/${storyId}/scene-${sceneNum}.svg`);
    candidates.push(`assets/stories/${storyId}/scene-${sceneNum}.png`);
    candidates.push(`assets/stories/${storyId}/cover.svg`);
  }
  return [...new Set(candidates)];
}

function attachSmartImageFallback(imgEl, candidates = []) {
  if (!imgEl || !Array.isArray(candidates) || candidates.length === 0) return;
  let idx = 0;
  imgEl.src = candidates[0];
  imgEl.addEventListener("error", () => {
    idx += 1;
    if (idx < candidates.length) {
      imgEl.src = candidates[idx];
    } else {
      const wrap = imgEl.closest(".card-cover-wrap, .scene-img-wrap");
      if (wrap) wrap.style.display = "none";
      else imgEl.style.display = "none";
    }
  });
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

function normalizeStory(raw = {}, fallback = {}) {
  const id = raw.id || fallback.id || "story-001";
  const title = raw.title || fallback.title || "قصة بدون عنوان";
  const ageGroup = raw.age_group || fallback.age_group || "7–10 سنوات";
  const track = raw.track || fallback.track || "";
  const status = raw.status || fallback.status || "verified";
  const sources = Array.isArray(raw.sources) && raw.sources.length
    ? raw.sources
    : (raw.source ? [raw.source] : ["واحة القراءة العربية"]);

  const scenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  const body = typeof raw.body === "string" && raw.body.trim()
    ? raw.body
    : scenes.map(sc => sc.text || "").filter(Boolean).join("\n\n");

  const summary = raw.summary || fallback.summary || stripDiacritics(body).slice(0, 115);
  const cover = raw.cover || fallback.cover || scenes[0]?.image || `assets/stories/${id}/cover.svg`;

  let roots = Array.isArray(raw.roots) ? [...raw.roots] : [];
  if (roots.length === 0) {
    if (fallback.root_highlight || raw.root_highlight) {
      const mainRoot = raw.root_highlight || fallback.root_highlight;
      roots.push({
        word: title,
        root: mainRoot,
        meaning: summary || "جذر محوري في القصة."
      });
    }
    scenes.forEach(sc => {
      if (sc.root) {
        const label = sc.root_word || `مشهد ${sc.scene_number || ""}`.trim();
        const exists = roots.some(r => r.root === sc.root && r.word === label);
        if (!exists) {
          roots.push({
            word: label,
            root: sc.root,
            meaning: sc.root_meaning || `جذر مرتبط بأحداث هذا المشهد.`
          });
        }
      }
    });
  }

  let questions = Array.isArray(raw.questions) ? [...raw.questions] : [];
  if (questions.length === 0) {
    scenes.forEach((sc, idx) => {
      if (sc.quiz && sc.quiz.question) {
        questions.push({
          q: sc.quiz.question,
          options: Array.isArray(sc.quiz.options) ? sc.quiz.options : [],
          answer_index: typeof sc.quiz.answer_index === "number" ? sc.quiz.answer_index : 0,
          explanation: sc.quiz.explanation || "",
          a: Array.isArray(sc.quiz.options)
            ? [sc.quiz.options[sc.quiz.answer_index ?? 0], sc.quiz.explanation].filter(Boolean).join(" — ")
            : (sc.quiz.explanation || "راجع أحداث المشهد.")
        });
      }
    });
  }

  return {
    ...fallback,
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
    questions
  };
}

async function fetchAllStories() {
  let indexList = [];
  try {
    const res = await fetch("stories/stories-index.json");
    if (res.ok) {
      indexList = await res.json();
    }
  } catch {
    indexList = [];
  }

  if (Array.isArray(indexList) && indexList.length > 0) {
    const loaded = await Promise.all(
      indexList.map(async (item) => {
        const filePath = item.file || `stories/${item.id}.json`;
        try {
          const r = await fetch(filePath);
          if (!r.ok) return normalizeStory(item, item);
          const full = await r.json();
          return normalizeStory(full, item);
        } catch {
          return normalizeStory(item, item);
        }
      })
    );
    return loaded;
  }

  const ids = Array.from({ length: 100 }, (_, i) => `story-${String(i + 1).padStart(3, "0")}`);
  const fallbackList = await Promise.all(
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
  return fallbackList.filter(Boolean);
}

function matchesAgeFilter(story, filterVal) {
  if (!filterVal || filterVal === "all") return true;
  if (filterVal === "7-10") {
    return story.track === "young" || String(story.age_group).includes("7–10") || String(story.age_group).includes("7-10");
  }
  if (filterVal === "11-14") {
    return story.track === "mid" || String(story.age_group).includes("11–14") || String(story.age_group).includes("11-14");
  }
  if (filterVal === "15+") {
    return story.track === "senior" || String(story.age_group).includes("15+");
  }
  return story.age_group === filterVal;
}

async function init() {
  renderStats();
  bindEvents();
  const grid = document.getElementById("libraryView");
  if (grid) {
    grid.innerHTML = `<p class="subtitle">جارٍ تحميل قصص واحة القراءة...</p>`;
  }
  state.stories = await fetchAllStories();
  renderLibrary();
}

function renderLibrary() {
  const ageFilter = document.getElementById("ageFilter")?.value || "all";
  const grid = document.getElementById("libraryView");
  if (!grid) return;
  grid.innerHTML = "";

  const filtered = state.stories.filter(s => matchesAgeFilter(s, ageFilter));
  updateStoriesCountLabel(filtered.length, state.stories.length);

  if (filtered.length === 0) {
    grid.innerHTML = `<p class="subtitle">لا توجد قصص مطابقة للفئة المحددة.</p>`;
    return;
  }

  filtered.forEach(story => {
    const card = document.createElement("div");
    card.className = "card";
    const statusLabel = story.status === "verified" ? "مُراجع لغوياً" : "قيد المراجعة";
    const candidates = buildAssetCandidates(story.cover, story.id, "cover", 1);

    card.innerHTML = `
      <div>
        <div class="card-cover-wrap">
          <img class="card-cover" alt="${stripDiacritics(story.title)}" loading="lazy" />
        </div>
        <div class="card-tags">
          <span class="tag">${story.track_label || story.age_group}</span>
          <span class="tag tag-warm">${story.read_time || "3 دقائق"}</span>
          <span class="tag">${statusLabel}</span>
        </div>
        <h3>${story.title}</h3>
        <p class="subtitle">${(story.summary || "").slice(0, 120)}</p>
      </div>
      <button type="button" class="btn btn-primary" data-id="${story.id}">ابدأ القراءة</button>
    `;

    const imgEl = card.querySelector(".card-cover");
    attachSmartImageFallback(imgEl, candidates);

    card.querySelector("button").addEventListener("click", () => openStory(story));
    grid.appendChild(card);
  });
}

function openStory(story) {
  state.currentStory = story;
  state.currentSceneIdx = 0;
  document.getElementById("libraryView").classList.add("hidden");
  document.getElementById("readerView").classList.remove("hidden");
  document.getElementById("storyTitle").textContent = story.title;
  document.getElementById("storyMeta").textContent =
    `الفئة العمرية: ${story.age_group}${story.read_time ? ` • مدة القراءة: ${story.read_time}` : ""} • المصادر: ${story.sources.join("، ")}`;

  renderStoryText();
  renderRoots();
  renderQuiz();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function getDiacriticsText(story, mode) {
  if (Array.isArray(story.scenes) && story.scenes.length > 0) {
    const scene = story.scenes[state.currentSceneIdx] || story.scenes[0];
    return applyTextMode(scene.text || "", mode);
  }
  if (mode === "full" && story.diacritics?.full) return story.diacritics.full;
  if (mode === "light" && story.diacritics?.light) return story.diacritics.light;
  return applyTextMode(story.body || "", mode);
}

function renderStoryText() {
  const story = state.currentStory;
  if (!story) return;

  const mode = document.getElementById("diacriticsMode")?.value || "full";
  const bodyEl = document.getElementById("storyBody");
  bodyEl.style.fontSize = `${state.fontSizeRem}rem`;

  if (Array.isArray(story.scenes) && story.scenes.length > 0) {
    const scene = story.scenes[state.currentSceneIdx] || story.scenes[0];
    const sceneNum = state.currentSceneIdx + 1;
    const candidates = buildAssetCandidates(scene.image, story.id, "scene", sceneNum);
    const rootBadge = scene.root
      ? `<div class="card-tags"><span class="tag">جذر المشهد: ${scene.root}</span></div>`
      : "";

    const dotsHtml = story.scenes
      .map((_, i) => `<button type="button" class="scene-dot ${i === state.currentSceneIdx ? "active" : ""}" aria-label="مشهد ${i + 1}" data-idx="${i}"></button>`)
      .join("");

    bodyEl.innerHTML = `
      <div class="story-book-stage">
        <div class="scene-img-wrap">
          <img class="scene-img" alt="${stripDiacritics(scene.image_alt || story.title)}" />
        </div>
        ${rootBadge}
        <p>${applyTextMode(scene.text || "", mode)}</p>
        <div class="scene-dots">${dotsHtml}</div>
        <div class="scene-nav">
          <button id="prevSceneBtn" type="button" class="btn btn-secondary" ${state.currentSceneIdx === 0 ? "disabled" : ""}>← المشهد السابق</button>
          <span class="subtitle">مشهد ${sceneNum} من ${story.scenes.length}</span>
          <button id="nextSceneBtn" type="button" class="btn btn-primary" ${state.currentSceneIdx >= story.scenes.length - 1 ? "disabled" : ""}>المشهد التالي →</button>
        </div>
      </div>
    `;

    attachSmartImageFallback(bodyEl.querySelector(".scene-img"), candidates);

    bodyEl.querySelectorAll(".scene-dot").forEach(dot => {
      dot.addEventListener("click", () => {
        state.currentSceneIdx = Number(dot.dataset.idx);
        renderStoryText();
      });
    });

    document.getElementById("prevSceneBtn")?.addEventListener("click", () => {
      if (state.currentSceneIdx > 0) {
        state.currentSceneIdx -= 1;
        renderStoryText();
      }
    });

    document.getElementById("nextSceneBtn")?.addEventListener("click", () => {
      if (state.currentSceneIdx < story.scenes.length - 1) {
        state.currentSceneIdx += 1;
        renderStoryText();
      }
    });
    return;
  }

  const rawText = getDiacriticsText(story, mode);
  const paragraphs = rawText.split(/\n\n+/).map(p => `<p>${p}</p>`).join("");
  bodyEl.innerHTML = `<div class="story-book-stage">${paragraphs}</div>`;
}

function renderRoots() {
  const list = document.getElementById("rootsList");
  list.innerHTML = "";
  const roots = state.currentStory?.roots || [];
  if (roots.length === 0) {
    list.innerHTML = `<span class="subtitle">لا توجد جذور مسجلة لهذه القصة.</span>`;
    return;
  }

  roots.forEach(item => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-secondary";
    btn.textContent = `${item.word} (${item.root})`;
    btn.addEventListener("click", () => showRootModal(item.root, item.word));
    list.appendChild(btn);
  });
}

function showRootModal(rootCode, wordLabel) {
  const item = (state.currentStory?.roots || []).find(r => r.root === rootCode || r.word === wordLabel);
  if (!item) return;

  if (!state.progress.roots.includes(item.root)) {
    state.progress.roots.push(item.root);
    saveProgress();
  }

  document.getElementById("modalContent").innerHTML = `
    <h3>${item.word}</h3>
    <p><strong>الجذر:</strong> ${item.root}</p>
    <p><strong>المعنى أو الفكرة:</strong> ${item.meaning}</p>
  `;
  document.getElementById("rootModal").classList.remove("hidden");
}

function renderQuiz() {
  const quizEl = document.getElementById("quizList");
  quizEl.innerHTML = "";
  const questions = state.currentStory?.questions || [];
  if (questions.length === 0) {
    quizEl.innerHTML = `<p class="subtitle">لا توجد أسئلة مضافة لهذه القصة.</p>`;
    return;
  }

  questions.forEach((item, idx) => {
    const box = document.createElement("div");
    box.className = "quiz-card";

    const hasOptions = Array.isArray(item.options) && item.options.length > 0;
    const optionsHtml = hasOptions
      ? `<div class="quiz-options">${item.options.map((opt, oIdx) =>
          `<button type="button" class="quiz-option-btn" data-oidx="${oIdx}">${opt}</button>`
        ).join("")}</div>`
      : "";

    box.innerHTML = `
      <p><strong>${idx + 1}. ${item.q}</strong></p>
      ${optionsHtml}
      <button type="button" class="btn btn-ghost">إظهار الإجابة</button>
      <p class="subtitle hidden" style="margin-top:0.5rem;">${item.a || item.explanation || ""}</p>
    `;

    const feedbackP = box.querySelectorAll("p")[1];
    const toggleBtn = box.querySelector(".btn-ghost");
    toggleBtn?.addEventListener("click", () => feedbackP.classList.toggle("hidden"));

    if (hasOptions) {
      box.querySelectorAll(".quiz-option-btn").forEach(optBtn => {
        optBtn.addEventListener("click", () => {
          const chosen = Number(optBtn.dataset.oidx);
          box.querySelectorAll(".quiz-option-btn").forEach(b => b.classList.remove("correct", "wrong"));
          if (chosen === item.answer_index) {
            optBtn.classList.add("correct");
            feedbackP.textContent = item.explanation || item.a || "إجابة صحيحة!";
          } else {
            optBtn.classList.add("wrong");
            feedbackP.textContent = item.explanation || item.a || "جرّب اختياراً آخر.";
          }
          feedbackP.classList.remove("hidden");
        });
      });
    }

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
