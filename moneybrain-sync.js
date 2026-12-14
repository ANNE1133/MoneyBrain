import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDocs,
  getFirestore,
  query,
  setDoc,
  where
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { firebaseConfig, firebaseIsConfigured } from "./firebase-config.js";

const STORAGE_KEYS = [
  "moneybrain:dca-annual-boost:v1",
  "moneybrain:decision-to-success:v3",
  "moneybrain:decision-to-success:goals:v1",
  "moneybrain:decision-to-success:current-age:v1",
  "moneybrain:check-port:v2",
  "moneybrain:check-income:v2",
  "moneybrain:random-meal:v1"
];
const OWNER_KEY = "moneybrain:cloud-sync:owner:v1";
const BACKUP_PREFIX = "moneybrain:cloud-sync:backup:";
const BACKUP_NOTICE_KEY = "moneybrain:cloud-sync:backup-notice:v1";
const PENDING_PREFIX = "moneybrain:cloud-sync:pending:";
const pendingWrites = new Map();
const writeChains = new Map();

let auth = null;
let db = null;
let signedInUser = null;
let isApplyingRemoteData = false;
let authGeneration = 0;

const banner = document.createElement("section");
banner.className = "moneybrain-sync";
banner.setAttribute("aria-label", "การเข้าสู่ระบบและซิงก์ข้อมูล");

const style = document.createElement("style");
style.textContent = `
  .moneybrain-sync { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px 14px; max-width:1080px; margin:0 auto 16px; padding:11px 14px; border:1px solid var(--line,#d3dde0); border-radius:10px; background:var(--surface,#fff); color:var(--fg,#12262b); font:14px/1.45 var(--font-body,system-ui,sans-serif); }
  .moneybrain-sync-status { flex:1 1 240px; min-width:0; color:var(--muted,#5d7279); }
  .moneybrain-sync-actions { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
  .moneybrain-sync button { border:0; border-radius:7px; padding:8px 12px; background:var(--accent,#0b6b5c); color:#fff; font:600 13px var(--font-body,system-ui,sans-serif); cursor:pointer; }
  .moneybrain-sync button[hidden] { display:none; }
  .moneybrain-sync button:disabled { opacity:.55; cursor:not-allowed; }
  .moneybrain-sync button:focus-visible { outline:2px solid var(--accent,#0b6b5c); outline-offset:3px; }
  .moneybrain-sync .moneybrain-signout { border:1px solid var(--line,#d3dde0); background:transparent; color:var(--fg,#12262b); }
  body.moneybrain-syncing .wrap { opacity:.55; pointer-events:none; }
  @media (max-width:520px) { .moneybrain-sync { align-items:flex-start; } .moneybrain-sync-actions { width:100%; } }
`;
document.head.appendChild(style);

const status = document.createElement("div");
status.className = "moneybrain-sync-status";
status.setAttribute("role", "status");
status.setAttribute("aria-live", "polite");

const actions = document.createElement("div");
actions.className = "moneybrain-sync-actions";
const signInButton = document.createElement("button");
signInButton.type = "button";
signInButton.textContent = "เข้าสู่ระบบด้วย Google";
signInButton.disabled = true;
const signOutButton = document.createElement("button");
signOutButton.type = "button";
signOutButton.className = "moneybrain-signout";
signOutButton.textContent = "ออกจากระบบ";
signOutButton.hidden = true;
actions.append(signInButton, signOutButton);
banner.append(status, actions);

const firstWrap = document.querySelector(".wrap");
document.body.insertBefore(banner, firstWrap || document.body.firstChild);

function showStatus(message) {
  status.textContent = message;
}

function showError(message, error) {
  console.error(message, error);
  showStatus(message);
}

function getErrorMessage(error) {
  if (error && error.code === "auth/unauthorized-domain") {
    return "โดเมนนี้ยังไม่ได้เพิ่มใน Firebase Authentication > Authorized domains";
  }
  if (error && error.code === "auth/popup-closed-by-user") {
    return "ปิดหน้าต่าง Google sign-in ก่อนเข้าสู่ระบบเสร็จ";
  }
  if (error && error.code === "auth/popup-blocked") {
    return "เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ ลองเปิดเว็บใน Safari หรือ Chrome โดยตรง แทนเบราว์เซอร์ในแอปอื่น";
  }
  if (error && error.code === "auth/operation-not-supported-in-this-environment") {
    return "เบราว์เซอร์นี้ไม่รองรับ Google sign-in ลองเปิดเว็บใน Safari หรือ Chrome โดยตรง";
  }
  if (error && error.code === "permission-denied") {
    return "เข้าสู่ระบบแล้ว แต่ Firestore ปฏิเสธการซิงก์ ตรวจสอบ Firestore Security Rules";
  }
  return "เชื่อมต่อ Google หรือซิงก์ข้อมูลไม่สำเร็จ: " + (error && error.message ? error.message : "เกิดข้อผิดพลาด");
}

function dataCollection(user) {
  return collection(db, "users", user.uid, "appData");
}

function dataDocument(user, key) {
  return doc(db, "users", user.uid, "appData", key);
}

function pendingDocumentKey(userId, key) {
  return PENDING_PREFIX + userId + ":" + encodeURIComponent(key);
}

function backupLocalValue(userId, key, value) {
  if (value === null) return;
  const backupKey = BACKUP_PREFIX + userId + ":" + encodeURIComponent(key);
  localStorage.setItem(backupKey, value);
  localStorage.setItem(BACKUP_NOTICE_KEY, "1");
}

async function syncAccountData(user, generation) {
  const appContent = document.querySelector(".wrap");
  document.body.classList.add("moneybrain-syncing");
  if (appContent) appContent.inert = true;
  showStatus("กำลังตรวจสอบและซิงก์ข้อมูลของบัญชีนี้…");
  let localDataChanged = false;
  let hadLocalConflict = false;
  let uploadedLocalData = false;

  try {
    for (const key of STORAGE_KEYS) {
      const pendingKey = pendingDocumentKey(user.uid, key);
      const pendingValue = localStorage.getItem(pendingKey);
      if (pendingValue !== null) {
        const value = JSON.parse(pendingValue);
        if (value !== null && typeof value !== "string") {
          throw new Error("พบข้อมูลรอซิงก์ที่ไม่ตรงกับรูปแบบที่รองรับ");
        }
        await writeCloudValue(user, key, value);
        uploadedLocalData = true;
      }
    }

    const snapshot = await getDocs(query(dataCollection(user), where(documentId(), "in", STORAGE_KEYS)));
    if (generation !== authGeneration || !signedInUser || signedInUser.uid !== user.uid) return;

    const remoteData = new Map();
    snapshot.forEach(function (item) {
      const value = item.data().value;
      if (!STORAGE_KEYS.includes(item.id) || typeof value !== "string") {
        throw new Error("พบข้อมูลใน Firestore ที่ไม่ตรงกับรูปแบบที่รองรับ");
      }
      remoteData.set(item.id, value);
    });

    const previousOwner = localStorage.getItem(OWNER_KEY);
    const sameOwner = previousOwner === user.uid;
    const isFirstAccountSync = previousOwner === null;

    if (remoteData.size === 0 && (sameOwner || isFirstAccountSync)) {
      for (const key of STORAGE_KEYS) {
        const value = localStorage.getItem(key);
        if (value !== null) {
          await setDoc(dataDocument(user, key), { value: value });
          uploadedLocalData = true;
        }
      }
    } else {
      isApplyingRemoteData = true;
      try {
        for (const key of STORAGE_KEYS) {
          const localValue = localStorage.getItem(key);
          if (remoteData.has(key)) {
            const remoteValue = remoteData.get(key);
            if (localValue !== remoteValue) {
              backupLocalValue(previousOwner || "unlinked", key, localValue);
              localStorage.setItem(key, remoteValue);
              localDataChanged = true;
              if (localValue !== null) hadLocalConflict = true;
            }
          } else if (sameOwner && localValue !== null) {
            await setDoc(dataDocument(user, key), { value: localValue });
            uploadedLocalData = true;
          } else if (localValue !== null) {
            backupLocalValue(previousOwner || "unlinked", key, localValue);
            localStorage.removeItem(key);
            localDataChanged = true;
            hadLocalConflict = true;
          }
        }
      } finally {
        isApplyingRemoteData = false;
      }
    }

    localStorage.setItem(OWNER_KEY, user.uid);
  } finally {
    isApplyingRemoteData = false;
    if (generation === authGeneration) {
      document.body.classList.remove("moneybrain-syncing");
      if (appContent) appContent.inert = false;
    }
  }

  if (generation !== authGeneration || !signedInUser || signedInUser.uid !== user.uid) return;
  if (localDataChanged) {
    showStatus("โหลดข้อมูลของบัญชีนี้แล้ว กำลังเปิดหน้าพร้อมข้อมูลล่าสุด…");
    window.location.reload();
    return;
  }
  if (hadLocalConflict || localStorage.getItem(BACKUP_NOTICE_KEY) === "1") {
    localStorage.removeItem(BACKUP_NOTICE_KEY);
    showStatus("ซิงก์แล้ว สำเนาข้อมูลเดิมของอุปกรณ์นี้ถูกเก็บไว้ในเบราว์เซอร์");
  } else if (uploadedLocalData) {
    showStatus("ซิงก์ข้อมูลบนอุปกรณ์นี้เข้ากับบัญชี Google แล้ว");
  } else {
    showStatus("ซิงก์ข้อมูลกับบัญชี Google แล้ว");
  }
}

async function writeCloudValue(user, key, value) {
  if (signedInUser?.uid !== user.uid) return;
  if (value === null) await deleteDoc(dataDocument(user, key));
  else await setDoc(dataDocument(user, key), { value: value });
  const pendingKey = pendingDocumentKey(user.uid, key);
  if (localStorage.getItem(pendingKey) === JSON.stringify(value)) {
    localStorage.removeItem(pendingKey);
  }
}

function enqueueCloudWrite(key, value, user) {
  const previous = writeChains.get(key) || Promise.resolve();
  const next = previous.catch(function () {}).then(function () {
    return writeCloudValue(user, key, value);
  });
  writeChains.set(key, next);
  return next.finally(function () {
    if (writeChains.get(key) === next) writeChains.delete(key);
  });
}

function scheduleCloudWrite(key, value) {
  if (isApplyingRemoteData) return;
  const user = signedInUser;
  const ownerId = user ? user.uid : localStorage.getItem(OWNER_KEY);
  if (!ownerId) return;
  try {
    localStorage.setItem(pendingDocumentKey(ownerId, key), JSON.stringify(value));
  } catch (error) {
    showError("บันทึกคิวซิงก์ในเครื่องไม่สำเร็จ ข้อมูลอาจยังไม่ซิงก์หากปิดหน้านี้", error);
  }
  if (!user) return;
  const pending = pendingWrites.get(key);
  if (pending) window.clearTimeout(pending.timer);

  const timer = window.setTimeout(function () {
    pendingWrites.delete(key);
    enqueueCloudWrite(key, value, user).then(function () {
      if (signedInUser?.uid === user.uid && pendingWrites.size === 0) {
        showStatus("ซิงก์ข้อมูลกับบัญชี Google แล้ว");
      }
    }).catch(function (error) {
      showError(getErrorMessage(error), error);
    });
  }, 400);
  pendingWrites.set(key, { value: value, user: user, timer: timer });
}

async function flushPendingWrites() {
  const entries = Array.from(pendingWrites.entries());
  pendingWrites.clear();
  const operations = entries.map(function (entry) {
    const key = entry[0];
    const pending = entry[1];
    window.clearTimeout(pending.timer);
    return enqueueCloudWrite(key, pending.value, pending.user);
  });
  operations.push(...writeChains.values());
  await Promise.all(operations);
}

function patchLocalStorage() {
  const originalSetItem = Storage.prototype.setItem;
  const originalRemoveItem = Storage.prototype.removeItem;

  Storage.prototype.setItem = function (key, value) {
    originalSetItem.call(this, key, value);
    if (this === window.localStorage && STORAGE_KEYS.includes(String(key))) {
      scheduleCloudWrite(String(key), String(value));
    }
  };
  Storage.prototype.removeItem = function (key) {
    originalRemoveItem.call(this, key);
    if (this === window.localStorage && STORAGE_KEYS.includes(String(key))) {
      scheduleCloudWrite(String(key), null);
    }
  };
}

function renderSignedOut(message) {
  signedInUser = null;
  signInButton.hidden = false;
  signInButton.disabled = !firebaseIsConfigured;
  signOutButton.hidden = true;
  showStatus(message || (firebaseIsConfigured ?
    "เข้าสู่ระบบเพื่อซิงก์ข้อมูล MoneyBrain ข้ามอุปกรณ์" :
    "ยังไม่ได้ตั้งค่า Firebase; ตอนนี้ข้อมูลยังบันทึกในเบราว์เซอร์นี้เท่านั้น"));
}
signInButton.addEventListener("click", async function () {
  if (!auth) return;
  signInButton.disabled = true;
  showStatus("กำลังเปิด Google sign-in…");

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    if (error.code === "auth/popup-closed-by-user" || error.code === "auth/cancelled-popup-request") {
      showStatus("ยกเลิกการเข้าสู่ระบบ");
    } else {
      showError(getErrorMessage(error), error);
    }
    signInButton.disabled = false;
  }
});

signOutButton.addEventListener("click", async function () {
  if (!auth) return;
  signOutButton.disabled = true;
  try {
    await flushPendingWrites();
    await signOut(auth);
  } catch (error) {
    showError(getErrorMessage(error), error);
  } finally {
    signOutButton.disabled = false;
  }
});

document.addEventListener("visibilitychange", function () {
  if (document.visibilityState === "hidden" && signedInUser && (pendingWrites.size || writeChains.size)) {
    flushPendingWrites().catch(function (error) {
      showError(getErrorMessage(error), error);
    });
  }
});

window.addEventListener("pagehide", function () {
  if (signedInUser && (pendingWrites.size || writeChains.size)) {
    flushPendingWrites().catch(function (error) {
      showError(getErrorMessage(error), error);
    });
  }
});

function watchAuthState() {
  onAuthStateChanged(auth, function (user) {
    const generation = ++authGeneration;
    if (!user) {
      renderSignedOut("ยังไม่ได้เข้าสู่ระบบ ข้อมูลในอุปกรณ์นี้ยังคงอยู่");
      return;
    }

    signedInUser = user;
    signInButton.hidden = true;
    signOutButton.hidden = false;
    signOutButton.disabled = false;
    showStatus("เข้าสู่ระบบเป็น " + (user.email || user.displayName || "Google account") + " แล้ว กำลังซิงก์ข้อมูล…");
    syncAccountData(user, generation).catch(function (error) {
      if (generation === authGeneration) {
        document.body.classList.remove("moneybrain-syncing");
        showError(getErrorMessage(error), error);
      }
    });
  }, function (error) {
    renderSignedOut("ตรวจสอบสถานะ Google sign-in ไม่สำเร็จ");
    showError(getErrorMessage(error), error);
  });
}

if (!firebaseIsConfigured) {
  renderSignedOut();
} else {
  try {
    const app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    auth.languageCode = "th";
    patchLocalStorage();
    signInButton.disabled = true;
    showStatus("กำลังตรวจสอบบัญชี Google…");

    getRedirectResult(auth)
      .catch(function (error) {
        showError(getErrorMessage(error), error);
      })
      .then(watchAuthState);
  } catch (error) {
    renderSignedOut("เริ่มต้น Firebase ไม่สำเร็จ ตรวจสอบ firebase-config.js");
    showError(getErrorMessage(error), error);
  }
}
