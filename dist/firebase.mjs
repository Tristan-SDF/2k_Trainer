import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  collection, doc, getFirestore, runTransaction,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

export { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut }
  from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
export { deleteDoc, onSnapshot, setDoc }
  from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const app = initializeApp({
  apiKey: 'AIzaSyC6bQBsgJKTo5OHbsfBGQXg-2cYpIjSArI',
  authDomain: 'k-trainer-3373e.firebaseapp.com',
  projectId: 'k-trainer-3373e',
  storageBucket: 'k-trainer-3373e.firebasestorage.app',
  messagingSenderId: '639172561439',
  appId: '1:639172561439:web:6b64a3473388360b46632a',
});

export const auth = getAuth(app);
const db = getFirestore(app);

export function plannerDocuments(uid) {
  const user = doc(db, 'users', uid);
  const workouts = collection(user, 'workouts');
  const lifts = collection(user, 'lifts');
  return {
    plan: doc(user, 'settings', 'plan'),
    workouts,
    lifts,
    workout: id => doc(workouts, id),
    lift: date => doc(lifts, date),
  };
}

export async function importMissingDocuments(documents, isCurrentAccount) {
  let imported = 0;
  for (let offset = 0; offset < documents.length; offset += 100) {
    if (!isCurrentAccount()) return imported;
    const batch = documents.slice(offset, offset + 100);
    imported += await runTransaction(db, async transaction => {
      const snapshots = await Promise.all(batch.map(([ref]) => transaction.get(ref)));
      if (!isCurrentAccount()) return 0;
      let added = 0;
      snapshots.forEach((snapshot, index) => {
        if (snapshot.exists()) return;
        transaction.set(...batch[index]);
        added++;
      });
      return added;
    });
  }
  return imported;
}
