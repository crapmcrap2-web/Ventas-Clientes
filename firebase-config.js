/* =========================================================
   CONFIGURACIÓN Y CONEXIÓN FIREBASE (ventas-y-clientes)
   ========================================================= */
const firebaseConfig = {
  apiKey: "AIzaSyDgHZTBdyEQGBdy6wo5OR6_PMPZvM-AQw4",
  authDomain: "ventas-y-clientes.firebaseapp.com",
  projectId: "ventas-y-clientes",
  storageBucket: "ventas-y-clientes.firebasestorage.app",
  messagingSenderId: "529392543298",
  appId: "1:529392543298:web:98712f9981ca666f2f6fdb",
  measurementId: "G-SDQXE38935"
};

let firebaseApp = null;
let firebaseAnalytics = null;
let firestoreDb = null;

function setCloudStatusUI(state, text) {
  const dot = document.getElementById('cloudSyncDot');
  const statusEl = document.getElementById('cloudSyncStatus');
  if (dot) {
    dot.className = state === 'online' ? 'status-dot loaded' : 'status-dot empty';
  }
  if (statusEl) {
    statusEl.textContent = text;
  }
}

try {
  if (typeof firebase !== 'undefined') {
    firebaseApp = firebase.apps.length ? firebase.app() : firebase.initializeApp(firebaseConfig);
    try {
      firebaseAnalytics = firebase.analytics();
    } catch (e) {
      // Analytics opcional
    }
    firestoreDb = firebase.firestore();
    setCloudStatusUI('online', 'Conectado · ventas-y-clientes');
  } else {
    setCloudStatusUI('offline', 'Modo local (sin SDK)');
  }
} catch (err) {
  console.error('Error inicializando Firebase:', err);
  setCloudStatusUI('offline', 'Modo local (revisar red)');
}

window.BiosCloud = {
  isReady() {
    return Boolean(firestoreDb);
  },

  async saveDoc(docName, payload) {
    if (!firestoreDb) return false;
    try {
      setCloudStatusUI('online', 'Guardando en la nube...');
      await firestoreDb.collection('bios_suite').doc(docName).set({
        ...payload,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      const nowTime = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
      setCloudStatusUI('online', `Sincronizado (${nowTime})`);
      return true;
    } catch (err) {
      console.warn(`No se pudo sincronizar "${docName}" en Firestore:`, err.message);
      setCloudStatusUI('offline', 'Revisar reglas Firestore');
      return false;
    }
  },

  async loadDoc(docName) {
    if (!firestoreDb) return null;
    try {
      const snap = await firestoreDb.collection('bios_suite').doc(docName).get();
      return snap.exists ? snap.data() : null;
    } catch (err) {
      console.warn(`Error leyendo "${docName}" de Firestore:`, err.message);
      return null;
    }
  },

  subscribeAll(onRemoteUpdate) {
    if (!firestoreDb) return;
    firestoreDb.collection('bios_suite').onSnapshot(
      (snapshot) => {
        if (snapshot.metadata.hasPendingWrites) return;
        const docsMap = {};
        snapshot.forEach((doc) => {
          docsMap[doc.id] = doc.data();
        });
        setCloudStatusUI('online', 'En línea · Sincronizado');
        if (typeof onRemoteUpdate === 'function') {
          onRemoteUpdate(docsMap);
        }
      },
      (err) => {
        console.warn('Firestore listener en modo local:', err.message);
        setCloudStatusUI('offline', 'Revisar reglas Firestore');
      }
    );
  }
};
