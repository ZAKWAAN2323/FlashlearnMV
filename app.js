import { firebaseConfig } from "./firebase-config.js";

const STARTER_CARDS = [
  { front: "What is the powerhouse of the cell?", back: "Mitochondria", subject: "Biology", hard: false },
  { front: "ދިވެހިރާއްޖޭގެ ވެރިކަންކުރާ ރަށަކީ ކޮބާ؟", back: "މާލެ (Malé)", subject: "Dhivehi", hard: false },
  { front: "How many pillars of Islam are there?", back: "Five", subject: "Islam", hard: false }
];
const DEFAULT_SUBJECTS = ["Dhivehi", "Islam", "Biology", "English"];
const GUEST_CARDS_KEY = "flashlearn_guest_cards";
const GUEST_SUBJECTS_KEY = "flashlearn_guest_subjects";
const GUEST_SCORE_KEY = "flashlearn_guest_score";
const firebaseReady = Object.values(firebaseConfig).every(value =>
  typeof value === "string" && value.length > 0 && !value.startsWith("YOUR_")
);
let firebaseSdk = null;
let authSdk = null;
let firestoreSdk = null;
let auth = null;
let db = null;
let provider = null;

if (firebaseReady) {
  [firebaseSdk, authSdk, firestoreSdk] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js"),
    import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js")
  ]);
  const firebaseApp = firebaseSdk.initializeApp(firebaseConfig);
  auth = authSdk.getAuth(firebaseApp);
  db = firestoreSdk.getFirestore(firebaseApp);
  provider = new authSdk.GoogleAuthProvider();
}

const ui = {
  notice: document.querySelector("#notice"),
  setup: document.querySelector("#firebaseSetup"),
  accountStatus: document.querySelector("#accountStatus"),
  signIn: document.querySelector("#signInButton"),
  signOut: document.querySelector("#signOutButton"),
  subjectFilter: document.querySelector("#subjectFilter"),
  newSubject: document.querySelector("#newSubject"),
  notesSubject: document.querySelector("#notesSubject"),
  missedOnly: document.querySelector("#missedOnly"),
  cardCounter: document.querySelector("#cardCounter"),
  cardSubject: document.querySelector("#cardSubject"),
  cardSide: document.querySelector("#cardSide"),
  cardText: document.querySelector("#cardText"),
  flip: document.querySelector("#flipButton"),
  edit: document.querySelector("#editCardButton"),
  remove: document.querySelector("#deleteCardButton"),
  previous: document.querySelector("#previousButton"),
  next: document.querySelector("#nextButton"),
  missed: document.querySelector("#missedButton"),
  known: document.querySelector("#knownButton"),
  total: document.querySelector("#totalCount"),
  missedCount: document.querySelector("#missedCount"),
  quizScore: document.querySelector("#quizScore"),
  quizQuestion: document.querySelector("#quizQuestion"),
  quizOptions: document.querySelector("#quizOptions"),
  quizFeedback: document.querySelector("#quizFeedback"),
  nextQuestion: document.querySelector("#nextQuestionButton"),
  editDialog: document.querySelector("#editDialog"),
  editFront: document.querySelector("#editFront"),
  editBack: document.querySelector("#editBack")
};

let user = null;
let cards = [];
let subjects = [...DEFAULT_SUBJECTS];
let activeSubject = "All";
let cardIndex = 0;
let showingAnswer = false;
let activeView = "study";
let quizScore = Number(localStorage.getItem(GUEST_SCORE_KEY) || 0);
let currentQuiz = null;
let quizAnswered = false;
let selectedQuizAnswer = null;
let cardsUnsubscribe = null;
let profileUnsubscribe = null;
let currentEditId = null;
let noticeTimer;

function showNotice(message, isError = false) {
  clearTimeout(noticeTimer);
  ui.notice.textContent = message;
  ui.notice.classList.toggle("error", isError);
  ui.notice.hidden = false;
  noticeTimer = setTimeout(() => { ui.notice.hidden = true; }, 5000);
}

function cleanText(value, maxLength = 1000) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function makeId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function readGuestState() {
  try {
    const storedCards = localStorage.getItem(GUEST_CARDS_KEY);
    const storedSubjects = localStorage.getItem(GUEST_SUBJECTS_KEY);
    return {
      cards: storedCards === null
        ? STARTER_CARDS.map(card => ({ ...card, id: makeId(), reviewCount: 0 }))
        : JSON.parse(storedCards),
      subjects: storedSubjects === null ? [...DEFAULT_SUBJECTS] : JSON.parse(storedSubjects)
    };
  } catch (error) {
    console.error("Could not read guest study data.", error);
    return { cards: STARTER_CARDS.map(card => ({ ...card, id: makeId(), reviewCount: 0 })), subjects: [...DEFAULT_SUBJECTS] };
  }
}

function saveGuestState() {
  try {
    localStorage.setItem(GUEST_CARDS_KEY, JSON.stringify(cards));
    localStorage.setItem(GUEST_SUBJECTS_KEY, JSON.stringify(subjects));
    localStorage.setItem(GUEST_SCORE_KEY, String(quizScore));
  } catch (error) {
    showNotice("Could not save your guest data in this browser. Export a backup and check available storage.", true);
    console.error("Could not save guest study data.", error);
  }
}

function profileRef(uid = user.uid) {
  return firestoreSdk.doc(db, "users", uid);
}

function cardsRef(uid = user.uid) {
  return firestoreSdk.collection(db, "users", uid, "cards");
}

function currentDeck() {
  return cards.filter(card =>
    (activeSubject === "All" || card.subject === activeSubject) &&
    (!ui.missedOnly.checked || card.hard)
  );
}

function fillSubjectSelect(select, includeAll = false) {
  const previous = select.value;
  select.replaceChildren();
  if (includeAll) {
    const option = document.createElement("option");
    option.value = "All";
    option.textContent = "All subjects";
    select.append(option);
  }
  for (const subject of subjects) {
    const option = document.createElement("option");
    option.value = subject;
    option.textContent = subject;
    select.append(option);
  }
  if ([...select.options].some(option => option.value === previous)) select.value = previous;
}

function renderSubjects() {
  fillSubjectSelect(ui.subjectFilter, true);
  ui.subjectFilter.value = activeSubject;
  fillSubjectSelect(ui.newSubject);
  fillSubjectSelect(ui.notesSubject);
}

function renderStudy() {
  const deck = currentDeck();
  if (cardIndex >= deck.length) cardIndex = 0;
  showingAnswer = false;
  ui.flip.setAttribute("aria-label", "Reveal answer");
  ui.cardCounter.textContent = deck.length ? `Card ${cardIndex + 1} of ${deck.length}` : "0 cards";
  ui.total.textContent = String(cards.filter(card => activeSubject === "All" || card.subject === activeSubject).length);
  ui.missedCount.textContent = String(cards.filter(card =>
    (activeSubject === "All" || card.subject === activeSubject) && card.hard
  ).length);
  const card = deck[cardIndex];
  if (!card) {
    ui.cardSubject.textContent = activeSubject === "All" ? "All subjects" : activeSubject;
    ui.cardSide.textContent = "READY TO LEARN";
    displayCardText(ui.missedOnly.checked
      ? "No cards marked for practice here. Uncheck the filter or keep studying."
      : "No cards in this subject yet. Create your first flashcard.");
    for (const button of [ui.flip, ui.edit, ui.remove, ui.previous, ui.next, ui.missed, ui.known]) button.disabled = true;
    return;
  }
  for (const button of [ui.flip, ui.edit, ui.remove, ui.previous, ui.next, ui.missed, ui.known]) button.disabled = false;
  ui.cardSubject.textContent = card.subject || "General";
  ui.cardSide.textContent = "QUESTION";
  displayCardText(card.front);
}

function displayCardText(text) {
  ui.cardText.textContent = text;
  ui.cardText.dir = /[\u0780-\u07BF\u0600-\u06FF]/.test(text) ? "rtl" : "auto";
}

function renderQuiz() {
  ui.quizScore.textContent = String(quizScore);
  if (!currentQuiz) {
    const deck = currentDeck();
    const answers = [...new Set(deck.map(card => card.back))];
    if (answers.length < 2) {
      ui.quizQuestion.textContent = "Add at least two cards with different answers in this subject to start a quiz.";
      ui.quizOptions.replaceChildren();
      ui.quizFeedback.textContent = "";
      return;
    }
    const correct = deck[Math.floor(Math.random() * deck.length)];
    const distractors = [...new Set(deck.filter(card => card.back !== correct.back).map(card => card.back))];
    const options = [correct.back, ...shuffle(distractors).slice(0, 3)];
    currentQuiz = { question: correct.front, answer: correct.back, options: shuffle(options) };
    quizAnswered = false;
    selectedQuizAnswer = null;
  }
  ui.quizQuestion.textContent = currentQuiz.question;
  ui.quizOptions.replaceChildren();
  ui.quizFeedback.textContent = "";
  for (const option of currentQuiz.options) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quiz-option";
    button.textContent = option;
    button.disabled = quizAnswered;
    if (quizAnswered && option === currentQuiz.answer) button.classList.add("correct");
    if (quizAnswered && option === selectedQuizAnswer && option !== currentQuiz.answer) button.classList.add("incorrect");
    button.addEventListener("click", () => answerQuiz(button, option));
    ui.quizOptions.append(button);
  }
}

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function render() {
  renderSubjects();
  renderStudy();
  if (activeView === "quiz") renderQuiz();
  ui.quizScore.textContent = String(quizScore);
}

function setView(view) {
  activeView = view;
  for (const button of document.querySelectorAll(".tab")) {
    const isActive = button.dataset.view === view;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-current", isActive ? "page" : "false");
  }
  for (const name of ["study", "create", "quiz"]) {
    document.querySelector(`#${name}View`).hidden = name !== view;
  }
  if (view === "quiz") {
    currentQuiz = null;
    renderQuiz();
  }
}

async function writeCards(newCards) {
  const prepared = newCards.map(card => ({
    id: card.id || makeId(),
    front: cleanText(card.front),
    back: cleanText(card.back),
    subject: cleanText(card.subject, 40) || "General",
    hard: Boolean(card.hard),
    reviewCount: Number(card.reviewCount) || 0
  })).filter(card => card.front && card.back);
  if (!prepared.length) throw new Error("No valid flashcards to save.");

  if (!user) {
    cards.push(...prepared);
    for (const card of prepared) if (!subjects.includes(card.subject)) subjects.push(card.subject);
    saveGuestState();
    render();
    return prepared.length;
  }

  for (let i = 0; i < prepared.length; i += 400) {
    const batch = firestoreSdk.writeBatch(db);
    for (const card of prepared.slice(i, i + 400)) {
      const { id, ...data } = card;
      batch.set(firestoreSdk.doc(db, "users", user.uid, "cards", id), {
        ...data,
        createdAt: firestoreSdk.serverTimestamp(),
        updatedAt: firestoreSdk.serverTimestamp()
      });
    }
    await batch.commit();
  }
  const newSubjects = [...new Set([...subjects, ...prepared.map(card => card.subject)])];
  const subjectsChanged = newSubjects.length !== subjects.length;
  subjects = newSubjects;
  if (subjectsChanged) {
    await firestoreSdk.setDoc(profileRef(), { subjects: newSubjects, updatedAt: firestoreSdk.serverTimestamp() }, { merge: true });
  }
  return prepared.length;
}

async function updateCard(card, changes) {
  const updated = { ...card, ...changes };
  if (user) {
    await firestoreSdk.updateDoc(firestoreSdk.doc(db, "users", user.uid, "cards", card.id), {
      ...changes,
      updatedAt: firestoreSdk.serverTimestamp()
    });
  } else {
    cards = cards.map(existing => existing.id === card.id ? updated : existing);
    saveGuestState();
    render();
  }
}

async function deleteCard(card) {
  if (!confirm("Delete this flashcard?")) return;
  if (user) {
    await firestoreSdk.deleteDoc(firestoreSdk.doc(db, "users", user.uid, "cards", card.id));
  } else {
    cards = cards.filter(existing => existing.id !== card.id);
    saveGuestState();
    render();
  }
  showNotice("Flashcard deleted.");
}

async function saveSubjects(nextSubjects) {
  subjects = [...new Set(nextSubjects.map(name => cleanText(name, 40)).filter(Boolean))];
  if (user) {
    await firestoreSdk.setDoc(profileRef(), { subjects, updatedAt: firestoreSdk.serverTimestamp() }, { merge: true });
  } else {
    saveGuestState();
  }
  if (activeSubject !== "All" && !subjects.includes(activeSubject)) activeSubject = "All";
  render();
}

async function markCurrentCard(known) {
  const card = currentDeck()[cardIndex];
  if (!card) return;
  await updateCard(card, {
    hard: !known,
    reviewCount: (Number(card.reviewCount) || 0) + 1,
    lastReviewedAt: new Date().toISOString()
  });
  if (user) {
    await firestoreSdk.setDoc(profileRef(), { reviewCount: firestoreSdk.increment(1), updatedAt: firestoreSdk.serverTimestamp() }, { merge: true });
  }
  const newDeck = currentDeck();
  if (newDeck.length) cardIndex = (cardIndex + 1) % newDeck.length;
  renderStudy();
}

async function answerQuiz(button, answer) {
  if (quizAnswered || !currentQuiz) return;
  quizAnswered = true;
  selectedQuizAnswer = answer;
  for (const option of ui.quizOptions.children) option.disabled = true;
  if (answer === currentQuiz.answer) {
    quizScore++;
    button.classList.add("correct");
    ui.quizFeedback.textContent = "Correct — nice work!";
    if (user) {
      try {
        await firestoreSdk.setDoc(profileRef(), { quizScore: firestoreSdk.increment(1), updatedAt: firestoreSdk.serverTimestamp() }, { merge: true });
      } catch (error) {
        reportError("Your answer was correct, but the score could not be synced.", error);
      }
    } else {
      localStorage.setItem(GUEST_SCORE_KEY, String(quizScore));
    }
  } else {
    button.classList.add("incorrect");
    ui.quizFeedback.textContent = `Not quite. The answer is: ${currentQuiz.answer}`;
    for (const option of ui.quizOptions.children) {
      if (option.textContent === currentQuiz.answer) option.classList.add("correct");
    }
  }
  ui.quizScore.textContent = String(quizScore);
}

function reportError(message, error) {
  console.error(message, error);
  showNotice(`${message} ${error?.message || "Please try again."}`, true);
}

async function syncAccount(account) {
  if (cardsUnsubscribe) cardsUnsubscribe();
  if (profileUnsubscribe) profileUnsubscribe();
  user = account;
  if (!account) {
    const guest = readGuestState();
    cards = guest.cards.map(card => ({ ...card, id: card.id || makeId() }));
    subjects = Array.isArray(guest.subjects) ? guest.subjects : [...DEFAULT_SUBJECTS];
    quizScore = Number(localStorage.getItem(GUEST_SCORE_KEY) || 0);
    ui.accountStatus.textContent = "Guest study mode · saved in this browser";
    ui.signIn.hidden = false;
    ui.signOut.hidden = true;
    render();
    return;
  }

  ui.accountStatus.textContent = `Connecting ${account.email || "your account"}…`;
  ui.signIn.hidden = true;
  ui.signOut.hidden = false;
  try {
    const guest = readGuestState();
    const profileSnapshot = await firestoreSdk.getDoc(profileRef(account.uid));
    const cloudCards = await firestoreSdk.getDocs(cardsRef(account.uid));
    subjects = profileSnapshot.exists() && Array.isArray(profileSnapshot.data().subjects)
      ? profileSnapshot.data().subjects
      : guest.subjects;
    if (cloudCards.empty && guest.cards.length) {
      await writeCards(guest.cards);
    }
    await firestoreSdk.setDoc(profileRef(account.uid), {
      displayName: account.displayName || "",
      email: account.email || "",
      subjects,
      quizScore: Number(profileSnapshot.data()?.quizScore) || 0,
      reviewCount: Number(profileSnapshot.data()?.reviewCount) || 0,
      updatedAt: firestoreSdk.serverTimestamp()
    }, { merge: true });
    ui.accountStatus.textContent = account.displayName || account.email || "Signed in";
    cardsUnsubscribe = firestoreSdk.onSnapshot(cardsRef(account.uid), snapshot => {
      cards = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      cards.sort((a, b) => String(a.front).localeCompare(String(b.front)));
      render();
    }, error => reportError("Could not sync your flashcards.", error));
    profileUnsubscribe = firestoreSdk.onSnapshot(profileRef(account.uid), snapshot => {
      const data = snapshot.data() || {};
      if (Array.isArray(data.subjects)) subjects = data.subjects.filter(subject => typeof subject === "string");
      quizScore = Number(data.quizScore) || 0;
      render();
    }, error => reportError("Could not sync your study profile.", error));
    showNotice(`Signed in as ${account.email || "your Google account"}. Your cards will sync across devices.`);
  } catch (error) {
    ui.accountStatus.textContent = "Signed in · sync needs attention";
    reportError("Sign-in succeeded, but study data could not be loaded.", error);
  }
}

document.querySelectorAll(".tab").forEach(button => {
  button.addEventListener("click", () => setView(button.dataset.view));
});

ui.subjectFilter.addEventListener("change", () => {
  activeSubject = ui.subjectFilter.value;
  cardIndex = 0;
  currentQuiz = null;
  render();
});
ui.missedOnly.addEventListener("change", () => { cardIndex = 0; currentQuiz = null; render(); });
ui.flip.addEventListener("click", () => {
  const card = currentDeck()[cardIndex];
  if (!card) return;
  showingAnswer = !showingAnswer;
  ui.cardSide.textContent = showingAnswer ? "ANSWER" : "QUESTION";
  displayCardText(showingAnswer ? card.back : card.front);
  ui.flip.setAttribute("aria-label", showingAnswer ? "Show question" : "Reveal answer");
});
ui.previous.addEventListener("click", () => {
  const deck = currentDeck();
  if (deck.length) { cardIndex = (cardIndex - 1 + deck.length) % deck.length; renderStudy(); }
});
ui.next.addEventListener("click", () => {
  const deck = currentDeck();
  if (deck.length) { cardIndex = (cardIndex + 1) % deck.length; renderStudy(); }
});
ui.missed.addEventListener("click", () => markCurrentCard(false).catch(error => reportError("Could not save your progress.", error)));
ui.known.addEventListener("click", () => markCurrentCard(true).catch(error => reportError("Could not save your progress.", error)));

ui.edit.addEventListener("click", () => {
  const card = currentDeck()[cardIndex];
  if (!card) return;
  currentEditId = card.id;
  ui.editFront.value = card.front;
  ui.editBack.value = card.back;
  ui.editDialog.showModal();
});
document.querySelector("#closeEditButton").addEventListener("click", () => ui.editDialog.close());
document.querySelector("#editForm").addEventListener("submit", async event => {
  event.preventDefault();
  const card = cards.find(item => item.id === currentEditId);
  const front = cleanText(ui.editFront.value);
  const back = cleanText(ui.editBack.value);
  if (!card || !front || !back) return showNotice("Both sides of the card are required.", true);
  try {
    await updateCard(card, { front, back });
    ui.editDialog.close();
    showNotice("Flashcard updated.");
  } catch (error) {
    reportError("Could not update the flashcard.", error);
  }
});
ui.remove.addEventListener("click", () => {
  const card = currentDeck()[cardIndex];
  if (card) deleteCard(card).catch(error => reportError("Could not delete the flashcard.", error));
});

document.querySelector("#cardForm").addEventListener("submit", async event => {
  event.preventDefault();
  const front = cleanText(document.querySelector("#frontInput").value);
  const back = cleanText(document.querySelector("#backInput").value);
  const subject = ui.newSubject.value;
  if (!front || !back || !subject) return showNotice("Add a question, answer, and subject.", true);
  try {
    await writeCards([{ front, back, subject, hard: false, reviewCount: 0 }]);
    activeSubject = subject;
    event.target.reset();
    render();
    showNotice("Flashcard added.");
  } catch (error) {
    reportError("Could not add the flashcard.", error);
  }
});

document.querySelector("#notesForm").addEventListener("submit", async event => {
  event.preventDefault();
  const subject = ui.notesSubject.value;
  const lines = document.querySelector("#notesInput").value.split(/\r?\n/);
  const parsed = lines.map(line => {
    const separator = line.indexOf(":");
    if (separator < 1) return null;
    return {
      front: cleanText(line.slice(0, separator)),
      back: cleanText(line.slice(separator + 1)),
      subject,
      hard: false,
      reviewCount: 0
    };
  }).filter(card => card && card.front && card.back);
  if (!parsed.length) return showNotice("Add notes as “Question : Answer”, one pair per line.", true);
  try {
    const count = await writeCards(parsed);
    activeSubject = subject;
    document.querySelector("#notesInput").value = "";
    render();
    showNotice(`Added ${count} flashcard${count === 1 ? "" : "s"}.`);
  } catch (error) {
    reportError("Could not create flashcards from those notes.", error);
  }
});

document.querySelector("#addSubjectButton").addEventListener("click", async () => {
  const name = cleanText(prompt("Name your subject or folder:"), 40);
  if (!name) return;
  if (subjects.includes(name)) return showNotice("That subject already exists.", true);
  try {
    await saveSubjects([...subjects, name]);
    activeSubject = name;
    render();
    showNotice(`Added subject “${name}”.`);
  } catch (error) {
    reportError("Could not save the subject.", error);
  }
});

ui.nextQuestion.addEventListener("click", () => {
  currentQuiz = null;
  selectedQuizAnswer = null;
  renderQuiz();
});
document.querySelector("#exportButton").addEventListener("click", () => {
  const backup = { version: 1, cards, subjects, exportedAt: new Date().toISOString() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "flashlearnmv-backup.json";
  link.click();
  URL.revokeObjectURL(url);
});
document.querySelector("#importFile").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.cards)) throw new Error("This file is not a FlashlearnMV backup.");
    const imported = parsed.cards.slice(0, 1000).map(card => ({
      front: cleanText(card.front),
      back: cleanText(card.back),
      subject: cleanText(card.subject, 40) || "General",
      hard: Boolean(card.hard),
      reviewCount: Number(card.reviewCount) || 0
    })).filter(card => card.front && card.back);
    if (!imported.length) throw new Error("The backup contains no valid cards.");
    await writeCards(imported);
    if (Array.isArray(parsed.subjects)) await saveSubjects([...subjects, ...parsed.subjects]);
    render();
    showNotice(`Imported ${imported.length} flashcards.`);
  } catch (error) {
    reportError("Could not import that backup.", error);
  } finally {
    event.target.value = "";
  }
});

ui.signIn.addEventListener("click", async () => {
  if (!auth) return showNotice("Add your Firebase web config first. See the README.", true);
  ui.signIn.disabled = true;
  try {
    await authSdk.signInWithPopup(auth, provider);
  } catch (error) {
    reportError("Google sign-in did not complete.", error);
  } finally {
    ui.signIn.disabled = false;
  }
});
ui.signOut.addEventListener("click", async () => {
  try {
    await authSdk.signOut(auth);
  } catch (error) {
    reportError("Could not sign out.", error);
  }
});

if (!firebaseReady) {
  ui.setup.hidden = false;
  ui.signIn.disabled = true;
  ui.signIn.title = "Complete the Firebase setup to enable Google sign-in";
  const guest = readGuestState();
  cards = guest.cards.map(card => ({ ...card, id: card.id || makeId() }));
  subjects = guest.subjects;
  render();
} else {
  authSdk.onAuthStateChanged(auth, account => {
    syncAccount(account).catch(error => reportError("Could not load your account.", error));
  });
}
